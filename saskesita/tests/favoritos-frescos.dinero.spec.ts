/**
 * B2 T12 · CAT-08/6 · La lista de favoritos guarda una «foto» de cada tarjeta
 * en localStorage; al abrir /favoritos se pone al día con la BD: el precio y
 * el «Agotado» de hoy, y los productos desactivados se quitan con un aviso.
 * Crea datos reales en la Supabase local y los limpia por MARCA.
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { ipDePrueba } from "./helpers/acceso";
import { admin } from "./helpers/clientes";
import { credencialesPresentes } from "./helpers/entorno";
import { crearPreventaProducto } from "./helpers/fila";
import { crearVariante, limpiarTodo } from "./helpers/siembra";

const CLAVE_FAVORITOS = "saskesita_favoritos_v1";
const AVISO = "1 de tus favoritos ya no está disponible y lo quitamos de tu lista.";

async function nombreDe(id: string): Promise<string> {
  const { data } = await admin().from("productos").select("nombre").eq("id", id).single();
  return (data as { nombre: string }).nombre;
}

/** La «foto» que guardó la tienda web cuando la clienta tocó el ♡. */
function foto(id: string, nombre: string, precio: string, extra: Record<string, unknown> = {}) {
  return { id, categoria: "Figura", nombre, precio, agotado: false, stockTotal: 5, href: "/catalogo", ...extra };
}

/** Siembra los favoritos UNA vez por pestaña: al recargar se lee lo que guardó la tienda web. */
async function sembrarUnaVez(page: Page, favoritos: unknown[]) {
  await page.addInitScript(
    ([clave, f]) => {
      if (window.sessionStorage.getItem("qa-sembrado")) return;
      window.localStorage.setItem(clave as string, JSON.stringify(f));
      window.sessionStorage.setItem("qa-sembrado", "1");
    },
    [CLAVE_FAVORITOS, favoritos] as const,
  );
}

/**
 * Anota si el precio viejo llegó a pintarse en <main> en CUALQUIER momento (no
 * solo al final): un observador revisa cada cambio del DOM desde que carga la página.
 */
async function vigilarPrecioViejo(page: Page, precio: string) {
  await page.addInitScript((p) => {
    const w = window as unknown as { __precioViejo?: boolean };
    w.__precioViejo = false;
    new MutationObserver(() => {
      if (document.querySelector("main")?.textContent?.includes(p)) w.__precioViejo = true;
    }).observe(document, { childList: true, subtree: true, characterData: true });
  }, precio);
}

/** La lectura de la BD (la Server Action que /favoritos manda por POST) falla o no contesta. */
async function romperLectura(page: Page, como: "falla" | "cuelga") {
  await page.route("**/favoritos", (route) => {
    const req = route.request();
    if (req.method() !== "POST" || !req.headers()["next-action"]) return route.fallback();
    return como === "falla" ? route.abort("failed") : new Promise<void>(() => {});
  });
}

