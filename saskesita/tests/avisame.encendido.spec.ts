/**
 * Fase 4 · «Avísame» con la tienda ENCENDIDA (S21; Sección 3 §7): sin piezas, el
 * CTA es el formulario con su aviso de privacidad; la clienta queda apuntada y,
 * al volver las piezas, se encola su correo (la bandeja queda en pausa con
 * `encenderTienda()`: no sale nada). Corre solo con PRUEBA_ENCENDIDO=1
 * (proyecto `encendido`, `--workers 1`; ver playwright.config.ts de 3h).
 *
 * B5 T6 (inv:catalogo/CAT-07/7, bug:avisame-reactivar): la dueña repone por la
 * pantalla de Inventario, no por SQL, y reactivar el producto desde el editor
 * también avisa. El panel va en un contexto aparte con la sesión de la
 * administradora compartida (sin enrolar factores, R14). Sin esa sesión, los
 * casos del panel fallan al llegar al panel pidiendo correr antes
 * --project=setup; lo de la clienta corre igual (B5-bis T17).
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=<desechable> RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project=encendido --workers 1 \
 *     tests/avisame.encendido.spec.ts
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import type { Browser, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { ipDePrueba } from "./helpers/acceso";
import { admin } from "./helpers/clientes";
import { borrarFotosDeMarca, subirFotoDePrueba } from "./helpers/editor-producto";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { consultaPg } from "./helpers/pedido-confiable";
import { asegurarConfig, crearVariante, inventarioDe, limpiarTodo } from "./helpers/siembra";

test.describe.configure({ mode: "serial" });

async function slugDe(productoId: string): Promise<string> {
  const { data } = await admin().from("productos").select("slug").eq("id", productoId).single();
  return data!.slug as string;
}

/** Alta de servidor de una suscripción de reposición (como la del formulario de la ficha). */
async function suscribirReposicion(varianteId: string, correo: string): Promise<{ id: string }> {
  const alta = await admin().rpc("suscribir_avisame", {
    p_tipo: "reposicion",
    p_objetivo: varianteId,
    p_email: correo,
  });
  expect(alta.error, alta.error?.message).toBeNull();
  expect(alta.data).toBe("ok");
  const [fila] = await consultaPg<{ id: string }>("select id from public.avisame where email = $1", [correo]);
  return fila;
}

/** Avisos «Avísame» vivos (sin descartar) de esa suscripción. */
const avisosVivos = (avisameId: string) =>
  consultaPg(
    "select 1 from public.avisos where tipo = 'avisame_disponible' and datos->>'avisame_id' = $1 and descartado_en is null",
    [avisameId],
  );

/**
 * Abre el panel con la sesión de la administradora, en un contexto aparte y con su propia IP.
 * Sin esa sesión no se salta en silencio: falla diciendo qué correr (lo de la clienta, que va
 * antes en cada caso, ya corrió).
 */
async function conPanel<T>(browser: Browser, fn: (panel: Page) => Promise<T>): Promise<T> {
  expect(HAY_SESION_ADMIN, "Sin la sesión de la administradora (tests/.auth/admin.json): corre antes --project=setup").toBe(
    true,
  );
  const contexto = await browser.newContext({
    storageState: ESTADO_SESION,
    extraHTTPHeaders: { "x-real-ip": ipDePrueba() },
  });
  try {
    return await fn(await contexto.newPage());
  } finally {
    await contexto.close();
  }
}

/**
 * Repone `piezas` como lo hace la dueña en /panel/inventario: busca la variante
 * por SKU, «Sumar uno», motivo «Reabasto», «Guardar» y «Sí, ajustar» (los mismos
 * controles de admin-inventario.admin.spec.ts).
 */
