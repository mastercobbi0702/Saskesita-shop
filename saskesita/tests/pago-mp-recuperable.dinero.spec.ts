import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { crearPedidoMercadoPago } from "./helpers/pedido-y-pago";
import {
  asegurarConfig,
  crearVariante,
  payloadPedido,
  limpiarTodo,
} from "./helpers/siembra";

/**
 * C-005 (auditoría): un pedido de Mercado Pago sin pagar debe decir en «Mi
 * pedido» que falta completar el pago y, una vez pagado, mostrarlo verificado.
 * Desde 3g la confirmación es «Mi pedido» y se abre con el enlace privado
 * (/p/<token>); el botón «Pagar ahora» (BotonPagarMP) lo vuelve a poner 3h ahí.
 *
 * Crea SUS pedidos (Mercado Pago solo con su bandera, que el helper enciende en
 * su transacción) y los limpia por MARCA.
 */
test.describe("E2E · pago Mercado Pago recuperable (C-005)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");

  test.beforeAll(async () => {
    await asegurarConfig();
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  /** Crea un pedido de Mercado Pago sin pagar y devuelve su número y su enlace. */
  async function crearPedidoMP(email: string): Promise<{ numero: string; token: string }> {
    const v = await crearVariante({ precio: 850, stock: 10 });
    const r = await crearPedidoMercadoPago(
      payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }], { email }),
    );
    return { numero: r.numero, token: String(r.token) };
  }

  test("un pedido MP sin pagar muestra «Completa tu pago» en «Mi pedido»", async ({ page }) => {
    const { numero, token } = await crearPedidoMP(`${MARCA}-mp1@saskesita.test`);
    await page.goto(`/p/${token}`);
    await expect(page).toHaveURL(new RegExp(`/pedido/${numero}$`));
    const principal = page.getByRole("main");
    await expect(principal.getByRole("heading", { name: "Completa tu pago" })).toBeVisible();
    await expect(principal.getByText(/con Mercado Pago/)).toBeVisible();
  });

  test("un pedido MP ya pagado ya no pide el pago", async ({ page }) => {
    const { numero, token } = await crearPedidoMP(`${MARCA}-mp2@saskesita.test`);
    // Confirmamos el pago como lo haría el webhook de Mercado Pago.
    const { error } = await admin().rpc("confirmar_pago_externo", {
      p_numero: numero,
      p_referencia: "TEST-MP-C005",
    });
    expect(error).toBeNull();

    await page.goto(`/p/${token}`);
    const principal = page.getByRole("main");
    await expect(principal.locator('[aria-current="step"]')).toContainText("Pago verificado");
    await expect(principal.getByRole("heading", { name: "Completa tu pago" })).toHaveCount(0);
  });
});