test.describe("E2E · favoritos con precio y estado al día (B2 T12)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.beforeEach(async ({ page }) => {
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("precio de hoy, agotado marcado y el desactivado se quita con aviso", async ({ page }) => {
    const vigente = await crearVariante({ precio: 500, stock: 5 });
    const desactivado = await crearVariante({ precio: 300, stock: 5, estado: "inactivo" });
    const agotado = await crearVariante({ precio: 350, stock: 0 });
    const [nVigente, nDesactivado, nAgotado] = await Promise.all(
      [vigente, desactivado, agotado].map((v) => nombreDe(v.productoId)),
    );
    await sembrarUnaVez(page, [
      foto(vigente.productoId, nVigente, "400.00"),
      foto(desactivado.productoId, nDesactivado, "300.00"),
      foto(agotado.productoId, nAgotado, "350.00"),
    ]);
    await vigilarPrecioViejo(page, "$400.00");

    await page.goto("/favoritos");
    await expect(page.getByRole("status").filter({ hasText: AVISO })).toBeVisible();

    const tVigente = page.getByRole("link", { name: `Ver producto: ${nVigente}` });
    await expect(tVigente).toContainText("$500.00");
    await expect(tVigente).not.toContainText("$400.00");
    // «Cargando…» tapa la lista hasta ponerse al día: el precio viejo nunca se pintó.
    expect(await page.evaluate(() => (window as unknown as { __precioViejo?: boolean }).__precioViejo)).toBe(false);
    const tAgotado = page.getByRole("link", { name: `Ver producto: ${nAgotado} (Agotado · sin piezas)` });
    await expect(tAgotado).toContainText("Agotado · sin piezas");
    await expect(page.getByText(nDesactivado, { exact: true })).toHaveCount(0);
    // El header cuenta los que quedan.
    await expect(page.getByRole("banner").getByRole("link", { name: "Favoritos (2)", exact: true })).toBeVisible();

    // El aviso es una región viva que no rompe la página para lectores de pantalla.
    await page.emulateMedia({ reducedMotion: "reduce" });
    const axe = await new AxeBuilder({ page }).include("main").withTags(["wcag2a", "wcag2aa", "wcag22aa"]).analyze();
    expect(axe.violations.filter((x) => x.impact === "serious" || x.impact === "critical")).toEqual([]);

    // Lo guardado ya está al día: al recargar no vuelve el desactivado ni el aviso.
    const guardados = await page.evaluate(
      (k) => (JSON.parse(localStorage.getItem(k) ?? "[]") as { id: string; precio: string }[]).map((p) => [p.id, p.precio]),
      CLAVE_FAVORITOS,
    );
    expect(guardados).toEqual([
      [vigente.productoId, "500.00"],
      [agotado.productoId, "350.00"],
    ]);
    await page.reload();
    await page.waitForLoadState("networkidle");
    await expect(tVigente).toContainText("$500.00");
    await expect(page.getByText(AVISO)).toHaveCount(0);
  });

  test("una preventa que cerró después de guardarse sale «Agotado · preventa cerrada», sin «Reservar»", async ({ page }) => {
    const cerrada = await crearPreventaProducto({ precio: 1000, cierreEn: new Date(Date.now() - 3_600_000).toISOString() });
    const nombre = await nombreDe(cerrada.productoId);
    // La foto se guardó cuando la preventa seguía abierta.
    await sembrarUnaVez(page, [
      foto(cerrada.productoId, nombre, "1000.00", { preventa: true, motivoNoComprable: null, anticipo: "Apártala con $500.00" }),
    ]);

    await page.goto("/favoritos");
    const tarjeta = page.getByRole("link", { name: `Ver preventa: ${nombre} (Agotado · preventa cerrada)` });
    await expect(tarjeta).toContainText("Agotado · preventa cerrada");
    await expect(tarjeta).not.toContainText("Reservar");
  });

  test("si la lectura falla, muestra lo guardado y no se queda en «Cargando…»", async ({ page }) => {
    const vigente = await crearVariante({ precio: 500, stock: 5 });
    const nombre = await nombreDe(vigente.productoId);
    await sembrarUnaVez(page, [foto(vigente.productoId, nombre, "400.00")]);
    await romperLectura(page, "falla");

    await page.goto("/favoritos");
    await expect(page.getByRole("link", { name: `Ver producto: ${nombre}` })).toContainText("$400.00");
    await expect(page.getByText("Cargando…")).toHaveCount(0);
    await expect(page.getByText(AVISO)).toHaveCount(0);
  });

  test("si la lectura no contesta, a los pocos segundos muestra lo guardado", async ({ page }) => {
    const vigente = await crearVariante({ precio: 500, stock: 5 });
    const nombre = await nombreDe(vigente.productoId);
    await sembrarUnaVez(page, [foto(vigente.productoId, nombre, "400.00")]);
    await romperLectura(page, "cuelga");

    // Sin «Cargando…» tras el goto: con la ruta colgada, Playwright tarda ~10 s en
    // devolver el goto, después del límite de 8 s. Sin el límite nunca sale la lista.
    await page.goto("/favoritos");
    await expect(page.getByRole("link", { name: `Ver producto: ${nombre}` })).toContainText("$400.00", { timeout: 20_000 });
    await expect(page.getByText("Cargando…")).toHaveCount(0);
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });

  test("si todos ya no están, queda la lista vacía con el aviso", async ({ page }) => {
    const desactivado = await crearVariante({ precio: 300, stock: 5, estado: "inactivo" });
    await sembrarUnaVez(page, [foto(desactivado.productoId, await nombreDe(desactivado.productoId), "300.00")]);

    await page.goto("/favoritos");
    await expect(page.getByRole("status").filter({ hasText: AVISO })).toBeVisible();
    await expect(page.getByText("Aún no tienes favoritos")).toBeVisible();
  });
});