async function reponerPorInventario(browser: Browser, varianteId: string, piezas: number): Promise<void> {
  const [{ sku }] = await consultaPg<{ sku: string }>("select sku from public.variantes where id = $1", [varianteId]);
  await conPanel(browser, async (panel) => {
    await panel.goto(`/panel/inventario?q=${encodeURIComponent(sku)}`);
    await panel.waitForLoadState("networkidle");
    const renglon = panel
      .getByRole("main")
      .getByRole("listitem")
      .filter({ has: panel.getByText("Stock", { exact: true }) });
    await expect(renglon).toHaveCount(1);
    await expect(renglon).toContainText(sku);
    for (let i = 0; i < piezas; i++) await renglon.getByRole("button", { name: "Sumar uno" }).click();
    await renglon.getByLabel("Motivo").selectOption("reabasto");
    await renglon.getByRole("button", { name: "Guardar" }).click();
    await panel.getByRole("dialog").getByRole("button", { name: "Sí, ajustar" }).click();
    await expect(renglon.getByText("✓ Guardado")).toBeVisible();
  });
}

test.describe("E2E · «Avísame» con la tienda encendida", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );
  test.beforeAll(async () => {
    await asegurarConfig();
    await encenderTienda();
    // Cada alta cuenta contra el límite por IP (10/h): sin esto, repetir el archivo lo agota.
    await consultaPg("delete from public.rate_limits where split_part(clave, ':', 1) = 'avisame'");
  });
  test.afterAll(async () => {
    await apagarTienda();
    await borrarFotosDeMarca(MARCA);
    await limpiarTodo();
  });

  test("sin piezas: apunta a la clienta y al volver encola su correo", async ({ page, browser }) => {
    test.setTimeout(120_000);
    const v = await crearVariante({ precio: 350, stock: 0 });
    const correo = `${MARCA}-e2e-avisame@saskesita.test`;
    await page.goto(`/producto/${await slugDe(v.productoId)}`);
    await expect(page.getByRole("button", { name: "Agregar al carrito" })).toHaveCount(0);
    const form = page.getByRole("form", { name: "Avísame cuando vuelva" });
    await expect(form).toBeVisible();
    // La misma «Triste», junto al formulario (una sola mascota en la pantalla).
    await expect(page.locator('img[src="/adornos/mascota/saskesita-02.v1.avif"]')).toBeVisible();
    await expect(page.locator('img[src^="/adornos/mascota/"]')).toHaveCount(1);
    const axe = await new AxeBuilder({ page })
      .include('form[aria-label="Avísame cuando vuelva"]')
      .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
      .analyze();
    expect(axe.violations.filter((x) => x.impact === "serious" || x.impact === "critical")).toEqual([]);

    await form.getByLabel("Avísame cuando vuelva").fill(correo);
    await form.getByRole("button", { name: "Avísame" }).click();
    await expect(page.getByText(/¡Listo! Te escribimos una sola vez cuando vuelva/)).toBeVisible();
    const [fila] = await consultaPg<{ id: string }>("select id from public.avisame where email = $1", [correo]);
    expect(fila).toBeTruthy();

    // B5 T6 (CAT-07/7): la dueña repone 2 por la pantalla de Inventario.
    await reponerPorInventario(browser, v.varianteId, 2);
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 2, stock_reservado: 0 });
    expect(await avisosVivos(fila.id)).toHaveLength(1);
  });

  test("reactivar desde el editor avisa (B5 T6, bug:avisame-reactivar)", async ({ browser }) => {
    test.setTimeout(180_000);
    const v = await crearVariante({ precio: 350, stock: 0 });
    const fila = await suscribirReposicion(v.varianteId, `${MARCA}-e2e-avisame-reactivar@saskesita.test`);

    // Inactivo, la dueña repone 2: no se puede comprar, así que nadie recibe nada todavía.
    await consultaPg("update public.productos set estado = 'inactivo' where id = $1", [v.productoId]);
    await reponerPorInventario(browser, v.varianteId, 2);
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 2, stock_reservado: 0 });
    expect(await avisosVivos(fila.id)).toHaveLength(0);

    // Lo reactiva desde el editor (sin foto no se publica: spec panel-hoy §6) y ahora sí avisa.
    await conPanel(browser, async (panel) => {
      await panel.goto(`/panel/productos/${v.productoId}/editar`);
      await panel.waitForLoadState("networkidle");
      await subirFotoDePrueba(panel);
      await panel.getByLabel("Estado", { exact: true }).selectOption("activo");
      await panel.getByRole("button", { name: "Guardar cambios" }).click();
      await panel.waitForURL("**/panel/productos", { timeout: 20_000 });
    });
    const { data } = await admin().from("productos").select("estado").eq("id", v.productoId).single();
    expect(data!.estado).toBe("activo");
    expect(await avisosVivos(fila.id)).toHaveLength(1);
  });

  test("un solo «Guardar cambios» con stock 2 y el producto activo avisa una vez (B5-bis T17)", async ({ browser }) => {
    test.setTimeout(180_000);
    const v = await crearVariante({ precio: 350, stock: 0 });
    const fila = await suscribirReposicion(v.varianteId, `${MARCA}-e2e-avisame-un-guardar@saskesita.test`);
    await consultaPg("update public.productos set estado = 'inactivo' where id = $1", [v.productoId]);
    expect(await avisosVivos(fila.id)).toHaveLength(0);

    // Piezas y estado en el mismo guardado: el orden en que el servidor escribe el inventario y
    // el producto no debe dejarla sin aviso, ni darle dos.
    await conPanel(browser, async (panel) => {
      await panel.goto(`/panel/productos/${v.productoId}/editar`);
      await panel.waitForLoadState("networkidle");
      await subirFotoDePrueba(panel);
      await panel.getByLabel("Stock", { exact: true }).fill("2");
      await panel.getByLabel("Estado", { exact: true }).selectOption("activo");
      await panel.getByRole("button", { name: "Guardar cambios" }).click();
      await panel.waitForURL("**/panel/productos", { timeout: 20_000 });
    });
    const { data } = await admin().from("productos").select("estado").eq("id", v.productoId).single();
    expect(data!.estado).toBe("activo");
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 2, stock_reservado: 0 });
    expect(await avisosVivos(fila.id)).toHaveLength(1);
  });

  test("la tarjeta agotada de favoritos ofrece «Avísame cuando vuelva»", async ({ page }) => {
    // Un producto real: /favoritos se pone al día con la BD y quita los ids que no existen (B2 T12).
    const v = await crearVariante({ precio: 300, stock: 0, nombre: `${MARCA} Pieza QA agotada` });
    await page.addInitScript((f) => window.localStorage.setItem("saskesita_favoritos_v1", JSON.stringify(f)), [
      { id: v.productoId, categoria: "Figura", nombre: "Pieza QA agotada", precio: "300.00", agotado: true, href: "/catalogo" },
    ]);
    await page.goto("/favoritos");
    const tarjeta = page.getByRole("link", { name: /Ver producto: .*Pieza QA agotada/ });
    await expect(tarjeta.locator(".border-dorado")).toHaveText("Avísame cuando vuelva");
  });

  test("dos variantes agotadas: al cambiar de talla el formulario vuelve vacío, sin el «¡Listo!» de la otra", async ({
    page,
  }) => {
    const u = await crearVariante({ precio: 350, stock: 0 });
    const { data: l, error } = await admin()
      .from("variantes")
      .insert({ producto_id: u.productoId, talla: "L", color: "Rosa", sku: `${MARCA}-avisame-l-sku`, activo: true })
      .select("id")
      .single();
    if (error || !l) throw new Error(`variante L: ${error?.message}`);
    await admin().from("inventario").insert({ variante_id: l.id, stock_actual: 0, stock_reservado: 0 });

    await page.goto(`/producto/${await slugDe(u.productoId)}`);
    await page.getByRole("radio", { name: "U" }).check({ force: true });
    const form = page.getByRole("form", { name: "Avísame cuando vuelva" });
    await form.getByLabel("Avísame cuando vuelva").fill(`${MARCA}-e2e-avisame-talla@saskesita.test`);
    await form.getByRole("button", { name: "Avísame" }).click();
    await expect(page.getByText(/¡Listo! Te escribimos una sola vez/)).toBeVisible();

    await page.locator("label").filter({ hasText: /^L$/ }).click();
    await expect(page.getByText(/¡Listo! Te escribimos una sola vez/)).toHaveCount(0);
    await expect(form).toBeVisible();
    await expect(form.getByLabel("Avísame cuando vuelva")).toHaveValue("");
  });
});
