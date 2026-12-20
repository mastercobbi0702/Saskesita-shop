/**
 * E2E · «Portada» del panel (spec panel-hoy §5): marquesina con vista previa,
 * producto destacado del héroe y series en portada; axe sin violaciones. Toca
 * filas GLOBALES (`configuracion.portada` y `productos.destacado_portada`): va
 * en serie, y lo que cambia lo devuelve guardando desde el panel, para que las
 * etiquetas de caché `portada` y `productos` queden invalidadas sin la MARCA.
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { tomarCandado } from "./helpers/candado";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { crearVariante, limpiarTodo } from "./helpers/siembra";

test.use({ storageState: ESTADO_SESION });
test.describe.configure({ mode: "serial" });

test.describe("E2E · Portada del panel", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  let portadaPrevia: { valor: unknown } | null = null;
  let destacadoPrevio: string | null = null;
  const serie = { nombre: `${MARCA} Serie portada`, slug: `${MARCA}-serie-portada` };

  let soltar: (() => Promise<void>) | undefined;

  test.beforeAll(async () => {
    // B7: portada.dinero.spec.ts también cambia el destacado y corre en otro worker: se espera a
    // que lo devuelva (tests/helpers/candado.ts). Sus dos pruebas tardan hasta 4 minutos.
    test.setTimeout(300_000);
    soltar = await tomarCandado("destacado_portada");
    const a = admin();
    portadaPrevia = (await a.from("configuracion").select("valor").eq("clave", "portada").maybeSingle()).data;
    destacadoPrevio =
      (await a.from("productos").select("id").eq("destacado_portada", true).maybeSingle()).data?.id ?? null;
    const { error } = await a.from("franquicias").insert({ ...serie, en_portada: true, orden: 0 });
    expect(error).toBeNull();
  });

  test.afterAll(async () => {
    // Red de seguridad: la prueba ya deja todo como estaba desde el panel.
    try {
      const a = admin();
      if (portadaPrevia) {
        await a.from("configuracion").upsert({ clave: "portada", valor: portadaPrevia.valor }, { onConflict: "clave" });
      } else {
        await a.from("configuracion").delete().eq("clave", "portada");
      }
      await a.from("productos").update({ destacado_portada: false }).eq("destacado_portada", true);
      if (destacadoPrevio) await a.from("productos").update({ destacado_portada: true }).eq("id", destacadoPrevio);
      await a.from("franquicias").delete().eq("slug", serie.slug);
      await limpiarTodo();
    } finally {
      await soltar?.();
    }
  });

  test("marquesina, destacado y series", async ({ page }) => {
    test.setTimeout(120_000);
    const a = admin();
    const v = await crearVariante({ precio: 480 });
    const { error: errFoto } = await a
      .from("productos")
      .update({ imagenes: [`https://ejemplo.test/${MARCA}.png`] })
      .eq("id", v.productoId);
    expect(errFoto).toBeNull();
    // El editor arranca vacío; la fila previa se devuelve en el paso 3.
    await a.from("configuracion").delete().eq("clave", "portada");

    await page.goto("/panel/portada");
    await expect(page.getByRole("heading", { level: 1, name: "Portada" })).toBeVisible();
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations).toEqual([]);

    // 1) Series: la marcada para la portada sale en la lista; se elige en Series.
    const series = page.getByRole("region", { name: "Colecciones por serie" });
    await expect(series.getByRole("listitem").filter({ hasText: serie.nombre })).toBeVisible();
    await expect(series.getByRole("link", { name: "Elegir y ordenar en Series" })).toHaveAttribute(
      "href",
      "/panel/series",
    );

    // 2) Marquesina: un aviso con vista previa; se guarda normalizado.
    const marquesina = page.getByRole("region", { name: "Marquesina de avisos" });
    await marquesina.getByRole("button", { name: "+ Agregar aviso" }).click();
    await marquesina.getByLabel("Texto del aviso 1").fill(`  Aviso   ${MARCA} `);
    await expect(marquesina.getByRole("list", { name: "Vista previa de la marquesina" })).toContainText(
      `Aviso ${MARCA}`,
    );
    await Promise.all([
      page.waitForEvent("load"),
      marquesina.getByRole("button", { name: "Guardar marquesina" }).click(),
    ]);
    const { data: guardada } = await a.from("configuracion").select("valor").eq("clave", "portada").single();
    expect(guardada!.valor).toEqual({ marquesina: [{ texto: `Aviso ${MARCA}`, inicio_en: null, fin_en: null }] });
    await expect(page.getByRole("region", { name: "Marquesina de avisos" }).getByLabel("Texto del aviso 1")).toHaveValue(
      `Aviso ${MARCA}`,
    );

    // 3) Se devuelve la fila previa; el guardado del destacado invalida `portada`.
    if (portadaPrevia) {
      await a.from("configuracion").upsert({ clave: "portada", valor: portadaPrevia.valor }, { onConflict: "clave" });
    } else {
      await a.from("configuracion").delete().eq("clave", "portada");
    }

    // 4) Destacado: el producto con foto de la prueba.
    const destacado = () => page.getByRole("region", { name: "Colección destacada del héroe" });
    await destacado().getByLabel("Producto destacado").selectOption(v.productoId);
    await Promise.all([
      page.waitForEvent("load"),
      destacado().getByRole("button", { name: "Guardar destacado" }).click(),
    ]);
    const { data: elegido } = await a.from("productos").select("id").eq("destacado_portada", true).single();
    expect(elegido!.id).toBe(v.productoId);

    // 5) Se devuelve el destacado de antes (o ninguno) desde el panel.
    const opcionPrevia = destacadoPrevio
      ? await destacado().locator(`option[value="${destacadoPrevio}"]`).count()
      : 0;
    await destacado()
      .getByLabel("Producto destacado")
      .selectOption(opcionPrevia > 0 ? destacadoPrevio! : "");
    await Promise.all([
      page.waitForEvent("load"),
      destacado().getByRole("button", { name: "Guardar destacado" }).click(),
    ]);
    const { data: despues } = await a.from("productos").select("id").eq("destacado_portada", true).maybeSingle();
    expect(despues?.id ?? null).toBe(opcionPrevia > 0 ? destacadoPrevio : null);
  });
});
