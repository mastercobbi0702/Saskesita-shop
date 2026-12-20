/**
 * B7 T5 (inv: Barrido 10) · «Publicar versión» de los Términos en /panel/legales, con la tienda
 * encendida, de punta a punta:
 *  - la administradora publica una versión nueva por la pantalla (con el diálogo del panel);
 *  - /legal/terminos ya muestra la nueva, en la primera visita, y `?v=` también;
 *  - el checkout la pide aceptar: el pedido guarda esa versión y cuándo la aceptó;
 *  - el ticket de «Mi pedido» la enlaza (B2 T10).
 *
 * Una versión publicada es inmutable y pasa a ser la vigente de TODA la base local. Por eso corre
 * en el proyecto `encendido` (solo, con `--workers 1`) y al terminar la borra con los
 * disparadores apagados (como el apagado de la suite, tests/helpers/suite-encendida.ts), suelta los
 * pedidos que la aceptaron e invalida la caché. El texto lleva una marca fija para reconocer y
 * borrar la de una corrida que se cortó.
 * Corre solo con PRUEBA_ENCENDIDO=1, la Supabase local, CRON_SECRET y la sesión de la administradora.
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { Client } from "pg";
import { nuevoContexto } from "./helpers/acceso";
import { aceptarConfirmaciones } from "./helpers/confirmacion";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { apagarTienda, encenderTienda, revalidarConfig } from "./helpers/encendido";
import { DB_URL } from "./helpers/limpieza";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { consultaPg } from "./helpers/pedido-confiable";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";

test.use({ storageState: ESTADO_SESION });
test.describe.configure({ mode: "serial" });

const CLAVE_CARRITO = "saskesita_carrito_v1";
/** Marca fija del texto: así se reconocen las versiones que dejó esta spec, aunque la corrida se corte. */
const MARCA_TEXTO = "Versión de prueba de B7 T5";

/** Borra las versiones de esta spec (inmutables: con los disparadores apagados) y suelta sus pedidos. */
async function borrarVersionesDePrueba(): Promise<string[]> {
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  try {
    await c.query("begin");
    await c.query("set local session_replication_role = replica");
    const { rows } = await c.query<{ version: string }>(
      "select version from public.terminos_versiones where texto like '%' || $1 || '%'",
      [MARCA_TEXTO],
    );
    const versiones = rows.map((r) => r.version);
    await c.query("update public.pedidos set version_terminos = null where version_terminos = any($1)", [versiones]);
    await c.query("delete from public.terminos_versiones where version = any($1)", [versiones]);
    await c.query("commit");
    return versiones;
  } catch (e) {
    await c.query("rollback");
    throw e;
  } finally {
    await c.end();
  }
}

