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
 * C-005 (auditoría): un pedido de Mercado Pago que quedó SIN pagar debe ofrecer
 * "Pagar ahora" en la confirmación, en vez de solo prometer un correo con el
 * enlace (que hoy no llega si Resend no está configurado). Y una vez pagado, el
 * botón desaparece y se muestra la confirmación.
 *
 * Crea SUS pedidos con service_role y los limpia por MARCA. En local Mercado
 * Pago NO está configurado, así que también verificamos que pulsar "Pagar
 * ahora" muestre un mensaje honesto de recuperación, nunca un error 500.
 */
test.describe("E2E · pago Mercado Pago recuperable (C-005)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");

  test.beforeAll(async () => {
    await asegurarConfig();
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  /** Crea un pedido de Mercado Pago sin pagar y devuelve su número. */
  async function crearPedidoMP(email: string): Promise<string> {
    const v = await crearVariante({ precio: 850, stock: 10 });
    // 0036: Mercado Pago solo con su bandera; el helper la enciende en su transacción.
    const r = await crearPedidoMercadoPago(
      payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }], { email }),
    );
    return r.numero;
  }

  test("un pedido MP sin pagar ofrece 'Pagar ahora' en la confirmación", async ({
    page,
  }) => {
    const email = `${MARCA}-mp1@saskesita.test`;
    const numero = await crearPedidoMP(email);

    await page.goto(
      `/confirmacion/${numero}?email=${encodeURIComponent(email)}`,
    );
    const principal = page.getByRole("main");

    await expect(
      principal.getByRole("heading", { name: "Completa tu pago" }),
    ).toBeVisible();
    const boton = principal.getByRole("button", { name: /Pagar ahora/ });
    await expect(boton).toBeVisible();

    // Mercado Pago no está configurado en local: al pulsar, un mensaje honesto
    // de recuperación (no un 500, no un silencio).
    await boton.click();
    await expect(principal.getByRole("alert")).toContainText(
      /WhatsApp|no está disponible/,
    );
  });

  test("un pedido MP ya pagado muestra la confirmación y oculta 'Pagar ahora'", async ({
    page,
  }) => {
    const email = `${MARCA}-mp2@saskesita.test`;
    const numero = await crearPedidoMP(email);

    // Confirmamos el pago como lo haría el webhook de Mercado Pago.
    const { error } = await admin().rpc("confirmar_pago_externo", {
      p_numero: numero,
      p_referencia: "TEST-MP-C005",
    });
    expect(error).toBeNull();

    await page.goto(
      `/confirmacion/${numero}?email=${encodeURIComponent(email)}`,
    );
    const principal = page.getByRole("main");

    await expect(principal.getByText(/Tu pago está confirmado/)).toBeVisible();
    await expect(
      principal.getByRole("button", { name: /Pagar ahora/ }),
    ).toHaveCount(0);
  });
});
