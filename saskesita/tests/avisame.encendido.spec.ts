/**
 * Fase 4 · «Avísame» con la tienda ENCENDIDA (S21; Sección 3 §7): sin piezas, el
 * CTA es el formulario con su aviso de privacidad; la clienta queda apuntada y,
 * al volver las piezas, se encola su correo (la bandeja queda en pausa con
 * `encenderTienda()`: no sale nada). Corre solo con PRUEBA_ENCENDIDO=1
 * (proyecto `encendido`, `--workers 1`; ver playwright.config.ts de 3h).
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { consultaPg } from "./helpers/pedido-confiable";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";

test.describe.configure({ mode: "serial" });

async function slugDe(productoId: string): Promise<string> {
  const { data } = await admin().from("productos").select("slug").eq("id", productoId).single();
  return data!.slug as string;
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
    await limpiarTodo();
  });

  test("sin piezas: apunta a la clienta y al volver encola su correo", async ({ page }) => {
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

    await consultaPg("update public.inventario set stock_actual = 2 where variante_id = $1", [v.varianteId]);
    const avisos = await consultaPg(
      "select 1 from public.avisos where tipo = 'avisame_disponible' and datos->>'avisame_id' = $1 and descartado_en is null",
      [fila.id],
    );
    expect(avisos).toHaveLength(1);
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