test.describe("E2E · publicar una versión de los Términos y que la pida el checkout (B7 T5)", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  test.beforeAll(async () => {
    await asegurarConfig();
    // La de una corrida cortada sería la vigente y cambiaría el número sugerido.
    if ((await borrarVersionesDePrueba()).length > 0) await revalidarConfig();
    await encenderTienda();
  });
  test.afterAll(async () => {
    try {
      await borrarVersionesDePrueba();
    } finally {
      // apagarTienda invalida `config` y `legales`: la página de Términos vuelve a la de antes.
      await apagarTienda();
      await limpiarTodo();
    }
  });

  test("se publica por el panel, /legal/terminos la muestra, el checkout la pide y el ticket la enlaza", async ({
    page,
    browser,
  }) => {
    test.setTimeout(150_000);
    const texto = `## 1. Quién te vende\n${MARCA_TEXTO} (${MARCA}). Saskesita vende en su tienda web.`;

    // ——— Publicar ———
    await aceptarConfirmaciones(page);
    await page.goto("/panel/legales");
    const region = page.getByRole("region", { name: "Versiones publicadas de los Términos" });
    const version = await region.getByLabel("Número de versión").inputValue();
    expect(version).toMatch(/^\d+\.\d+$/);
    await region.getByLabel("Texto de la versión a publicar").fill(texto);
    await region.getByRole("button", { name: "Publicar versión" }).click();
    // Recarga al publicar: la lista ya trae la nueva y el número sugerido es el siguiente.
    await expect(region.getByText(new RegExp(`^Versión ${version.replace(".", "\\.")} · publicada el`))).toBeVisible({
      timeout: 15_000,
    });
    await expect(region.getByLabel("Número de versión")).not.toHaveValue(version);
    const [fila] = await consultaPg<{ texto: string; incluye_pena_l2: boolean }>(
      "select texto, incluye_pena_l2 from public.terminos_versiones where version = $1",
      [version],
    );
    expect(fila).toEqual({ texto, incluye_pena_l2: false });

    const contexto = await nuevoContexto(browser);
    try {
      const clienta = await contexto.newPage();

      // ——— /legal/terminos: la vigente es la nueva, sin esperar; ?v= la muestra igual ———
      await clienta.goto("/legal/terminos");
      await expect(clienta.getByRole("main")).toContainText(`${MARCA_TEXTO} (${MARCA}).`);
      await clienta.goto(`/legal/terminos?v=${version}`);
      await expect(clienta.getByRole("main")).toContainText(`${MARCA_TEXTO} (${MARCA}).`);

      // ——— Checkout: la casilla enlaza los Términos vigentes y el pedido guarda esa versión ———
      const v = await crearVariante({ precio: 450, stock: 5 });
      const articulo = {
        varianteId: v.varianteId, slug: `${MARCA}-terminos`, nombre: "Producto términos", categoria: "Figura",
        emoji: "🎎", varianteDesc: null, precio: 450, esPreventa: false, anticipoPct: null, cantidad: 1, stockMax: 50,
      };
      await clienta.addInitScript(
        ([clave, a]) => window.localStorage.setItem(clave as string, JSON.stringify([a])),
        [CLAVE_CARRITO, articulo] as const,
      );
      await clienta.goto("/checkout");
      await clienta.getByPlaceholder("Tu nombre completo").fill("QA Términos");
      await clienta.getByPlaceholder("correo@ejemplo.com").fill(`${MARCA}-terminos@saskesita.test`);
      await clienta.getByPlaceholder("Calle, número, colonia").fill("Calle de Prueba 1");
      await clienta.getByPlaceholder("Acapulco").fill("Acapulco");
      await clienta.getByPlaceholder("Guerrero").fill("Guerrero");
      await clienta.getByPlaceholder("39300").fill("39300");
      await clienta.getByRole("radio", { name: /Estafeta/ }).check({ force: true });
      await clienta.getByRole("radio", { name: /Transferencia manual/ }).check({ force: true });
      const casilla = clienta.locator("label[for='acepta-terminos']");
      await expect(casilla.getByRole("link", { name: "Términos y condiciones" })).toHaveAttribute(
        "href",
        "/legal/terminos",
      );
      await clienta.getByRole("checkbox", { name: /Leí y acepto los Términos/ }).check();
      await clienta.getByRole("checkbox", { name: /Leí el Aviso de privacidad/ }).check();
      await clienta.getByRole("button", { name: /Confirmar pedido/ }).click();
      await clienta.waitForURL(/\/pedido\/SK-\d+/, { timeout: 20_000 });
      const numero = decodeURIComponent(clienta.url().split("/").pop()!.split("?")[0]);
      const [pedido] = await consultaPg<{ version_terminos: string; acepto_terminos_en: string | null }>(
        "select version_terminos, acepto_terminos_en from public.pedidos where numero = $1",
        [numero],
      );
      expect(pedido.version_terminos).toBe(version);
      expect(pedido.acepto_terminos_en).not.toBeNull();

      // ——— Ticket de «Mi pedido» (oculto en pantalla: se revisa su contenido) ———
      const ticket = clienta.locator("#ticket-imprimible");
      const enlace = ticket.locator(`a[href$="/legal/terminos?v=${encodeURIComponent(version)}"]`);
      await expect(enlace).toHaveCount(1);
      await expect(ticket).toContainText(`Términos aceptados: versión ${version} del `);
    } finally {
      await contexto.close();
    }
  });
});
