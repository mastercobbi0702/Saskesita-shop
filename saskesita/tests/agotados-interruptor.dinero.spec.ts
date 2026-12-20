/**
 * B7 T7 (inv: Catálogo 10) · «Mostrar agotados en la tienda» (Anexo A.4 de la spec; S6-4) en la
 * tienda, no solo en la base: configuracion-agotados.dinero.spec.ts prueba el interruptor del panel.
 *
 *  - Apagado, la búsqueda y el catálogo ya no listan el producto de contado agotado (el de piezas
 *    sí), pero su ficha sigue abriendo por su dirección (spec A.4).
 *  - El sitemap, como está hoy: sigue al interruptor. Apagado, la ficha agotada sale del sitemap
 *    aunque abra por su dirección; encendido, vuelve. Se fija así y se anota (decisión pendiente de
 *    SEO, como `robots.txt`): si se cambia a propósito, se cambia esta prueba.
 *  - Encendido otra vez, vuelve a listarse, marcado y al final.
 *
 * El interruptor es configuración GLOBAL que leen las demás E2E (catálogo sembrado, caché, avisos):
 * la prueba toma el candado de la configuración EXCLUSIVO (tests/helpers/candado.ts) y lo devuelve
 * dentro de la misma prueba, desde el panel, para que las etiquetas de caché queden invalidadas.
 * Proyecto `dinero` con la sesión de la administradora; limpia por MARCA.
 */
import "./helpers/setup-ws";
import type { APIRequestContext, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA, TIENDA_ENCENDIDA } from "./helpers/entorno";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { consultaPg } from "./helpers/pedido-confiable";
import { crearVariante, limpiarTodo } from "./helpers/siembra";

test.use({ storageState: ESTADO_SESION, configGlobal: "exclusivo" });

const valorEnBase = async () =>
  (await admin().from("configuracion").select("valor").eq("clave", "mostrar_agotados").single()).data!.valor;

/** Guarda el interruptor desde /panel/configuracion (la acción invalida `config`, `productos` y `catalogo`). */
async function guardarInterruptor(page: Page, mostrar: boolean): Promise<void> {
  await page.goto("/panel/configuracion");
  const seccion = page.getByRole("region", { name: "Mostrar agotados en la tienda" });
  const interruptor = seccion.getByRole("switch", { name: "Mostrar agotados" });
  await interruptor.setChecked(mostrar);
  await Promise.all([page.waitForEvent("load"), seccion.getByRole("button", { name: "Guardar interruptor" }).click()]);
  await expect(interruptor).toBeChecked({ checked: mostrar });
  expect(await valorEnBase()).toBe(mostrar);
}

/** ¿Qué fichas trae el sitemap? Es ISR (60 s, etiquetas `config`, `catalogo` y `productos`). */
async function enSitemap(request: APIRequestContext, slugs: string[]): Promise<boolean[]> {
  const respuesta = await request.get("/sitemap.xml");
  expect(respuesta.status()).toBe(200);
  const xml = await respuesta.text();
  return slugs.map((s) => xml.includes(`/producto/${s}</loc>`));
}

test.describe("E2E · «Mostrar agotados» en la tienda (B7 T7)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  test.afterEach(async ({ page }) => {
    // Bajo el mismo candado exclusivo: si la prueba se cayó con el interruptor apagado, se enciende
    // desde el panel, que invalida la caché (escribirlo en la base no la invalida).
    if ((await valorEnBase()) === false) await guardarInterruptor(page, true);
  });
  test.afterAll(async () => {
    // Red de seguridad, como configuracion-agotados.dinero.spec.ts.
    await admin().from("configuracion").upsert({ clave: "mostrar_agotados", valor: true }, { onConflict: "clave" });
    await limpiarTodo();
  });

  test("apagado no se lista pero su ficha abre; el sitemap lo sigue; encendido vuelve al final", async ({
    page,
    request,
  }) => {
    test.setTimeout(180_000);
    await admin().from("configuracion").upsert({ clave: "mostrar_agotados", valor: true }, { onConflict: "clave" });
    const fabricante = { nombre: `${MARCA} Fabricante Interruptor`, slug: `${MARCA}-fab-interruptor` };
    const { data: fab, error } = await admin().from("fabricantes").insert(fabricante).select("id").single();
    if (error || !fab) throw new Error(`fabricante: ${error?.message}`);
    const nombreAgotado = `${MARCA} Interruptor Agotado`;
    const nombreConPiezas = `${MARCA} Interruptor Con Piezas`;
    const agotado = await crearVariante({ nombre: nombreAgotado, precio: 333, stock: 0, fabricanteId: fab.id });
    const conPiezas = await crearVariante({ nombre: nombreConPiezas, precio: 333, stock: 3, fabricanteId: fab.id });
    const slugs = await consultaPg<{ id: string; slug: string }>(
      "select id, slug from public.productos where id = any($1::uuid[])",
      [[agotado.productoId, conPiezas.productoId]],
    );
    const slugAgotado = slugs.find((s) => s.id === agotado.productoId)!.slug;
    const slugConPiezas = slugs.find((s) => s.id === conPiezas.productoId)!.slug;

    const main = page.locator("main");
    const tarjetas = main.locator('a[href^="/producto/"]');
    // El aria-label de la tarjeta agotada agrega el motivo entre paréntesis.
    const tarjetaAgotado = main.getByRole("link", { name: `Ver producto: ${nombreAgotado}` });
    // La búsqueda (sin caché) y el catálogo filtrado por el fabricante (cacheado 60 s por filtros).
    const listas = [
      `/catalogo?q=${encodeURIComponent(`${MARCA} interruptor`)}`,
      `/catalogo?fabricante=${fabricante.slug}`,
    ];

    // ——— Apagado ———
    await guardarInterruptor(page, false);
    for (const lista of listas) {
      await page.goto(lista);
      await expect(main.getByRole("link", { name: `Ver producto: ${nombreConPiezas}` }), lista).toBeVisible();
      await expect(tarjetaAgotado, lista).toHaveCount(0);
      await expect(tarjetas, lista).toHaveCount(1);
    }
    // La ficha agotada sigue abriendo por su dirección (spec A.4).
    const respuesta = await page.goto(`/producto/${slugAgotado}`);
    expect(respuesta?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: nombreAgotado })).toBeVisible();
    if (TIENDA_ENCENDIDA) {
      await expect(page.getByRole("form", { name: "Avísame cuando vuelva" })).toBeVisible();
    } else {
      await expect(page.getByRole("button", { name: "Agotado" })).toBeDisabled();
    }
    await expect(page.getByRole("button", { name: "Agregar al carrito" })).toHaveCount(0);
    // Sitemap (así está hoy): sin la ficha agotada. Se espera a que el ISR traiga la pieza con piezas.
    await expect.poll(() => enSitemap(request, [slugConPiezas, slugAgotado]), { timeout: 60_000 }).toEqual([true, false]);

    // ——— Encendido otra vez ———
    await guardarInterruptor(page, true);
    for (const lista of listas) {
      await page.goto(lista);
      await expect(tarjetas, lista).toHaveCount(2);
      // Lo agotado va marcado y al final (Anexo A.4).
      await expect(tarjetas.last(), lista).toHaveAccessibleName(new RegExp(`^Ver producto: ${nombreAgotado} \\(`));
    }
    await expect.poll(() => enSitemap(request, [slugConPiezas, slugAgotado]), { timeout: 60_000 }).toEqual([true, true]);
  });
});
