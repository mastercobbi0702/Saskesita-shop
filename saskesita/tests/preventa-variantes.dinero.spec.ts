/**
 * B7 T8 · Preventas 8: una preventa con dos variantes (Rosa a $1,000 y Azul a $1,200).
 *  1. El selector de variante de la ficha: sin color elegido no deja apartar; al elegir Azul cambian
 *     el precio y el anticipo, y lo que llega al carrito y al pedido es la Azul a su precio.
 *  2. El cupo es del producto y lo comparten las variantes (spec preventas §1): con 2 Rosa apartadas
 *     y cupo 3, la ficha dice «Queda 1 lugar» (con la tienda encendida, que es cuando sale ese bloque)
 *     y apartar 2 Azul se ajusta a 1 en el checkout; después ya no cabe ninguna de las dos.
 *  3. La llegada es por variante y el reparto va en orden de compra (spec §3): llega 1 Azul y la
 *     recibe la primera que compró Azul, no la primera de la fila (que compró Rosa); luego llegan 2
 *     Rosa y las reciben las dos de Rosa en su orden.
 * Proyecto `dinero`: la clienta va en un contexto sin sesión y el panel con la sesión de la
 * administradora. Pasa con la tienda apagada y con toda la suite encendida (TIENDA_ENCENDIDA=1).
 */
import "./helpers/setup-ws";
import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { nuevoContexto } from "./helpers/acceso";
import { marcarCasillasLegales, tiendaEncendida } from "./helpers/checkout";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { consultaPg } from "./helpers/pedido-confiable";
import { asegurarConfig, inventarioDe, limpiarTodo } from "./helpers/siembra";
import {
  agregarVariante,
  crearPreventaProducto,
  enFila,
  intentarApartar,
  renglonDe,
} from "./helpers/fila";

test.use({ storageState: ESTADO_SESION });

/** Pesos como los pinta la tienda web (`pesos` de src/lib/formato), armado aquí. */
const mxn = (n: number) =>
  `$${new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`;

/** Espera a que React hidrate el botón (sin eso, un clic temprano se pierde; ver carrito.publico.spec.ts). */
async function hidratado(boton: Locator): Promise<void> {
  await expect
    .poll(() => boton.evaluate((el) => Object.keys(el).some((k) => k.startsWith("__reactProps$"))), { timeout: 20_000 })
    .toBe(true);
}

async function llenarCheckout(clienta: Page, email: string): Promise<void> {
  await clienta.goto("/checkout");
  await clienta.getByPlaceholder("Tu nombre completo").fill("QA Variantes");
  await clienta.getByPlaceholder("correo@ejemplo.com").fill(email);
  await clienta.getByPlaceholder("Calle, número, colonia").fill("Calle de Prueba 1");
  await clienta.getByPlaceholder("Acapulco").fill("Acapulco");
  await clienta.getByPlaceholder("Guerrero").fill("Guerrero");
  await clienta.getByPlaceholder("39300").fill("39300");
  await clienta.getByRole("radio", { name: /Estafeta/ }).check({ force: true });
  await clienta.getByRole("radio", { name: /Transferencia manual/ }).check({ force: true });
}

const productoDe = async (productoId: string) =>
  (
    await consultaPg<{ slug: string; nombre: string }>("select slug, nombre from public.productos where id = $1", [
      productoId,
    ])
  )[0];

