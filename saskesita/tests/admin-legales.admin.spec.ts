import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { credencialesPresentes } from "./helpers/entorno";

/**
 * Pruebas E2E de la página de Legales del panel (`/panel/legales`) con sesión
 * de administradora (proyecto `admin`, reutiliza la sesión de `auth.setup.ts`).
 *
 * SOLO LECTURA: verifica la estructura (los 3 editores con su textarea, el
 * contador de caracteres y su botón de guardar) sin guardar nada. El flujo que
 * SÍ muta (guardar → página pública → limpiar) vive en
 * `legales-editables.dinero.spec.ts`.
 */

const DOCUMENTOS = [
  { titulo: "Términos y Condiciones", ruta: "/legal/terminos" },
  { titulo: "Aviso de Privacidad", ruta: "/legal/aviso-privacidad" },
  { titulo: "Devoluciones y Garantía", ruta: "/legal/devoluciones" },
];

test.describe("Panel · Legales (/panel/legales)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/panel/legales");
  });

  test("muestra el encabezado de la sección", async ({ page }) => {
    const main = page.getByRole("main");
    await expect(
      main.getByRole("heading", { level: 1, name: "Textos legales" }),
    ).toBeVisible();
    await expect(main.getByText(/texto oficial/).first()).toBeVisible();
  });

  test("muestra un editor por documento con su textarea etiquetado", async ({
    page,
  }) => {
    const main = page.getByRole("main");

    for (const { titulo } of DOCUMENTOS) {
      await expect(
        main.getByRole("heading", { level: 2, name: titulo }),
      ).toBeVisible();
      // Cada textarea tiene un label propio ("Contenido de <documento>").
      await expect(main.getByLabel(`Contenido de ${titulo}`)).toBeVisible();
    }
  });

  // B6 T7: arriba del editor del aviso, la revisión del encendido (pendientes_aviso_privacidad).
  // Con la sesión de la administradora la lectura funciona: nunca «No se pudo revisar».
  // B7 T0 (6): lo esperado sale de lo que está sembrado en la base, no de «una de las dos»: sin
  // aviso publicado (la pila apagada) → «Antes de encender…» con «falta publicar el aviso nuevo»;
  // con el aviso completo (las compuertas del encendido, prepararCompuertas) → «listo ✓».
  test("muestra lo que le falta al Aviso de privacidad para encender, según lo sembrado", async ({ page }) => {
    test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
    const sb = admin();
    const main = page.getByRole("main");
    const necesita = main.getByText("Antes de encender la tienda, el Aviso de privacidad necesita:", { exact: true });
    const listo = main.getByText("Aviso de privacidad listo para encender la tienda ✓", { exact: true });
    // B7-bis T2: lo sembrado y la página se leen en la misma vuelta. Otra spec que guarda el aviso en
    // paralelo (legales-editables) lo cambia entre la lectura de la base y la recarga: entonces la
    // página no cuadra con lo leído y se vuelve a leer todo, hasta que las dos dicen lo mismo.
    await expect(async () => {
      const { data: aviso } = await sb
        .from("configuracion")
        .select("valor")
        .eq("clave", "legal_aviso_privacidad")
        .maybeSingle();
      const { data: pendientes, error } = await sb.rpc("pendientes_aviso_privacidad");
      expect(error, error?.message).toBeNull();
      const faltas = ((pendientes ?? []) as string[]).map((p) => p.replace(/^aviso_privacidad: /, ""));
      if (!aviso) {
        expect(faltas).toEqual([
          "falta publicar el aviso nuevo: pégalo en Textos legales → Aviso de Privacidad y guárdalo (mientras, la tienda muestra el aviso viejo)",
        ]);
      }
      await page.reload();
      if (faltas.length === 0) {
        await expect(listo).toBeVisible({ timeout: 5_000 });
        await expect(necesita).toHaveCount(0, { timeout: 1_000 });
      } else {
        await expect(necesita).toBeVisible({ timeout: 5_000 });
        await expect(listo).toHaveCount(0, { timeout: 1_000 });
        const lista = main.getByRole("region", { name: "Lo que le falta al Aviso de privacidad" }).getByRole("listitem");
        await expect(lista).toHaveText(faltas, { timeout: 1_000 });
      }
    }).toPass({ timeout: 60_000 });
    await expect(main.getByText("No se pudo revisar el Aviso de privacidad")).toHaveCount(0);
  });

  test("cada editor enlaza a su página pública", async ({ page }) => {
    const main = page.getByRole("main");

    for (const { ruta } of DOCUMENTOS) {
      await expect(main.getByRole("link", { name: ruta })).toHaveAttribute(
        "href",
        ruta,
      );
    }
  });

  test("cada editor tiene contador de caracteres y botón de guardar", async ({
    page,
  }) => {
    const main = page.getByRole("main");

    // Un botón "Guardar documento" por editor.
    await expect(
      main.getByRole("button", { name: "Guardar documento" }),
    ).toHaveCount(DOCUMENTOS.length);

    // Contador "n / 50,000 caracteres" por editor (el máximo permitido).
    await expect(main.getByText(/\/ 50,000 caracteres/)).toHaveCount(
      DOCUMENTOS.length,
    );
  });

  test("el contador refleja lo tecleado sin guardar nada", async ({ page }) => {
    const editor = page
      .getByRole("main")
      .getByLabel("Contenido de Términos y Condiciones");

    await editor.fill("Hola");
    // La sección del editor de Términos muestra "4 / 50,000".
    await expect(
      page.getByText(/^4 \/ 50,000 caracteres$/).first(),
    ).toBeVisible();
    // NO se guarda: la prueba es no-mutante (no se pulsa "Guardar documento").
  });

  test('el sidebar del panel incluye el enlace "Textos legales"', async ({ page }) => {
    await expect(
      page
        .getByRole("complementary")
        .getByRole("link", { name: "Textos legales", exact: true }),
    ).toHaveAttribute("href", "/panel/legales");
  });
});
