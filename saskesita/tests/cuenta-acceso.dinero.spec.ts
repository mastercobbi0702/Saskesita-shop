/**
 * E2E · acceso a «Mi cuenta» (B1) contra la Supabase LOCAL.
 *
 * T2 (H-B1-N1; F8/6, F6/1): con las políticas del personal (0045 §1) la RLS ya
 * no basta para «Mi cuenta». La administradora que abre /cuenta debe ver solo
 * lo suyo: ni los pedidos ni el saldo a favor de las clientas.
 *
 * F5/7 (caracterización, T&C 11.4): el pedido hecho como invitada NO aparece
 * en /cuenta al crear después la cuenta con el mismo correo; ese pedido se
 * maneja por su enlace.
 *
 * Cada prueba crea sus propias cuentas (MARCA), entra por la pantalla con su
 * propia IP (`nuevoContexto`) y `limpiarTodo` borra todo al final.
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { admin, crearAdmin, crearUsuario } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { entrarPorPantalla, nuevoContexto } from "./helpers/acceso";
import { crearPedidoPrueba } from "./helpers/pedido-confiable";
import { pedir } from "./helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";

test.describe("E2E · Acceso a Mi cuenta", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");

  test.beforeAll(async () => {
    await asegurarConfig();
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("La administradora en Mi cuenta solo ve lo suyo", async ({ browser }) => {
    // Otra clienta con un pedido y saldo a favor disponible.
    const amiga = await crearUsuario();
    const ajeno = await crearPedidoPrueba({ cliente: amiga });
    const saldo = await admin()
      .from("saldos_a_favor")
      .insert({ cliente_id: amiga.clienteId, monto: 120, origen: "otro" });
    expect(saldo.error).toBeNull();

    // Una administradora nueva, con nombre en su ficha de clienta.
    const jefa = await crearAdmin();
    const ficha = await admin()
      .from("clientes")
      .update({ nombre: "Jefa de Prueba" })
      .eq("id", jefa.clienteId!);
    expect(ficha.error).toBeNull();

    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();
    try {
      await entrarPorPantalla(page, jefa.email, jefa.password);

      await page.goto("/cuenta");
      await expect(page.getByText("Hola, Jefa de Prueba")).toBeVisible();
      await expect(page.getByRole("heading", { name: "Aún no tienes pedidos" })).toBeVisible();
      await expect(page.getByText(ajeno.numero)).toHaveCount(0);

      await page.goto("/cuenta/preventas");
      const tarjeta = page.getByText("Saldo a favor disponible").locator("..");
      await expect(tarjeta).toContainText("$0.00");
    } finally {
      await contexto.close();
    }
  });

  test("El pedido de invitada no aparece al crear la cuenta con su correo (F5/7, T&C 11.4)", async ({ browser }) => {
    const email = `${MARCA}-invitada-f57@saskesita.test`;
    const password = "Prueba1234!";
    const v = await crearVariante({ precio: 250, stock: 3 });
    const deInvitada = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], { email });

    const { error } = await admin().auth.admin.createUser({ email, password, email_confirm: true });
    expect(error).toBeNull();

    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();
    try {
      await entrarPorPantalla(page, email, password);
      await page.goto("/cuenta");
      await expect(page.getByRole("heading", { name: "Aún no tienes pedidos" })).toBeVisible();
      await expect(page.getByText(deInvitada.numero)).toHaveCount(0);
    } finally {
      await contexto.close();
    }
  });
});
