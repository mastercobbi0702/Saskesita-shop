/**
 * E2E del DETALLE DE PEDIDO EN "MI CUENTA" /cuenta/pedidos/[numero] (crea un
 * pedido real) contra la Supabase LOCAL.
 *
 * Crea SU PROPIO cliente marcado con la MARCA y entra por la UI de /login (en
 * lugar de la sesión compartida de `tests/.auth/cliente.json`): así el pedido,
 * el cliente y los puntos que otorga la compra se limpian por MARCA sin dejar
 * residuos en la cuenta QA persistente ni depender del proyecto `setup`.
 *
 * Flujo: compra por UI con sesión → /cuenta/pedidos/[numero] muestra artículos,
 * totales, estado, método de pago, dirección y el botón del ticket imprimible.
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { marcarCasillasLegales } from "./helpers/checkout";
import { admin, crearUsuario } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { consultaPg, pedidoConToken } from "./helpers/pedido-confiable";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";
import type { Page } from "@playwright/test";

const CLAVE_CARRITO = "saskesita_carrito_v1";
const PASSWORD = "Prueba1234!";

/** Construye un artículo de carrito de contado (forma de `ArticuloCarrito`). */
function articulo(varianteId: string, precio: number) {
  return {
    varianteId,
    slug: `${MARCA}-e2e-cuenta`,
    nombre: "Producto E2E Cuenta",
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

/** Crea un cliente confirmado con email marcado (limpiable por MARCA). */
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

/** Inicia sesión por la UI de /login (mismo flujo que auth.setup.ts). */
async function iniciarSesion(page: Page, email: string): Promise<void> {
  await page.goto("/login");
  await page.getByRole("textbox", { name: "Correo" }).fill(email);
  await page.getByRole("textbox", { name: "Contraseña" }).fill(PASSWORD);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await page.waitForURL("**/cuenta**", { timeout: 15_000 });
}

test.describe("E2E · detalle de pedido en Mi cuenta (crea pedido real)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");

  test.beforeAll(async () => {
    await asegurarConfig(); // estafeta 200, gratis desde 5000
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("muestra artículos, totales, estado y el ticket del pedido recién creado", async ({
    page,
  }) => {
    const { email, clienteId } = await crearClienteMarca("pcli1");
    const v = await crearVariante({ precio: 850, stock: 10 });
    // Nombre REAL del producto sembrado (los renglones lo guardan de la BD).
    const { data: prod } = await admin()
      .from("productos")
      .select("nombre")
      .eq("id", v.productoId)
      .single();
    const nombreProducto = (prod as { nombre: string }).nombre;

    // Pre-acepta cookies y siembra el carrito antes de navegar.
    await page.addInitScript(() => {
      try {
        localStorage.setItem("saskesita_cookies_v1", "1");
      } catch {
        /* sin storage */
      }
    });
    await page.addInitScript(
      ([clave, art]) =>
        window.localStorage.setItem(clave as string, JSON.stringify([art])),
      [CLAVE_CARRITO, articulo(v.varianteId, 850)] as const,
    );
    await iniciarSesion(page, email);

    // Compra con sesión (transferencia): 850 + 200 de envío = 1,050.
    await page.goto("/checkout");
    await page.getByPlaceholder("Tu nombre completo").fill("QA Mi Cuenta");
    await page
      .getByPlaceholder("correo@ejemplo.com")
      .fill(`${MARCA}-pcli1p@saskesita.test`);
    await page
      .getByPlaceholder("Calle, número, colonia")
      .fill("Calle de Prueba 1");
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
    const numero = page.url().split("/").pop()!;

    // El pedido quedó ligado al cliente (el RLS de la página depende de eso).
    const { data: pedido } = await admin()
      .from("pedidos")
      .select("cliente_id")
      .eq("numero", numero)
      .single();
    expect(pedido!.cliente_id).toBe(clienteId);

    // Detalle en Mi cuenta. Todo acotado a <main>: el ticket imprimible
    // (oculto) duplica nombres y montos en el DOM.
    await page.goto(`/cuenta/pedidos/${numero}`);
    const principal = page.getByRole("main");

    await expect(
      principal.getByRole("heading", { name: `Pedido #${numero}` }),
    ).toBeVisible();
    // 0036: la transferencia nace esperando su comprobante (pendiente_pago),
    // que la clienta ve como «Esperando tu pago» (spec §4, etiquetas).
    await expect(principal.getByText("Esperando tu pago").first()).toBeVisible();

    // Artículos: nombre real y cantidad.
    const articulos = principal
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "Artículos" }) });
    await expect(articulos.getByText(nombreProducto)).toBeVisible();
    await expect(articulos.getByText("Cantidad: 1")).toBeVisible();

    // Resumen: subtotal, envío, total y método de pago.
    const resumen = principal
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "Resumen" }) });
    // "$850.00" aparece dos veces legítimas (precio del artículo y subtotal):
    // `.first()` evita la violación de strict mode.
    await expect(resumen.getByText("$850.00").first()).toBeVisible();
    await expect(resumen.getByText("$200.00")).toBeVisible();
    // El total también aparece en las instrucciones de transferencia → .first().
    await expect(resumen.getByText("$1,050.00").first()).toBeVisible();
    await expect(resumen.getByText("Transferencia bancaria")).toBeVisible();

    // Dirección de envío del checkout.
    const direccion = principal.locator("section").filter({
      has: page.getByRole("heading", { name: "Dirección de envío" }),
    });
    await expect(direccion.getByText("Calle de Prueba 1")).toBeVisible();

    // Ticket imprimible disponible y bloque para completar la transferencia
    // (el pago inicial sigue pendiente de validación).
    await expect(
      principal.getByRole("button", { name: /Imprimir \/ Descargar ticket/ }),
    ).toBeVisible();
    await expect(
      principal.getByRole("heading", { name: "Completa tu transferencia" }),
    ).toBeVisible();
  });

  test("Mis preventas y saldo: «Vence el …» o «No caduca» por saldo, y sin «Liquidar»", async ({
    page,
  }) => {
    const { email, clienteId } = await crearClienteMarca("pcli2");
    const a = admin();
    const { data: saldos, error } = await a
      .from("saldos_a_favor")
      .insert([
        { cliente_id: clienteId, monto: 40, origen: "otro", estado: "disponible" },
        { cliente_id: clienteId, monto: 60, origen: "otro", estado: "disponible" },
      ])
      .select("id, expira_en");
    expect(error).toBeNull();
    // El trigger de 3a le pone vencimiento a 1 año al saldo nuevo (A.5).
    expect(saldos!.every((s) => s.expira_en !== null)).toBe(true);
    // Como el saldo emitido antes del cambio (relleno de la expand): nunca vence.
    await a.from("saldos_a_favor").update({ expira_en: null }).eq("id", saldos![1].id);

    await iniciarSesion(page, email);
    await page.goto("/cuenta/preventas");
    const principal = page.getByRole("main");
    await expect(principal.getByText("Saldo a favor disponible")).toBeVisible();
    await expect(principal.getByText("$100.00")).toBeVisible();
    await expect(principal.getByText(/\$40\.00 · Vence el \d{1,2} de [a-z]+ de \d{4}/)).toBeVisible();
    await expect(principal.getByText("$60.00 · No caduca")).toBeVisible();
    await expect(principal.getByText(/Liquidar/)).toHaveCount(0);
  });

  // B2 T4 · FX-02 (Política 8.1 / T&C 11.3: «al pagar solo se usa el saldo vigente»).
  test("el saldo vencido no se ofrece ni se descuenta", async ({ page }) => {
    const { email, clienteId } = await crearClienteMarca("pcli4");
    const v = await crearVariante({ precio: 850, stock: 10 });
    // Venció ayer (hora del Centro) y sigue 'disponible': el cron de las 04:30 no ha pasado.
    const [{ ayer }] = await consultaPg<{ ayer: string }>(
      "select ((now() at time zone 'America/Mexico_City')::date - 1)::text as ayer",
    );
    const a = admin();
    const { data: saldos, error } = await a
      .from("saldos_a_favor")
      .insert([
        { cliente_id: clienteId, monto: 100, origen: "otro", estado: "disponible", expira_en: ayer },
        { cliente_id: clienteId, monto: 50, origen: "otro", estado: "disponible" },
      ])
      .select("id, expira_en");
    expect(error).toBeNull();
    const vencido = saldos!.find((s) => s.expira_en === ayer)!.id;
    const vigente = saldos!.find((s) => s.expira_en !== ayer)!.id;

    await page.addInitScript(() => {
      try {
        localStorage.setItem("saskesita_cookies_v1", "1");
      } catch {
        /* sin storage */
      }
    });
    await page.addInitScript(
      ([clave, art]) =>
        window.localStorage.setItem(clave as string, JSON.stringify([art])),
      [CLAVE_CARRITO, articulo(v.varianteId, 850)] as const,
    );
    await iniciarSesion(page, email);

    // «Mis preventas y saldo» suma solo el vigente.
    await page.goto("/cuenta/preventas");
    const principal = page.getByRole("main");
    await expect(principal.getByText("Saldo a favor disponible")).toBeVisible();
    await expect(principal.getByText("$50.00", { exact: true })).toBeVisible();
    await expect(principal.getByText(/\$1(00|50)\.00/)).toHaveCount(0);

    // El checkout ofrece solo los $50.00 vigentes.
    await page.goto("/checkout");
    const casilla = page.getByRole("checkbox", { name: /Usar mi saldo a favor/ });
    await expect(casilla).toBeVisible();
    await expect(page.getByText(/Usar mi saldo a favor/)).toContainText("$50.00");
    await expect(page.getByText(/Usar mi saldo a favor/)).not.toContainText("$150.00");
    await casilla.check();
    await expect(page.getByText("−$50.00")).toBeVisible();

    await page.getByPlaceholder("Tu nombre completo").fill("QA Saldo Vencido");
    await page.getByPlaceholder("correo@ejemplo.com").fill(`${MARCA}-pcli4p@saskesita.test`);
    await page.getByPlaceholder("Calle, número, colonia").fill("Calle de Prueba 4");
    await page.getByPlaceholder("Acapulco").fill("Acapulco");
    await page.getByPlaceholder("Guerrero").fill("Guerrero");
    await page.getByPlaceholder("39300").fill("39300");
    await page.getByRole("radio", { name: /Estafeta/ }).check({ force: true });
    await page.getByRole("radio", { name: /Transferencia manual/ }).check({ force: true });
    await marcarCasillasLegales(page);
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();
    await page.waitForURL(/\/pedido\/SK-\d+/, { timeout: 20_000 });
    const numero = page.url().split("/").pop()!;

    // BD: se aplicaron solo los 50 vigentes; la fila vencida quedó igual.
    const { data: pedido } = await a
      .from("pedidos")
      .select("cliente_id, total, saldo_aplicado")
      .eq("numero", numero)
      .single();
    expect(pedido!.cliente_id).toBe(clienteId);
    expect(Number(pedido!.total)).toBe(1050);
    expect(Number(pedido!.saldo_aplicado)).toBe(50);
    const { data: filas } = await a
      .from("saldos_a_favor")
      .select("id, monto, estado, expira_en")
      .eq("cliente_id", clienteId);
    const fila = (id: string) => filas!.find((f) => f.id === id)!;
    expect(fila(vencido)).toMatchObject({ estado: "disponible", expira_en: ayer });
    expect(Number(fila(vencido).monto)).toBe(100);
    expect(fila(vigente).estado).toBe("usado");
  });

  test("Mis preventas y Mis pedidos: la preventa cancelada no cuenta como activa, la activa enlaza a su «Mi pedido» y los cancelados van al final", async ({
    page,
  }) => {
    const clienta = await crearUsuario();
    const activa = await pedidoConToken({ tipo: "preventa", sb: clienta.sb });
    const mixto = await pedidoConToken({ tipo: "mixto", sb: clienta.sb });
    const cancelado = await pedidoConToken({ tipo: "contado", sb: clienta.sb });
    const a = admin();
    // Por si `crear_pedido` con la sesión no lo liga: el RLS de la cuenta lo exige.
    await a
      .from("pedidos")
      .update({ cliente_id: clienta.clienteId })
      .in("id", [activa.id, mixto.id, cancelado.id]);
    // La clienta canceló solo la preventa del mixto (3e): el pedido sigue vivo.
    await consultaPg(
      "update public.pedido_items set cancelado_en = now(), cancelacion_causa = 'revocacion', saldo_monto = 0 where pedido_id = $1 and es_preventa",
      [mixto.id],
    );
    await consultaPg("update public.pedidos set estado = 'cancelado' where id = $1", [cancelado.id]);

    await iniciarSesion(page, clienta.email);
    await page.goto("/cuenta/preventas");
    const principal = page.getByRole("main");
    // Solo la preventa del pedido activo: la cancelada del mixto no aparece.
    await expect(principal.locator("article")).toHaveCount(1);
    await expect(principal.locator("article").getByText(`Pedido #${activa.numero}`)).toBeVisible();
    await expect(principal.getByText(`Pedido #${mixto.numero}`)).toHaveCount(0);
    await expect(principal.getByRole("link", { name: "Ver mi pedido" })).toHaveAttribute(
      "href",
      `/cuenta/pedidos/${activa.numero}`,
    );

    // En /cuenta los cancelados van aparte, al final.
    await page.goto("/cuenta");
    const encabezado = principal.getByRole("heading", { name: "Cancelados" });
    await expect(encabezado).toBeVisible();
    const yCancelados = (await encabezado.boundingBox())!.y;
    const yActiva = (await principal.locator("article", { hasText: `#${activa.numero}` }).boundingBox())!.y;
    const yMixto = (await principal.locator("article", { hasText: `#${mixto.numero}` }).boundingBox())!.y;
    const yCancelado = (await principal.locator("article", { hasText: `#${cancelado.numero}` }).boundingBox())!.y;
    expect(Math.max(yActiva, yMixto)).toBeLessThan(yCancelados);
    expect(yCancelados).toBeLessThan(yCancelado);
  });
});
