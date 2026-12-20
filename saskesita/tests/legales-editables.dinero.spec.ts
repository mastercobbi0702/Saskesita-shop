/**
 * E2E DINERO · Textos legales editables de punta a punta (MUTA la BD local).
 *
 * Como administradora guarda en `/panel/legales` un contenido con la MARCA de
 * la corrida para `legal_devoluciones` → verifica que la página PÚBLICA
 * `/legal/devoluciones` muestre ese contenido (con el mini-formato: subtítulo,
 * negritas y viñeta) → LIMPIA borrando la fila de `configuracion` con
 * service_role → verifica que la página vuelve al TEXTO OFICIAL (fallback).
 *
 * La lectura pública se cachea 1 h (tag "legales"); al guardar desde el panel
 * el tag se invalida, pero el borrado directo por service_role NO invalida
 * nada. Por eso, tras borrar la fila, la prueba guarda OTRO documento legal
 * desde el panel: eso invalida el tag y la vuelta al fallback se ve de
 * inmediato, sin esperar a que venza la caché.
 *
 * Corre en el proyecto Playwright `dinero` (sin `storageState` propio): la
 * sesión de admin se carga aquí desde `tests/.auth/admin.json`, igual que en
 * `admin-productos-crud.dinero.spec.ts`. Se salta elegante sin credenciales o
 * sin esa sesión.
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA, TIENDA_ENCENDIDA } from "./helpers/entorno";

test.use({
  storageState: ESTADO_SESION,
});

const CLAVE = "legal_devoluciones";
// Otro documento: guardarlo desde el panel invalida el tag "legales" (el
// borrado por SQL de `CLAVE` no lo hace y la caché dura 1 h).
const CLAVE_OTRA = "legal_aviso_privacidad";
const TITULO_OTRA = "Aviso de Privacidad";
const CLAVES = [CLAVE, CLAVE_OTRA];

// Contenido de prueba en el mini-formato, marcado con la MARCA de la corrida.
const SUBTITULO = `Política de prueba ${MARCA}`;
const CONTENIDO = [
  `## ${SUBTITULO}`,
  "",
  `Contenido editable de prueba **${MARCA}** guardado desde el panel.`,
  "",
  `- Viñeta de prueba ${MARCA}`,
].join("\n");

// Encabezado del texto oficial hardcodeado (debe volver tras la limpieza).
const H2_FALLBACK = "1. Garantía de los artículos";

test.describe("E2E · Documento legal editable (guardar → público → fallback)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(
    TIENDA_ENCENDIDA,
    "Solo con la tienda apagada: encendida, /legal/devoluciones publica la política fase 3 y no el texto editable (legales-fase3.encendido.spec.ts); el Aviso editable publicado lo revisa legales.publico.spec.ts.",
  );
  test.skip(
    !HAY_SESION_ADMIN,
    "Sin sesión admin (tests/.auth/admin.json): se omite.",
  );

  // Si una clave ya existía (edición manual previa en la BD local), se guarda
  // su valor para restaurarlo al final; si no existía, se borra al terminar.
  const previos = new Map<string, unknown>();

  test.beforeAll(async () => {
    for (const clave of CLAVES) {
      const { data } = await admin()
        .from("configuracion")
        .select("valor")
        .eq("clave", clave)
        .maybeSingle();
      if (data) previos.set(clave, data.valor);
    }
  });

  test.afterAll(async () => {
    if (!credencialesPresentes()) return;
    const sb = admin();
    for (const clave of CLAVES) {
      if (previos.has(clave)) {
        await sb
          .from("configuracion")
          .upsert(
            { clave, valor: previos.get(clave) },
            { onConflict: "clave" },
          );
      } else {
        await sb.from("configuracion").delete().eq("clave", clave);
      }
    }
  });

  test("guarda contenido con MARCA, se publica en /legal/devoluciones y al borrar la clave vuelve el texto oficial", async ({
    page,
  }) => {
    // Guardado + página pública + guardado de otro documento tras el borrado.
    test.setTimeout(180_000);

    // ——— 1) GUARDAR desde el panel ———
    await page.goto("/panel/legales");
    const editor = page
      .getByRole("main")
      .getByLabel("Contenido de Devoluciones y Garantía");
    await editor.fill(CONTENIDO);

    const form = page
      .locator("form")
      .filter({ hasText: "Devoluciones y Garantía" });
    // Tras guardar con éxito el editor hace RECARGA DURA (bug Next 16 #86055):
    // se espera el evento `load` de esa recarga para sincronizar.
    await Promise.all([
      page.waitForEvent("load", { timeout: 60_000 }),
      form.getByRole("button", { name: "Guardar documento" }).click(),
    ]);

    // Tras la recarga, el editor muestra el contenido YA persistido en la BD.
    await expect(
      page.getByRole("main").getByLabel("Contenido de Devoluciones y Garantía"),
    ).toHaveValue(CONTENIDO);

    // Y la fila existe en `configuracion` con la forma { contenido }.
    const { data: fila } = await admin()
      .from("configuracion")
      .select("valor")
      .eq("clave", CLAVE)
      .single();
    expect((fila?.valor as { contenido?: string })?.contenido).toBe(CONTENIDO);

    // ——— 2) PÁGINA PÚBLICA con el contenido editado ———
    // Guardar invalida el tag "legales"; reintenta por si el primer render
    // llega antes de que el servidor termine de revalidar.
    await expect(async () => {
      await page.goto("/legal/devoluciones");
      await expect(
        page.getByRole("heading", { level: 2, name: SUBTITULO }),
      ).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 45_000 });

    // El mini-formato se renderiza: negritas y viñeta con la MARCA.
    await expect(page.locator("strong", { hasText: MARCA })).toBeVisible();
    await expect(
      page
        .getByRole("listitem")
        .filter({ hasText: `Viñeta de prueba ${MARCA}` }),
    ).toBeVisible();
    // El h1 de la página se conserva y el texto oficial NO se muestra.
    await expect(
      page.getByRole("heading", { level: 1, name: "Devoluciones y Garantía" }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: H2_FALLBACK })).toBeHidden();

    // ——— 3) LIMPIEZA: borrar la clave vía service_role → vuelve el fallback ———
    const { error: errBorrado } = await admin()
      .from("configuracion")
      .delete()
      .eq("clave", CLAVE);
    expect(errBorrado).toBeNull();

    // El borrado por SQL no invalida la caché (1 h): guardar OTRO documento
    // desde el panel sí invalida el tag "legales" y la página relee la BD.
    await page.goto("/panel/legales");
    await page
      .getByRole("main")
      .getByLabel(`Contenido de ${TITULO_OTRA}`)
      .fill(`Texto de prueba ${MARCA}`);
    await Promise.all([
      page.waitForEvent("load", { timeout: 60_000 }),
      page
        .locator("form")
        .filter({ hasText: TITULO_OTRA })
        .getByRole("button", { name: "Guardar documento" })
        .click(),
    ]);

    // Guardar OTRA dejó vencido el tag, pero el servidor sirve lo viejo y relee
    // en segundo plano: se borran por SQL AMBAS filas antes del primer sondeo
    // para que esa relectura vea la BD limpia y la caché (1 h) no quede con la
    // MARCA para las demás pruebas.
    const { error: errLimpieza } = await admin()
      .from("configuracion")
      .delete()
      .in("clave", CLAVES);
    expect(errLimpieza).toBeNull();

    await expect(async () => {
      await page.goto("/legal/devoluciones");
      await expect(
        page.getByRole("heading", { name: H2_FALLBACK }),
      ).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 45_000 });

    // El contenido marcado ya no aparece por ningún lado.
    await expect(page.getByText(MARCA)).toHaveCount(0);

    // La caché compartida (1 h) quedó limpia también para el aviso de
    // privacidad: texto oficial, sin la MARCA.
    await page.goto("/legal/aviso-privacidad");
    await expect(
      page.getByRole("heading", { name: "Derechos ARCO" }),
    ).toBeVisible();
    await expect(page.getByText(MARCA)).toHaveCount(0);
  });
});