test.describe("E2E · preventa con dos variantes (B7 T8)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  let jefa: UsuarioPrueba;
  test.beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("el selector de variante y el cupo compartido entre variantes", async ({ page, browser }) => {
    test.setTimeout(150_000);
    const rosa = await crearPreventaProducto({ precio: 1000, cupo: 3 });
    const azul = await agregarVariante(rosa.productoId, { color: "Azul", precio: 1200 });
    const { slug, nombre } = await productoDe(rosa.productoId);
    // Dos lugares los ocupa la Rosa: queda 1 lugar para el producto, sea Rosa o Azul.
    await enFila(jefa, rosa.varianteId, 2);

    const contexto = await nuevoContexto(browser);
    const clienta = await contexto.newPage();
    await clienta.goto(`/producto/${slug}`);
    // El bloque de la preventa con cierre, cupo y límite (docs/legal §3.1) solo sale con la tienda encendida.
    if (await tiendaEncendida()) await expect(clienta.getByText("Queda 1 lugar", { exact: true })).toBeVisible();

    // Sin color elegido, no se puede apartar.
    const elegir = clienta.getByRole("button", { name: "Elige una opción" });
    await expect(elegir).toBeDisabled();
    await hidratado(elegir);
    await clienta.getByRole("radio", { name: "Azul" }).check({ force: true });
    await expect(clienta.getByText(mxn(1200), { exact: true })).toBeVisible();
    const apartarAzul = clienta.getByRole("button", { name: `Apartar con ${mxn(600)}` });
    await expect(apartarAzul).toBeEnabled();
    // La Rosa tiene otro precio: el selector lo cambia.
    await clienta.getByRole("radio", { name: "Rosa" }).check({ force: true });
    await expect(clienta.getByRole("button", { name: `Apartar con ${mxn(500)}` })).toBeVisible();
    await clienta.getByRole("radio", { name: "Azul" }).check({ force: true });
    await clienta.getByRole("button", { name: "Agregar una unidad" }).click();
    await clienta.getByRole("button", { name: `Apartar con ${mxn(1200)}` }).click();
    await expect(clienta.getByText("¡Agregado al carrito!")).toBeVisible();

    // En el checkout, 2 Azul no caben: queda 1 lugar del producto (la Rosa ocupa los otros 2).
    const email = `${MARCA}-variantes@saskesita.test`;
    await llenarCheckout(clienta, email);
    await expect(clienta.getByText("U · Azul · Preventa · x2")).toBeVisible();
    await marcarCasillasLegales(clienta);
    await clienta.getByRole("button", { name: /Confirmar pedido/ }).click();
    const alerta = clienta.getByRole("alert").filter({ hasText: "Solo queda 1 lugar" });
    await expect(alerta).toContainText(`Solo queda 1 lugar en esta preventa (${nombre}).`);
    await alerta.getByRole("button", { name: "Ajustar mi carrito a 1" }).click();
    await expect(clienta.getByText("U · Azul · Preventa", { exact: true })).toBeVisible();
    await marcarCasillasLegales(clienta);
    await clienta.getByRole("button", { name: /Confirmar pedido/ }).click();
    await clienta.waitForURL(/\/pedido\/SK-\d+/, { timeout: 30_000 });

    // Lo que se apartó es la Azul, a su precio y con su anticipo.
    const renglones = await consultaPg<{
      variante_id: string; variante_desc: string; cantidad: number; precio: number; anticipo: number; saldo: number;
    }>(
      `select i.variante_id, i.variante_desc, i.cantidad, i.precio_unitario::float8 as precio,
              i.anticipo_monto::float8 as anticipo, i.saldo_monto::float8 as saldo
         from public.pedido_items i join public.pedidos p on p.id = i.pedido_id where p.email = $1`,
      [email],
    );
    expect(renglones).toEqual([
      { variante_id: azul, variante_desc: "U · Azul", cantidad: 1, precio: 1200, anticipo: 600, saldo: 600 },
    ]);

    // El cupo se llenó para las dos variantes.
    for (const v of [rosa.varianteId, azul]) {
      const r = await intentarApartar(v, 1);
      expect(r.error?.message).toBe("PREVENTA_SIN_CUPO");
      expect(JSON.parse(r.error?.details ?? "{}")).toMatchObject({ lugares: 0 });
    }
    await page.goto(`/panel/preventas/${rosa.productoId}`);
    await expect(page.getByText("3 de 3 lugares")).toBeVisible();
    await contexto.close();
  });

  test("la llegada es por variante y reparte en orden de compra dentro de esa variante", async ({ page }) => {
    test.setTimeout(120_000);
    const rosa = await crearPreventaProducto({ precio: 1000 });
    const azul = await agregarVariante(rosa.productoId, { color: "Azul" });
    // Orden de compra: Rosa, Azul, Rosa, Azul.
    const r1 = await enFila(jefa, rosa.varianteId, 1);
    const a1 = await enFila(jefa, azul, 1);
    const r2 = await enFila(jefa, rosa.varianteId, 1);
    const a2 = await enFila(jefa, azul, 1);

    await page.goto(`/panel/preventas/${rosa.productoId}`);
    const fila = page.getByRole("table", { name: "Fila de pedidos" });
    for (const [i, p, color] of [[1, r1, "Rosa"], [2, a1, "Azul"], [3, r2, "Rosa"], [4, a2, "Azul"]] as const) {
      await expect(fila.getByRole("row").nth(i)).toContainText(p.numero);
      await expect(fila.getByRole("row").nth(i)).toContainText(`U · ${color}`);
    }

    /** «Registrar llegada» de una variante: vista previa y confirmación. Devuelve la vista previa. */
    async function llegan(variante: string, piezas: number, quienes: string[], nadie: string[]) {
      await page.getByLabel("Variante").selectOption({ label: variante });
      await page.getByLabel("Piezas que llegaron").fill(String(piezas));
      await page.getByRole("button", { name: "Ver reparto" }).click();
      const previa = page.getByRole("region", { name: "Vista previa del reparto" });
      const lista = previa.getByRole("listitem");
      await expect(lista).toHaveCount(quienes.length);
      for (const [i, numero] of quienes.entries()) await expect(lista.nth(i)).toContainText(numero);
      for (const numero of nadie) await expect(previa).not.toContainText(numero);
      await previa.getByRole("button", { name: "Confirmar llegada" }).click();
      // Al salir bien, el panel recarga la página solo (useAccionPanel): se espera esa recarga. Recargar
      // además desde la prueba chocaba con ella («Not attached to an active page» en CI, 25 y 26-12-2026).
      await Promise.all([
        page.waitForEvent("load"),
        page.locator("dialog[data-confirmacion][open] [data-confirmar]").click(),
      ]);
    }

    // Llega 1 Azul: la recibe a1 (la primera que compró Azul), no r1 (la primera de la fila).
    await llegan("U · Azul", 1, [a1.numero], [r1.numero, r2.numero, a2.numero]);
    await expect.poll(async () => (await renglonDe(a1.id, azul)).llegada, { timeout: 15_000 }).toBe(true);
    expect(await renglonDe(r1.id, rosa.varianteId)).toMatchObject({ llegada: false, piezas_apartadas: 0 });
    expect(await renglonDe(a2.id, azul)).toMatchObject({ llegada: false, piezas_apartadas: 0 });
    expect(await inventarioDe(azul)).toEqual({ stock_actual: 1, stock_reservado: 1 });
    expect(await inventarioDe(rosa.varianteId)).toEqual({ stock_actual: 0, stock_reservado: 0 });

    // Llegan 2 Rosa: r1 y luego r2, en su orden; la Azul que falta sigue esperando.
    await llegan("U · Rosa", 2, [r1.numero, r2.numero], [a1.numero, a2.numero]);
    await expect.poll(async () => (await renglonDe(r2.id, rosa.varianteId)).llegada, { timeout: 15_000 }).toBe(true);
    expect(await renglonDe(r1.id, rosa.varianteId)).toMatchObject({ llegada: true, piezas_apartadas: 1 });
    expect(await renglonDe(a2.id, azul)).toMatchObject({ llegada: false, piezas_apartadas: 0 });
    expect(await inventarioDe(rosa.varianteId)).toEqual({ stock_actual: 2, stock_reservado: 2 });
  });
});
