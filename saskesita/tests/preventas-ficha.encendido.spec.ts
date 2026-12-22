/**
 * Fase 5 · ficha de preventa con cierre, cupo y límite (spec preventas §7 y §9
 * «ficha con contador, cupo y cerrada»). El bloque de preventa solo se ve con la
 * tienda encendida (docs/legal). Corre solo con PRUEBA_ENCENDIDO=1, contra el servidor de la
 * configuración activa (encenderTienda/apagarTienda toman el `baseURL` del proyecto). Los
 * pedidos se siembran como la tienda, con service role (tests/helpers/crear-pedido.ts, B7 T2).
 */
import { existsSync } from "node:fs";
import type { Page } from "@playwright/test";
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { ipDePrueba } from "./helpers/acceso";
import { crearAdmin } from "./helpers/clientes";
import { credencialesPresentes } from "./helpers/entorno";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { consultaPg } from "./helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "./helpers/siembra";
import { apartar, crearPreventaProducto } from "./helpers/fila";
import { fechaCentro } from "./helpers/preventas-bd";

test.describe.configure({ mode: "serial" });

// Con la tienda encendida crear_pedido exige la casilla de términos.
const CON_TERMINOS = { extra: { acepta_terminos: true } };
// Con la fase 4 en la base, el estado bloqueado trae «Avísame» en lugar del botón (Tarea 8, Step 3).
const CON_AVISAME = existsSync("src/components/tienda/Avisame.tsx");
// C-026: el JSON-LD Product debe decir lo mismo que el botón (Google penaliza los datos incoherentes).
const disponibilidad = async (page: Page) =>
  (await page.locator('script[type="application/ld+json"]').allTextContents())
    .map((t) => JSON.parse(t))
    .find((b) => b["@type"] === "Product")?.offers?.availability;
const slugDe = async (productoId: string) =>
  (await consultaPg<{ slug: string }>("select slug from public.productos where id = $1", [productoId]))[0].slug;
// «mayo de 2027», como mesAnio de src/lib/checkout/entrega.ts.
const mesAnio = (f: string) =>
  new Intl.DateTimeFormat("es-MX", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${f}T12:00:00Z`));

test.describe("E2E · ficha de preventa (fase 5)", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );
  test.beforeAll(async () => {
    await asegurarConfig();
    await encenderTienda();
  });
  test.afterAll(async () => {
    await apagarTienda();
    await limpiarTodo();
  });

  test("abierta: cierre con contador, «Queda 1 lugar» y límite por persona", async ({ page }) => {
    const p = await crearPreventaProducto({
      cupo: 2,
      limite: 1,
      cierreEn: new Date(Date.now() + 2 * 86_400_000).toISOString(),
    });
    await apartar(p.varianteId, 1, CON_TERMINOS);
    await page.goto(`/producto/${await slugDe(p.productoId)}`);
    await expect(page.getByText(/^Cierra el .* \(hora del Centro\)/)).toBeVisible();
    await expect(page.getByRole("timer")).toContainText(/faltan 1 d/);
    await expect(page.getByText("Queda 1 lugar")).toBeVisible();
    await expect(page.getByText("Hasta 1 por persona")).toBeVisible();
    await expect(page.getByRole("button", { name: /Reservar|Apartar/ })).toBeEnabled();
    expect(await disponibilidad(page)).toBe("https://schema.org/PreOrder");
  });

  test("cupo lleno y cerrada: la ficha lo dice y no deja apartar", async ({ page }) => {
    const lleno = await crearPreventaProducto({ cupo: 1 });
    await apartar(lleno.varianteId, 1, CON_TERMINOS);
    await page.goto(`/producto/${await slugDe(lleno.productoId)}`);
    await expect(page.getByText("Cupo lleno").first()).toBeVisible();
    // «Agregar una unidad» (cantidad) y «Agregar a favoritos» también empiezan con «Agregar»: el botón de compra es otro.
    await expect(page.getByRole("button", { name: /^(Reservar|Apartar|Agregar al carrito)/ })).toHaveCount(0);
    if (CON_AVISAME) {
      await expect(page.getByRole("form", { name: "Avísame si se libera un lugar" })).toBeVisible();
    } else {
      await expect(page.getByRole("button", { name: "Cupo lleno" })).toBeDisabled();
    }
    expect(await disponibilidad(page)).toBe("https://schema.org/OutOfStock");

    const cerrada = await crearPreventaProducto({ cierreEn: new Date(Date.now() - 60_000).toISOString() });
    await page.goto(`/producto/${await slugDe(cerrada.productoId)}`);
    await expect(page.getByText("Preventa cerrada").first()).toBeVisible();
    await expect(page.getByRole("button", { name: /^(Reservar|Apartar|Agregar al carrito)/ })).toHaveCount(0);
    if (CON_AVISAME) {
      await expect(page.getByRole("form", { name: "Avísame si abren más" })).toBeVisible();
    } else {
      await expect(page.getByRole("button", { name: "Preventa cerrada" })).toBeDisabled();
    }
    expect(await disponibilidad(page)).toBe("https://schema.org/OutOfStock");
  });

  // B5 T4 · inv:preventas/PV-06/4 (T&C 6.1): tras «Cambiar fecha y avisar», la ficha con la tienda
  // encendida dice el mes y el año nuevos. La pantalla, el caché y la compra nueva se prueban en
  // preventas-editor.dinero.spec.ts.
  test("tras cambiar la fecha estimada, la ficha dice el mes y el año nuevos", async ({ page }) => {
    // R14: su propia IP, para no chocar con el límite por IP de otras suites.
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
    const p = await crearPreventaProducto();
    const [{ vieja }] = await consultaPg<{ vieja: string }>(
      "select fecha_estimada_llegada::text as vieja from public.productos where id = $1",
      [p.productoId],
    );
    const nueva = fechaCentro(150);
    const jefa = await crearAdmin();
    const r = await jefa.sb.rpc("cambiar_fecha_estimada", { p_producto_id: p.productoId, p_fecha: nueva });
    expect(r.error).toBeNull();

    await page.goto(`/producto/${await slugDe(p.productoId)}`);
    const ficha = page.getByRole("region", { name: "Preventa", exact: true });
    await expect(ficha).toContainText(
      `Llega a la tienda aprox. en ${mesAnio(nueva)}. Es una fecha estimada del fabricante; si cambia, te avisamos.`,
    );
    await expect(ficha).not.toContainText(mesAnio(vieja));
  });
});
