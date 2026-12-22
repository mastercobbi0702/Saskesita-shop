/**
 * E2E del PROGRAMA DE PUNTOS (crea pedidos reales) contra la Supabase LOCAL.
 *
 * Cada prueba crea SU PROPIO cliente marcado con la MARCA (email
 * `${MARCA}-…@saskesita.test`) y entra por la UI de /login, en lugar de usar la
 * sesión compartida de `tests/.auth/cliente.json`: así el otorgamiento y el
 * canje de puntos se verifican con SALDOS EXACTOS (cuenta recién nacida) y la
 * limpieza por MARCA borra todo (cliente, puntos, movimientos y saldos) sin
 * dejar residuos en la cuenta QA persistente ni depender del proyecto `setup`.
 *
 * Flujos cubiertos:
 *  1. La compra con sesión da el 1% del subtotal en puntos, pero SOLO cuando se
 *     confirma el pago (migración 0031): recién pedida, la cuenta sigue en 0.
 *  2. El canje de puntos genera saldo a favor y el checkout lo descuenta del
 *     pago de hoy (checkbox por UI; canje vía RPC `canjear_puntos`, la misma
 *     función que usa el botón de /cuenta/puntos).
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { marcarCasillasLegales } from "./helpers/checkout";
import {
  admin,
  anonimo,
  crearAdmin,
  type UsuarioPrueba,
} from "./helpers/clientes";
import { crearPedidoComoTienda } from "./helpers/crear-pedido";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import {
  asegurarConfig,
  crearVariante,
  limpiarTodo,
  payloadPedido,
} from "./helpers/siembra";
import { conComprobante, rpcComoPersonal } from "./helpers/pedido-confiable";
import type { Page } from "@playwright/test";

const CLAVE_CARRITO = "saskesita_carrito_v1";
const PASSWORD = "Prueba1234!";

/** Construye un artículo de carrito de contado (forma de `ArticuloCarrito`). */
function articulo(varianteId: string, precio: number) {
  return {
    varianteId,
    slug: `${MARCA}-e2e-puntos`,
    nombre: "Producto E2E Puntos",
    categoria: "Figura",
    emoji: "🎎",
    varianteDesc: null,
    precio,
    esPreventa: false,
    anticipoPct: null,
    cantidad: 1,
    stockMax: 50,
  };
}

/**
 * Crea un cliente confirmado con email marcado (`${MARCA}-sufijo@…`), para que
 * `limpiarTodo` lo borre junto con sus puntos/saldos. El trigger de la BD crea
 * su fila en `clientes` al instante.
 */
async function crearClienteMarca(
  sufijo: string,
): Promise<{ email: string; clienteId: string }> {
  const a = admin();
  const email = `${MARCA}-${sufijo}@saskesita.test`;
  const { data, error } = await a.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
  });
  if (error || !data.user)
    throw new Error(`crearClienteMarca: ${error?.message}`);
  const { data: cliente } = await a
    .from("clientes")
    .select("id")
    .eq("auth_user_id", data.user.id)
    .single();
  if (!cliente) throw new Error("crearClienteMarca: sin fila en clientes");
  return { email, clienteId: (cliente as { id: string }).id };
}

/** Pre-acepta el banner de cookies (mismo patrón que auth.setup.ts). */
async function preConsentirCookies(page: Page): Promise<void> {
  await page.addInitScript(() => {
    try {
      localStorage.setItem("saskesita_cookies_v1", "1");
    } catch {
      /* sin storage */
    }
  });
}

/** Inicia sesión por la UI de /login (mismo flujo que auth.setup.ts). */
async function iniciarSesion(page: Page, email: string): Promise<void> {
  await page.goto("/login");
  await page.getByRole("textbox", { name: "Correo" }).fill(email);
  await page.getByRole("textbox", { name: "Contraseña" }).fill(PASSWORD);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await page.waitForURL("**/cuenta**", { timeout: 15_000 });
}

