/**
 * D2 (decisión del usuario, 2026-12-23) · En el alta de producto del panel, dos variantes con la misma
 * talla y el mismo color no se guardan: se compara sin mayúsculas, sin acentos y sin espacios de sobra.
 *  1. La administradora captura dos filas «Chica / Rosa» y « chica / ROSA »: al crear sale
 *     «Ya hay una variante con esa talla y ese color.», la segunda fila queda marcada, el formulario
 *     conserva lo capturado y en la base no hay nada.
 *  2. Cambia la talla de la segunda fila a «Grande» y entonces sí se crea, con sus dos variantes.
 * Proyecto `dinero` (crea un producto y lo borra al final): `page` lleva la sesión de la administradora.
 * Pasa con la tienda apagada y con toda la suite encendida (TIENDA_ENCENDIDA=1).
 */
import type { Locator } from "@playwright/test";
import { test, expect } from "./fixtures";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { consultaPg } from "./helpers/pedido-confiable";
import { limpiarTodo } from "./helpers/siembra";
import { ir } from "./helpers/simulacion";

test.use({ storageState: ESTADO_SESION });

const REPETIDA = "Ya hay una variante con esa talla y ese color.";

/** Espera a que React hidrate el botón (sin eso, un clic temprano se pierde; ver carrito.publico.spec.ts). */
async function hidratado(boton: Locator): Promise<void> {
  await expect
    .poll(() => boton.evaluate((el) => Object.keys(el).some((k) => k.startsWith("__reactProps$"))), { timeout: 20_000 })
    .toBe(true);
}

test.describe("D2 · alta de producto con variantes repetidas (misma talla y mismo color)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("dos filas con la misma talla y el mismo color no se crean; con otra talla sí", async ({ page }) => {
    test.setTimeout(120_000);
    const nombre = `${MARCA} Playera repetida`;
    const slug = `${MARCA}-d2-repetidas`;
    const enBase = () =>
      consultaPg<{ talla: string; color: string }>(
        `select v.talla, v.color
           from public.productos p
           left join public.variantes v on v.producto_id = p.id
          where p.slug = $1
          order by v.creado_en, v.talla`,
        [slug],
      );

    await ir(page, "/panel/productos/nuevo");
    const crear = page.getByRole("button", { name: "Crear producto" });
    await hidratado(crear);
    await page.getByLabel("Nombre del producto").fill(nombre);
    await page.getByLabel("Slug (URL)").fill(slug);
    await page.getByLabel("Precio base").fill("250");

    const filas = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "Variantes" }) })
      .locator("tbody tr");
    await page.getByRole("button", { name: "+ Agregar variante" }).click();
    await expect(filas).toHaveCount(2);
    // Talla y color: el primer y el segundo campo con «—» de la fila.
    const talla = (i: number) => filas.nth(i).getByPlaceholder("—").first();
    const color = (i: number) => filas.nth(i).getByPlaceholder("—").nth(1);
    for (const [i, t, c] of [
      [0, "Chica", "Rosa"],
      [1, " chica ", "ROSA"],
    ] as const) {
      await talla(i).fill(t);
      await color(i).fill(c);
      await filas.nth(i).getByPlaceholder("SKU").fill(`${MARCA}-d2-${i + 1}`);
      await filas.nth(i).getByLabel("Stock").fill(String(i + 1));
    }

    // ——— 1. Repetida: el aviso, la fila marcada, lo capturado intacto y nada en la base ———
    await crear.click();
    await expect(page.getByText(REPETIDA, { exact: true })).toBeVisible();
    await expect(talla(1)).toHaveAttribute("aria-invalid", "true");
    await expect(color(1)).toHaveAttribute("aria-invalid", "true");
    await expect(talla(0)).not.toHaveAttribute("aria-invalid", "true");
    await expect(color(0)).not.toHaveAttribute("aria-invalid", "true");
    expect(new URL(page.url()).pathname).toBe("/panel/productos/nuevo");
    await expect(page.getByLabel("Nombre del producto")).toHaveValue(nombre);
    await expect(filas).toHaveCount(2);
    await expect(talla(1)).toHaveValue(" chica ");
    await expect(color(1)).toHaveValue("ROSA");
    await expect(filas.nth(1).getByLabel("Stock")).toHaveValue("2");
    expect(await enBase()).toEqual([]);

    // ——— 2. Con otra talla sí se crea, con sus dos variantes ———
    await talla(1).fill("Grande");
    // Al corregirla, la fila deja de estar marcada.
    await expect(talla(1)).not.toHaveAttribute("aria-invalid", "true");
    await crear.click();
    await page.waitForURL("**/panel/productos", { timeout: 20_000 });
    await expect(page.getByRole("row").filter({ hasText: nombre })).toBeVisible({ timeout: 10_000 });
    expect(await enBase()).toEqual([
      { talla: "Chica", color: "Rosa" },
      { talla: "Grande", color: "ROSA" },
    ]);
  });
});
