import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { crearPedidoMercadoPago } from "./helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, payloadPedido, limpiarTodo } from "./helpers/siembra";

/**
 * C-005 y 3h: un pedido de Mercado Pago sin pagar ofrece «Pagar ahora» en
 * «Mi pedido», al que se entra por el enlace privado (/p/<token>), no por el
 * correo. En local Mercado Pago no está configurado: el botón responde con un
 * mensaje honesto, nunca un 500. Ya pagado, el bloque desaparece.
 */
test.describe("E2E · pago Mercado Pago recuperable en «Mi pedido» (C-005, 3h)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");

  test.beforeAll(async () => {
    await asegurarConfig();
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  /** Pedido de Mercado Pago sin pagar (la bandera se enciende solo en su transacción, 3b). */
  async function crearPedidoMP(email: string): Promise<{ numero: string; token: string }> {
    const v = await crearVariante({ precio: 850, stock: 10 });
    const r = await crearPedidoMercadoPago(
      payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }], { email }),
    );
    return { numero: r.numero, token: String(r.token) };
  }

  test("un pedido MP sin pagar ofrece «Pagar ahora» en Mi pedido", async ({ page }) => {
    const { numero, token } = await crearPedidoMP(`${MARCA}-mp1@saskesita.test`);

    await page.goto(`/p/${token}`);
    await page.waitForURL(new RegExp(`/pedido/${numero}$`));
    const principal = page.getByRole("main");

    // Un solo «Completa tu pago» (el de 3g), ahora con el botón de 3h.
    await expect(principal.getByRole("heading", { name: "Completa tu pago" })).toHaveCount(1);
    const boton = principal.getByRole("button", { name: /Pagar ahora/ });
    await boton.click();
    await expect(
      principal.getByRole("alert").filter({ hasText: /WhatsApp|no está disponible/ }),
    ).toBeVisible();
  });

  test("un pedido MP ya pagado no muestra «Pagar ahora»", async ({ page }) => {
    const { numero, token } = await crearPedidoMP(`${MARCA}-mp2@saskesita.test`);
    const { error } = await admin().rpc("confirmar_pago_externo", {
      p_numero: numero,
      p_referencia: "TEST-MP-C005",
    });
    expect(error).toBeNull();

    await page.goto(`/p/${token}`);
    await page.waitForURL(new RegExp(`/pedido/${numero}$`));
    const principal = page.getByRole("main");
    await expect(principal.locator('[aria-current="step"]')).toContainText("Pago verificado");
    await expect(principal.getByRole("heading", { name: "Completa tu pago" })).toHaveCount(0);
    await expect(principal.getByRole("button", { name: /Pagar ahora/ })).toHaveCount(0);
  });
});