/** Llena los datos de envío, elige Estafeta + transferencia y confirma. */
async function comprarPorUI(page: Page, emailPedido: string): Promise<string> {
  await page.getByPlaceholder("Tu nombre completo").fill("QA Puntos");
  await page.getByPlaceholder("correo@ejemplo.com").fill(emailPedido);
  await page.getByPlaceholder("Calle, número, colonia").fill("Calle de Prueba 1");
  await page.getByPlaceholder("Acapulco").fill("Acapulco");
  await page.getByPlaceholder("Guerrero").fill("Guerrero");
  await page.getByPlaceholder("39300").fill("39300");
  await page.getByRole("radio", { name: /Estafeta/ }).check({ force: true });
  await page
    .getByRole("radio", { name: /Transferencia manual/ })
    .check({ force: true });
  await marcarCasillasLegales(page);
  await page.getByRole("button", { name: /Confirmar pedido/ }).click();
  await page.waitForURL(/\/pedido\/SK-\d+/, { timeout: 20_000 });
  return page.url().split("/").pop()!;
}

/** La dueña valida el pago pendiente de un pedido (misma RPC que el panel). */
async function validarPagoDe(jefa: UsuarioPrueba, pedidoId: string) {
  const { data: pago } = await admin()
    .from("pagos")
    .select("id")
    .eq("pedido_id", pedidoId)
    .eq("estado", "pendiente")
    .order("creado_en", { ascending: false })
    .limit(1)
    .single();
  await conComprobante(pago!.id as string);
  const { error } = await rpcComoPersonal(jefa, "validar_pago", {
    p_pago_id: pago!.id,
    aprobar: true,
  });
  expect(error, error?.message).toBeNull();
}

test.describe("E2E · puntos: otorgamiento y canje (crea pedidos reales)", () => {
  let jefa: UsuarioPrueba;
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");

  test.beforeAll(async () => {
    await asegurarConfig(); // estafeta 200, gratis desde 5000
    jefa = await crearAdmin();
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("la compra con sesión da el 1% en puntos cuando se confirma el pago", async ({
    page,
  }) => {
    const { email, clienteId } = await crearClienteMarca("ptos1");
    const v = await crearVariante({ precio: 850, stock: 10 });

    await preConsentirCookies(page);
    await page.addInitScript(
      ([clave, art]) =>
        window.localStorage.setItem(clave as string, JSON.stringify([art])),
      [CLAVE_CARRITO, articulo(v.varianteId, 850)] as const,
    );
    await iniciarSesion(page, email);

    await page.goto("/checkout");
    const numero = await comprarPorUI(page, `${MARCA}-ptos1p@saskesita.test`);

    // BD: el pedido quedó ligado a la clienta.
    const { data: pedido } = await admin()
      .from("pedidos")
      .select("id, cliente_id")
      .eq("numero", numero)
      .single();
    expect(pedido!.cliente_id).toBe(clienteId);

    // Recién pedido (transferencia sin validar): TODAVÍA no hay puntos. Darlos
    // antes del pago era la fuga que cerró la migración 0031.
    const { data: antes } = await admin()
      .from("movimientos_puntos")
      .select("delta")
      .eq("pedido_id", pedido!.id);
    expect(antes ?? [], "sin pago no hay puntos").toHaveLength(0);

    // La dueña valida el comprobante: ahora sí, floor(850/100) = 8 puntos.
    await validarPagoDe(jefa, pedido!.id);

    const { data: mov } = await admin()
      .from("movimientos_puntos")
      .select("delta, motivo, cliente_id")
      .eq("pedido_id", pedido!.id)
      .single();
    expect(mov!.cliente_id).toBe(clienteId);
    expect(mov!.delta).toBe(8);
    expect(mov!.motivo).toBe(`Compra ${numero}`);

    const { data: cuenta } = await admin()
      .from("cuenta_puntos")
      .select("puntos")
      .eq("cliente_id", clienteId)
      .single();
    expect(cuenta!.puntos).toBe(8); // cuenta recién creada: saldo exacto

    // Y /cuenta/puntos lo refleja: saldo y movimiento con su motivo.
    await page.goto("/cuenta/puntos");
    await expect(page.getByText("8 puntos")).toBeVisible();
    await expect(page.getByText(`Compra ${numero}`)).toBeVisible();
    await expect(page.getByText("+8", { exact: true })).toBeVisible();
  });

  test("el canje genera saldo a favor y el checkout lo descuenta del pago de hoy", async ({
    page,
  }) => {
    const { email, clienteId } = await crearClienteMarca("ptos2");
    const vPuntos = await crearVariante({ precio: 850, stock: 10 });
    const vCompra = await crearVariante({ precio: 850, stock: 10 });

    // 1) Gana 8 puntos con una compra como cliente (RPC = misma función del
    //    checkout), se le valida el pago y canjea 5 por saldo (RPC = misma
    //    función del botón de canje).
    const sb = anonimo();
    const { error: errLogin } = await sb.auth.signInWithPassword({
      email,
      password: PASSWORD,
    });
    expect(errLogin).toBeNull();

    // Como la tienda (B7 T2): service role con el auth_uid de su sesión.
    const { data: creado, error: errPedido } = await crearPedidoComoTienda(
      payloadPedido(
        [{ variante_id: vPuntos.varianteId, cantidad: 1 }],
        { email: `${MARCA}-ptos2rpc@saskesita.test` },
      ),
      sb,
    );
    expect(errPedido).toBeNull();

    // Los 8 puntos llegan al validarse el pago (0031), no al pedir.
    const { data: pPuntos } = await admin()
      .from("pedidos")
      .select("id")
      .eq("numero", (creado as { numero: string }).numero)
      .single();
    await validarPagoDe(jefa, pPuntos!.id);

    const { data: canje, error: errCanje } = await sb.rpc("canjear_puntos", {
      p_puntos: 5,
    });
    expect(errCanje).toBeNull();
    expect((canje as { saldo_generado: number }).saldo_generado).toBe(5);
    expect((canje as { puntos_restantes: number }).puntos_restantes).toBe(3);
    await sb.auth.signOut();

    // El canje quedó asentado: movimiento −5 y saldo a favor disponible de $5.
    const { data: movs } = await admin()
      .from("movimientos_puntos")
      .select("delta, motivo")
      .eq("cliente_id", clienteId);
    expect(
      (movs as { delta: number; motivo: string | null }[]).some(
        (m) => m.delta === -5 && m.motivo === "Canje por saldo a favor",
      ),
    ).toBe(true);

    // 2) En el checkout con sesión, el saldo se ofrece y descuenta lo de hoy.
    await preConsentirCookies(page);
    await page.addInitScript(
      ([clave, art]) =>
        window.localStorage.setItem(clave as string, JSON.stringify([art])),
      [CLAVE_CARRITO, articulo(vCompra.varianteId, 850)] as const,
    );
    await iniciarSesion(page, email);

    await page.goto("/checkout");
    const casilla = page.getByRole("checkbox", {
      name: /Usar mi saldo a favor/,
    });
    await expect(casilla).toBeVisible();
    await expect(page.getByText(/Usar mi saldo a favor/)).toContainText(
      "$5.00",
    );
    await casilla.check();
    await expect(page.getByText("Saldo a favor aplicado")).toBeVisible();
    await expect(page.getByText("−$5.00")).toBeVisible();

    const numero = await comprarPorUI(page, `${MARCA}-ptos2ui@saskesita.test`);

    // BD: el total NO cambia (el saldo solo reduce el pago de hoy).
    const { data: pedido } = await admin()
      .from("pedidos")
      .select("id, subtotal, envio_costo, total")
      .eq("numero", numero)
      .single();
    expect(Number(pedido!.subtotal)).toBe(850);
    expect(Number(pedido!.envio_costo)).toBe(200);
    expect(Number(pedido!.total)).toBe(1050);

    const { data: pago } = await admin()
      .from("pagos")
      .select("monto, estado")
      .eq("pedido_id", pedido!.id)
      .single();
    expect(pago!.estado).toBe("pendiente");
    expect(Number(pago!.monto)).toBe(1045); // 1050 − $5 de saldo aplicado

    // El saldo quedó consumido y el balance de puntos cierra en 3 (8 de la 1ª
    // compra − 5 canjeados). La compra por UI sigue SIN pagar, así que todavía
    // no suma: sus 8 puntos llegarán cuando se valide su comprobante.
    const { data: saldos } = await admin()
      .from("saldos_a_favor")
      .select("monto, estado")
      .eq("cliente_id", clienteId);
    expect(saldos).toHaveLength(1);
    expect(Number((saldos as { monto: number }[])[0].monto)).toBe(5);
    expect((saldos as { estado: string }[])[0].estado).toBe("usado");

    const { data: cuenta } = await admin()
      .from("cuenta_puntos")
      .select("puntos")
      .eq("cliente_id", clienteId)
      .single();
    expect(cuenta!.puntos).toBe(3);
  });
});
