/**
 * B7-bis T4 · La compra de la pantalla a la base (área 3 de la matriz, «Compra y pago»):
 *  - F1/2 · la talla que se elige en la ficha es la que viaja al carrito y al pedido.
 *  - F1/4 · el «+» del carrito se apaga en las piezas que hay HOY (el carrito se pone al día con la
 *    base), no en las que había cuando se agregó.
 *  - F2/8 · después de comprar, el carrito queda vacío (el globo del encabezado y lo guardado).
 *  - F2/9 · con la red caída al confirmar: «No pudimos crear tu pedido, intenta de nuevo.», ningún
 *    pedido ni reserva, y al volver la red se compra una sola vez.
 *  - F3/4 · la clienta con sesión sube su comprobante desde «Mi cuenta».
 *  - F3/6 · el saldo a favor cubre todo: el pedido de $0 queda pagado solo.
 *  - F4/3 · FedEx y Correos de México cobran su tarifa, en el resumen y en la base.
 *  - F4/5 y F7/5 · contra entrega en Acapulco: envío gratis, y «Mi pedido» dice «Pagas al recibir ·
 *    apartado hasta …» sin datos bancarios ni botón para subir comprobante.
 *  - F5/4 · cupón vencido, agotado y el que se agota entre «Aplicar» y «Confirmar».
 *  - F5/6 · «Quitar» el cupón devuelve el total.
 *  - F5/7 · cupón y saldo a favor en el mismo pedido.
 *  - F11/4 · dos compras en el mismo navegador no se pisan (una cookie por pedido).
 *  - F12/4 · el correo con el código no sale: la pantalla ofrece WhatsApp con el número de pedido.
 *  - F14/5 · el cuarto pedido sin pagar del mismo correo o del mismo teléfono no se crea.
 *  - F14/6 · una pieza que se despublica mientras la clienta llena el checkout.
 * Proyecto `dinero` (en paralelo); también corre en la pasada con la tienda encendida
 * (`TIENDA_ENCENDIDA=1`): cada prueba lee de la base si la tienda está encendida cuando lo que
 * se pinta cambia. Cada contexto lleva su IP (`ipDePrueba()`, R14). Todo lo sembrado lleva la MARCA.
 */
import "./helpers/setup-ws";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { entrarPorPantalla, ipDePrueba } from "./helpers/acceso";
import { tiendaEncendida } from "./helpers/checkout";
import { admin, crearUsuario, type UsuarioPrueba } from "./helpers/clientes";
import { crearPedidoComoTienda } from "./helpers/crear-pedido";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { PNG_1X1 } from "./helpers/panel-cobro";
import { borrarSubidasDePrueba, consultaPg, reservasCuadran } from "./helpers/pedido-confiable";
import { pedir } from "./helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, inventarioDe, limpiarTodo, payloadPedido, telefonoPrueba } from "./helpers/siembra";
import {
  aplicarCupon,
  correoSimulacion,
  ir,
  llenarCarrito,
  llenarCheckout,
  mxn,
  numeroAlConfirmar,
  pedidoEnBase,
} from "./helpers/simulacion";

const CLAVE_CARRITO = "saskesita_carrito_v1";

/** La fecha y hora como las pinta la tienda web (`fechaHoraCentro`), armada aquí con Intl. */
const enCentro = (instante: Date | string) =>
  `${new Intl.DateTimeFormat("es-MX", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Mexico_City",
  }).format(new Date(instante))} (hora del Centro)`;

/** La clienta en este `page`: su propia IP y el aviso de cookies ya aceptado. */
async function comoClienta(page: Page): Promise<void> {
  await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
  await page.addInitScript(() => {
    try {
      localStorage.setItem("saskesita_cookies_v1", "1");
    } catch {
      /* sin storage */
    }
  });
}

/** El carrito guardado en el navegador, tal cual. */
const carritoGuardado = (page: Page) =>
  page.evaluate((clave) => JSON.parse(localStorage.getItem(clave) ?? "null"), CLAVE_CARRITO) as Promise<
    { varianteId: string; cantidad: number; stockMax: number; varianteDesc: string | null; precio: number }[] | null
  >;

/** El renglón del resumen del checkout que empieza con `etiqueta` (su monto va al lado). */
const filaResumen = (page: Page, etiqueta: string | RegExp) =>
  page.getByText(etiqueta, { exact: typeof etiqueta === "string" }).locator("xpath=..");

/** Los números de pedido de un correo. */
const pedidosDe = async (email: string) =>
  (await consultaPg<{ numero: string }>("select numero from public.pedidos where email = $1 order by creado_en", [email])).map(
    (p) => p.numero,
  );

/** Un cupón de prueba con la MARCA (la limpieza lo borra). */
async function cupon(
  sufijo: string,
  extra: { tipo?: "monto" | "porcentaje"; valor?: number; usos_maximos?: number; usos_actuales?: number; vencido?: boolean },
): Promise<{ id: string; codigo: string }> {
  const codigo = `${MARCA}-${sufijo}`.toUpperCase();
  const [c] = await consultaPg<{ id: string }>(
    `insert into public.cupones (codigo, tipo, valor, activo, minimo_compra, usos_maximos, usos_actuales, expira_en)
     values ($1, $2, $3, true, 0, $4, $5,
             case when $6::boolean then (now() at time zone 'America/Mexico_City')::date - 3 end)
     returning id`,
    [codigo, extra.tipo ?? "monto", extra.valor ?? 50, extra.usos_maximos ?? null, extra.usos_actuales ?? 0, extra.vencido ?? false],
  );
  return { id: c.id, codigo };
}

const usosDe = async (cuponId: string) =>
  (await consultaPg<{ usos: number }>("select usos_actuales as usos from public.cupones where id = $1", [cuponId]))[0].usos;

/** Una clienta con cuenta, `monto` de saldo a favor y la sesión iniciada en `page`. */
async function clientaConSaldo(page: Page, monto: number): Promise<UsuarioPrueba & { saldoId: string }> {
  const u = await crearUsuario();
  const [s] = await consultaPg<{ id: string }>(
    "insert into public.saldos_a_favor (cliente_id, monto, origen, estado) values ($1, $2, 'otro', 'disponible') returning id",
    [u.clienteId, monto],
  );
  await entrarPorPantalla(page, u.email, u.password);
  return { ...u, saldoId: s.id };
}

const sinPedido = "No pudimos crear tu pedido, intenta de nuevo.";

test.describe("E2E · la compra de la pantalla a la base (B7-bis T4, área 3)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");

  const subidas: string[] = [];
  test.beforeAll(async () => {
    await asegurarConfig(); // estafeta 200 / fedex 250 / correos 100; gratis desde 5000
  });
  test.afterAll(async () => {
    await borrarSubidasDePrueba(subidas);
    await limpiarTodo();
  });
  test.beforeEach(async ({ page }) => {
    await comoClienta(page);
  });

  test("elige la talla en la ficha y el pedido lleva esa variante; después el carrito queda vacío (F1/2, F2/8)", async ({
    page,
  }) => {
    const nombre = `${MARCA} Figura con tallas`;
    const u = await crearVariante({ precio: 300, stock: 4, nombre });
    const { data: m, error } = await admin()
      .from("variantes")
      .insert({ producto_id: u.productoId, talla: "M", color: "Rosa", sku: `${MARCA}-tallas-m-sku`, activo: true, precio_override: 380 })
      .select("id")
      .single();
    expect(error).toBeNull();
    await admin().from("inventario").insert({ variante_id: m!.id, stock_actual: 3, stock_reservado: 0 });
    const [{ slug }] = await consultaPg<{ slug: string }>("select slug from public.productos where id = $1", [u.productoId]);

    await ir(page, `/producto/${slug}`);
    await page.locator("label").filter({ hasText: /^M$/ }).click();
    await expect(page.getByRole("radio", { name: "M", exact: true })).toBeChecked();
    await expect(page.getByText(mxn(380), { exact: true }).first()).toBeVisible();
    await page.getByRole("button", { name: "Agregar al carrito" }).click();
    await expect(page.getByText("¡Agregado al carrito!")).toBeVisible();
    const globo = page.locator('header a[title="Carrito"]');
    await expect(globo).toHaveAttribute("aria-label", "Carrito (1)");
    expect(await carritoGuardado(page)).toEqual([
      expect.objectContaining({ varianteId: m!.id, varianteDesc: "M · Rosa", precio: 380, cantidad: 1, stockMax: 3 }),
    ]);

    await ir(page, "/carrito");
    await expect(page.getByRole("heading", { name: nombre })).toBeVisible();
    await expect(page.getByText("M · Rosa", { exact: true })).toBeVisible();

    await ir(page, "/checkout");
    await expect(page.getByText(/M · Rosa/).first()).toBeVisible();
    const boton = await llenarCheckout(page, { email: correoSimulacion("talla") });
    await boton.click();
    const numero = await numeroAlConfirmar(page);

    const renglones = await consultaPg<{ variante_id: string; variante_desc: string; precio: number; cantidad: number }>(
      `select i.variante_id, i.variante_desc, i.precio_unitario::float8 as precio, i.cantidad
         from public.pedido_items i join public.pedidos p on p.id = i.pedido_id where p.numero = $1`,
      [numero],
    );
    expect(renglones).toEqual([{ variante_id: m!.id, variante_desc: "M · Rosa", precio: 380, cantidad: 1 }]);
    expect(await inventarioDe(m!.id)).toEqual({ stock_actual: 3, stock_reservado: 1 });
    expect(await inventarioDe(u.varianteId)).toEqual({ stock_actual: 4, stock_reservado: 0 });

    // F2/8: el globo ya no cuenta nada y lo guardado quedó vacío, también al volver al carrito.
    await expect(globo).toHaveAttribute("aria-label", "Carrito");
    expect(await carritoGuardado(page)).toEqual([]);
    await ir(page, "/carrito");
    await expect(page.getByRole("heading", { name: "Tu carrito está vacío" })).toBeVisible();
    await expect(globo).toHaveAttribute("aria-label", "Carrito");
  });

  test("el «+» del carrito se apaga en las piezas que hay hoy, no en las que había al agregar (F1/4)", async ({ page }) => {
    const nombre = `${MARCA} Pieza con tope`;
    const v = await crearVariante({ precio: 250, stock: 3, nombre });
    // Lo guardado es de hace días: 5 piezas y un tope de 50 que ya no es cierto.
    await ir(page, "/carrito");
    await page.evaluate(
      ([clave, valor]) => localStorage.setItem(clave, valor),
      [
        CLAVE_CARRITO,
        JSON.stringify([
          { varianteId: v.varianteId, slug: `${MARCA}-tope`, nombre, categoria: "Figura", varianteDesc: null, precio: 250, esPreventa: false, anticipoPct: null, cantidad: 5, stockMax: 50 },
        ]),
      ] as const,
    );
    await ir(page, "/carrito");

    const avisos = page.getByRole("status");
    await expect(avisos.filter({ hasText: `Solo quedan 3 piezas de ${nombre}; ajustamos tu carrito.` })).toBeVisible();
    const mas = page.getByRole("button", { name: `Agregar una unidad de ${nombre}` });
    const menos = page.getByRole("button", { name: `Quitar una unidad de ${nombre}` });
    const cantidad = mas.locator("xpath=preceding-sibling::span[1]");
    await expect(cantidad).toHaveText("3");
    await expect(mas).toBeDisabled();
    await menos.click();
    await expect(cantidad).toHaveText("2");
    await expect(mas).toBeEnabled();
    await mas.click();
    await expect(cantidad).toHaveText("3");
    await expect(mas).toBeDisabled();
    await mas.click({ force: true });
    await expect(cantidad).toHaveText("3");
    expect(await carritoGuardado(page)).toEqual([expect.objectContaining({ cantidad: 3, stockMax: 3 })]);

    // Otra clienta apartó una con su pedido (B7-ter T3, [16]: un pedido de verdad, no stock_reservado
    // escrito a mano): al volver a abrir el carrito, el tope es 2 y la base queda cuadrada (I4).
    const otra = await crearPedidoComoTienda(payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }]));
    expect(otra.error, otra.error?.message).toBeNull();
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 3, stock_reservado: 1 });
    expect(await reservasCuadran([v.varianteId])).toEqual([]);
    await ir(page, "/carrito");
    await expect(avisos.filter({ hasText: `Solo quedan 2 piezas de ${nombre}; ajustamos tu carrito.` })).toBeVisible();
    await expect(cantidad).toHaveText("2");
    await expect(mas).toBeDisabled();
    expect(await carritoGuardado(page)).toEqual([expect.objectContaining({ cantidad: 2, stockMax: 2 })]);
  });

  test("con la red caída al confirmar: «No pudimos crear tu pedido», nada se aparta y al volver la red se compra una vez (F2/9)", async ({
    page,
  }) => {
    const v = await crearVariante({ precio: 420, stock: 3 });
    await llenarCarrito(page, [{ varianteId: v.varianteId, precio: 420 }]);
    const email = correoSimulacion("redcaida");
    const boton = await llenarCheckout(page, { email });
    let cortadas = 0;
    await page.route("**/checkout", async (ruta) => {
      const r = ruta.request();
      if (r.method() === "POST" && r.headers()["next-action"] && (r.postData() ?? "").includes(email)) {
        cortadas++;
        return ruta.abort("internetdisconnected");
      }
      return ruta.continue();
    });

    await boton.click();
    await expect(page.getByText(sinPedido, { exact: true })).toBeVisible();
    await expect(page.getByRole("alert").filter({ hasText: sinPedido })).toBeVisible();
    expect(cortadas).toBe(1);
    await expect(page).toHaveURL(/\/checkout$/);
    await expect(boton).toBeEnabled();
    expect(await pedidosDe(email)).toEqual([]);
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 3, stock_reservado: 0 });

    // Vuelve la red: el mismo botón compra una sola vez.
    await page.unroute("**/checkout");
    await boton.click();
    const numero = await numeroAlConfirmar(page);
    expect(await pedidosDe(email)).toEqual([numero]);
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 3, stock_reservado: 1 });
  });

  for (const [id, nombre, tarifa] of [
    ["fedex", "FedEx", 250],
    ["correos", "Correos de México", 100],
  ] as const) {
    test(`${nombre}: el resumen cobra su tarifa y el pedido la guarda (F4/3)`, async ({ page }) => {
      const precio = 330;
      const v = await crearVariante({ precio, stock: 3 });
      await llenarCarrito(page, [{ varianteId: v.varianteId, precio }]);
      const boton = await llenarCheckout(page, { email: correoSimulacion(id) });
      const radio = page.getByRole("radio", { name: new RegExp(nombre) });
      await expect(radio.locator("xpath=..")).toContainText(mxn(tarifa));
      await radio.check({ force: true });
      await expect(filaResumen(page, `Envío (1 pieza, ${nombre})`)).toContainText(mxn(tarifa));
      await expect(filaResumen(page, "A pagar hoy")).toContainText(mxn(precio + tarifa));
      await expect(page.getByText(`Total del pedido: ${mxn(precio + tarifa)}`, { exact: true })).toBeVisible();

      await boton.click();
      const numero = await numeroAlConfirmar(page);
      const [p] = await consultaPg<{ paqueteria: string; envio: number; total: number; monto: number }>(
        `select p.paqueteria::text as paqueteria, p.envio_costo::float8 as envio, p.total::float8 as total,
                g.monto::float8 as monto
           from public.pedidos p join public.pagos g on g.pedido_id = p.id where p.numero = $1`,
        [numero],
      );
      expect(p).toEqual({ paqueteria: id, envio: tarifa, total: precio + tarifa, monto: precio + tarifa });
    });
  }

  test("contra entrega en Acapulco: envío gratis en el resumen y en la base, y «Mi pedido» dice «Pagas al recibir · apartado hasta …» sin datos bancarios (F4/5, F7/5)", async ({
    page,
  }) => {
    const precio = 850;
    const v = await crearVariante({ precio, stock: 3 });
    await llenarCarrito(page, [{ varianteId: v.varianteId, precio }]);
    const boton = await llenarCheckout(page, { email: correoSimulacion("contraentrega") });
    await page.getByRole("radio", { name: /Pago contra entrega/ }).check({ force: true });
    await page.getByLabel("Punto de entrega").selectOption("Zócalo de Acapulco");
    const encendida = await tiendaEncendida();

    await expect(filaResumen(page, "Envío (1 pieza, Estafeta)")).toContainText("Gratis");
    // B2 T8 (docs/legal §4.2): con la tienda encendida el renglón dice que se paga al recibir.
    await expect(filaResumen(page, encendida ? "Pagas al recibir, en efectivo:" : "A pagar hoy")).toContainText(mxn(precio));
    await expect(page.getByText(`Total del pedido: ${mxn(precio)}`, { exact: true })).toBeVisible();
    await expect(page.getByRole("radio", { name: /Estafeta/ }).locator("xpath=..")).toContainText("Gratis");

    await boton.click();
    const numero = await numeroAlConfirmar(page);
    const [p] = await consultaPg<{ metodo: string; envio: number; total: number; monto: number; vence_en: Date; punto: string }>(
      `select p.metodo_pago::text as metodo, p.envio_costo::float8 as envio, p.total::float8 as total,
              g.monto::float8 as monto, g.vence_en, p.direccion_envio ->> 'punto_entrega' as punto
         from public.pedidos p join public.pagos g on g.pedido_id = p.id where p.numero = $1`,
      [numero],
    );
    expect(p).toMatchObject({ metodo: "contra_entrega", envio: 0, total: precio, monto: precio, punto: "Zócalo de Acapulco" });
    expect(p.vence_en).not.toBeNull();

    // F7/5: «Mi pedido» por la cookie del enlace.
    const sigue = page.getByRole("region", { name: "Lo que sigue" });
    await expect(sigue.getByText("Pagas al recibir, en efectivo.", { exact: true })).toBeVisible();
    await expect(sigue.getByRole("heading", { name: "Pagas al recibir" })).toBeVisible();
    await expect(sigue).toContainText(
      `Apartado hasta el ${enCentro(p.vence_en)} · Pagas ${mxn(precio)} al recibir, en efectivo. Te escribimos por WhatsApp para acordar la entrega.`,
    );
    await expect(
      page.getByRole("region", { name: "Cómo va tu pedido" }).locator('li[aria-current="step"]'),
    ).toContainText(`Pagas al recibir (apartado hasta ${enCentro(p.vence_en)})`);
    await expect(page.getByText("CLABE", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Completa tu transferencia" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Subir comprobante/ })).toHaveCount(0);
    // En «Lo que sigue»: con la tienda encendida, la caja de «Mensajes con la tienda» trae su propio input de fotos.
    await expect(sigue.locator('input[type="file"]')).toHaveCount(0);
  });

  test("cupón vencido y cupón agotado: el checkout dice por qué y no los aplica (F5/4)", async ({ page }) => {
    const v = await crearVariante({ precio: 500, stock: 3 });
    const vencido = await cupon("VENCIDO", { vencido: true });
    const agotado = await cupon("AGOTADO", { usos_maximos: 2, usos_actuales: 2 });
    await llenarCarrito(page, [{ varianteId: v.varianteId, precio: 500 }]);

    for (const [c, motivo] of [
      [vencido, "El cupón ya expiró."],
      [agotado, "El cupón llegó a su límite de usos."],
    ] as const) {
      await aplicarCupon(page, c.codigo);
      await expect(page.getByText(motivo, { exact: true }), c.codigo).toBeVisible();
      await expect(page.getByText(`Cupón ${c.codigo} aplicado`)).toHaveCount(0);
      await expect(page.getByText(/^Descuento \(/)).toHaveCount(0);
      await expect(filaResumen(page, "A pagar hoy")).toContainText(mxn(700));
    }
    expect(await usosDe(agotado.id)).toBe(2);
  });

  test("el cupón que se agota entre «Aplicar» y «Confirmar»: no hay pedido ni reserva; al quitarlo, sí (F5/4)", async ({ page }) => {
    const v = await crearVariante({ precio: 500, stock: 3 });
    const c = await cupon("ULTIMO", { usos_maximos: 1 });
    await llenarCarrito(page, [{ varianteId: v.varianteId, precio: 500 }]);
    const email = correoSimulacion("cuponagotado");
    const boton = await llenarCheckout(page, { email });
    await aplicarCupon(page, c.codigo);
    await expect(page.getByText(`Cupón ${c.codigo} aplicado`)).toBeVisible();
    await expect(filaResumen(page, "A pagar hoy")).toContainText(mxn(650));

    // Otra clienta usa el último cupón mientras esta confirma.
    await consultaPg("update public.cupones set usos_actuales = 1 where id = $1", [c.id]);
    await boton.click();
    await expect(page.getByRole("alert").filter({ hasText: "El cupón llegó a su límite de usos." })).toBeVisible();
    await expect(page).toHaveURL(/\/checkout$/);
    expect(await pedidosDe(email)).toEqual([]);
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 3, stock_reservado: 0 });
    expect(await usosDe(c.id)).toBe(1);

    // Sin el cupón la compra sale, con el total completo.
    await page.getByRole("button", { name: "Quitar", exact: true }).click();
    await expect(filaResumen(page, "A pagar hoy")).toContainText(mxn(700));
    await boton.click();
    const numero = await numeroAlConfirmar(page);
    const p = await pedidoEnBase(numero);
    expect(p).toMatchObject({ subtotal: 500, envio: 200, descuento: 0, total: 700, cuponId: null });
    expect(await usosDe(c.id)).toBe(1);
  });

  test("«Quitar» un cupón aplicado devuelve el total y el pedido sale sin descuento (F5/6)", async ({ page }) => {
    const v = await crearVariante({ precio: 500, stock: 3 });
    const c = await cupon("DIEZ", { tipo: "porcentaje", valor: 10 });
    await llenarCarrito(page, [{ varianteId: v.varianteId, precio: 500 }]);
    const boton = await llenarCheckout(page, { email: correoSimulacion("quitarcupon") });
    await expect(filaResumen(page, "A pagar hoy")).toContainText(mxn(700));

    await aplicarCupon(page, c.codigo);
    await expect(filaResumen(page, `Descuento (${c.codigo})`)).toContainText(`−${mxn(50)}`);
    await expect(filaResumen(page, "A pagar hoy")).toContainText(mxn(650));
    await expect(page.getByText(`Total del pedido: ${mxn(650)}`, { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Quitar", exact: true }).click();
    await expect(page.getByText(`Descuento (${c.codigo})`)).toHaveCount(0);
    await expect(page.getByText(`Cupón ${c.codigo} aplicado`)).toHaveCount(0);
    await expect(page.getByLabel("¿Tienes un cupón?")).toHaveValue("");
    await expect(filaResumen(page, "A pagar hoy")).toContainText(mxn(700));
    await expect(page.getByText(`Total del pedido: ${mxn(700)}`, { exact: true })).toBeVisible();

    await boton.click();
    const p = await pedidoEnBase(await numeroAlConfirmar(page));
    expect(p).toMatchObject({ subtotal: 500, descuento: 0, total: 700, cuponId: null });
    expect(await usosDe(c.id)).toBe(0);
  });

  test("cupón y saldo a favor en el mismo pedido: los dos se descuentan y la base cuadra (F5/7)", async ({ page }) => {
    const clienta = await clientaConSaldo(page, 100);
    const v = await crearVariante({ precio: 400, stock: 3 });
    const c = await cupon("CONSALDO", { valor: 50 });
    await llenarCarrito(page, [{ varianteId: v.varianteId, precio: 400 }]);
    const boton = await llenarCheckout(page, { email: clienta.email });
    await aplicarCupon(page, c.codigo);
    await expect(filaResumen(page, `Descuento (${c.codigo})`)).toContainText(`−${mxn(50)}`);
    await page.getByRole("checkbox", { name: /Usar mi saldo a favor/ }).check();
    await expect(filaResumen(page, "Saldo a favor aplicado")).toContainText(`−${mxn(100)}`);
    // 400 − 50 + 200 de envío − 100 de saldo.
    await expect(filaResumen(page, "A pagar hoy")).toContainText(mxn(450));
    await expect(page.getByText(`Total del pedido: ${mxn(550)}`, { exact: true })).toBeVisible();

    await boton.click();
    const numero = await numeroAlConfirmar(page);
    const [p] = await consultaPg<{ descuento: number; saldo: number; total: number; monto: number; cupon_id: string; cliente_id: string }>(
      `select p.descuento::float8 as descuento, p.saldo_aplicado::float8 as saldo, p.total::float8 as total,
              g.monto::float8 as monto, p.cupon_id, p.cliente_id
         from public.pedidos p join public.pagos g on g.pedido_id = p.id where p.numero = $1`,
      [numero],
    );
    expect(p).toEqual({ descuento: 50, saldo: 100, total: 550, monto: 450, cupon_id: c.id, cliente_id: clienta.clienteId });
    expect(await usosDe(c.id)).toBe(1);
    const [s] = await consultaPg<{ estado: string }>("select estado from public.saldos_a_favor where id = $1", [clienta.saldoId]);
    expect(s.estado).toBe("usado");

    const resumen = page.getByRole("main");
    await expect(resumen.getByText("Saldo a favor aplicado").first()).toBeVisible();
    await expect(resumen.getByText(`−${mxn(100)}`).first()).toBeVisible();
  });

  test("el saldo a favor cubre todo: el pedido de $0 queda pagado solo y «Mi pedido» lo dice (F3/6)", async ({ page }) => {
    const clienta = await clientaConSaldo(page, 1000);
    const v = await crearVariante({ precio: 300, stock: 3 });
    await llenarCarrito(page, [{ varianteId: v.varianteId, precio: 300 }]);
    const boton = await llenarCheckout(page, { email: clienta.email });
    await page.getByRole("checkbox", { name: /Usar mi saldo a favor/ }).check();
    await expect(filaResumen(page, "Saldo a favor aplicado")).toContainText(`−${mxn(500)}`);
    await expect(filaResumen(page, "A pagar hoy")).toContainText(mxn(0));
    if (await tiendaEncendida()) await expect(page.getByText("Al confirmar, apartamos tus piezas.", { exact: true })).toBeVisible();

    await boton.click();
    const numero = await numeroAlConfirmar(page);
    const [p] = await consultaPg<{ estado: string; saldo: number; total: number; monto: number; pago: string }>(
      `select p.estado::text as estado, p.saldo_aplicado::float8 as saldo, p.total::float8 as total,
              g.monto::float8 as monto, g.estado::text as pago
         from public.pedidos p join public.pagos g on g.pedido_id = p.id where p.numero = $1`,
      [numero],
    );
    expect(p).toEqual({ estado: "pagado", saldo: 500, total: 500, monto: 0, pago: "aprobado" });
    // Se tomó lo que costaba: le quedan $500 del mismo saldo, y la pieza ya salió del inventario.
    const [s] = await consultaPg<{ monto: number; estado: string }>(
      "select monto::float8 as monto, estado from public.saldos_a_favor where id = $1",
      [clienta.saldoId],
    );
    expect(s).toEqual({ monto: 500, estado: "disponible" });
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 2, stock_reservado: 0 });

    const sigue = page.getByRole("region", { name: "Lo que sigue" });
    await expect(sigue.getByText("Verificamos tu pago. Pronto preparamos tu pedido.", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Cómo va tu pedido" }).locator('li[aria-current="step"]'),
    ).toContainText("Pago verificado");
    await expect(page.getByRole("main").getByText("Saldo a favor aplicado").first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Completa tu transferencia" })).toHaveCount(0);
    await expect(page.getByText("CLABE", { exact: true })).toHaveCount(0);
    // En «Lo que sigue»: con la tienda encendida, la caja de «Mensajes con la tienda» trae su propio input de fotos.
    await expect(sigue.locator('input[type="file"]')).toHaveCount(0);
  });

  test("dos compras en el mismo navegador no se pisan: cada «Mi pedido» abre el suyo (F11/4)", async ({ page }) => {
    const v = await crearVariante({ precio: 280, stock: 4 });
    const numeros: string[] = [];
    for (const quien of ["primera", "segunda"]) {
      await llenarCarrito(page, [{ varianteId: v.varianteId, precio: 280 }]);
      const boton = await llenarCheckout(page, { email: correoSimulacion(quien) });
      await boton.click();
      numeros.push(await numeroAlConfirmar(page));
    }
    expect(new Set(numeros).size).toBe(2);
    // Una cookie por pedido, cada una en la ruta de su pedido.
    const cookies = (await page.context().cookies()).filter((c) => c.path.startsWith("/pedido/SK-"));
    expect(cookies.map((c) => c.path).sort()).toEqual(numeros.map((n) => `/pedido/${n}`).sort());
    for (const numero of [...numeros, ...[...numeros].reverse()]) {
      await ir(page, `/pedido/${numero}`);
      await expect(page.getByRole("heading", { level: 1, name: `Pedido #${numero}` })).toBeVisible();
      await expect(page.getByRole("link", { name: "Recuperar mi enlace" })).toHaveCount(0);
    }
  });

  test("el correo con el código no sale: la pantalla ofrece WhatsApp con el número de pedido (F12/4)", async ({ page }) => {
    // Una dirección que el proveedor de correo no acepta (Mailpit responde 400 y Resend 422; sin
    // proveedor, no sale): así el envío falla en cualquier pasada, como cuando Resend se cae.
    const email = `${MARCA}-sin..correo@saskesita.test`;
    const v = await crearVariante({ precio: 260, stock: 2 });
    const r = await crearPedidoComoTienda(payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }], { email }));
    expect(r.error).toBeNull();
    const numero = (r.data as { numero: string }).numero;
    const [{ whatsapp }] = await consultaPg<{ whatsapp: string | null }>(
      "select valor ->> 'whatsapp' as whatsapp from public.configuracion where clave = 'contacto'",
    );
    // Con la tienda encendida (TIENDA_ENCENDIDA=1) el contacto es el del proveedor de prueba, el número
    // de relleno: la pantalla no pinta un enlace muerto (src/lib/contacto.ts).
    const digitos = (whatsapp ?? "").replace(/\D/g, "");
    const conWhatsApp = digitos !== "" && digitos !== "527440000000";

    await ir(page, `/pedido/recuperar?numero=${numero}`);
    await expect(page.getByLabel("Número de pedido")).toHaveValue(numero);
    await page.getByLabel("Correo de tu pedido").fill(email);
    await page.getByRole("button", { name: "Enviarme un código" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Si los datos coinciden, te enviamos un código a tu correo." }),
    ).toBeVisible();

    // El código se emitió y la tienda anotó que su correo no salió.
    await expect
      .poll(
        async () =>
          (
            await consultaPg<{ fallido: boolean }>(
              `select c.envio_fallido_en is not null as fallido
                 from public.codigos_acceso c join public.pedidos p on p.id = c.pedido_id
                where p.numero = $1 and c.proposito = 'recuperar_enlace'`,
              [numero],
            )
          ).map((c) => c.fallido),
        { timeout: 20_000 },
      )
      .toEqual([true]);
    const wa = page.getByRole("link", { name: "Escríbenos por WhatsApp con tu número de pedido" });
    if (!conWhatsApp) return await expect(wa).toHaveCount(0);
    await expect(wa).toBeVisible();
    await expect(wa).toHaveAttribute(
      "href",
      `https://wa.me/${digitos}?text=${encodeURIComponent(`Hola, no me llega el código de mi pedido ${numero}.`)}`,
    );
    await expect(wa).toHaveAttribute("target", "_blank");
  });

  test("con 3 pedidos sin pagar del mismo correo, o del mismo teléfono, el cuarto no se crea y el checkout dice por qué (F14/5)", async ({
    page,
  }) => {
    const v = await crearVariante({ precio: 210, stock: 12 });
    const email = correoSimulacion("tope-correo");
    const telefono = telefonoPrueba();
    for (let i = 0; i < 3; i++) {
      const porCorreo = await crearPedidoComoTienda(payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }], { email }));
      expect(porCorreo.error).toBeNull();
      const porTelefono = await crearPedidoComoTienda({
        ...payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }], { email: correoSimulacion(`tope-tel${i}`) }),
        telefono,
      });
      expect(porTelefono.error).toBeNull();
    }
    const mensaje = "Tienes pedidos sin pagar. Termínalos o espera a que venzan antes de crear otro.";

    await llenarCarrito(page, [{ varianteId: v.varianteId, precio: 210 }]);
    await (await llenarCheckout(page, { email })).click();
    await expect(page.getByRole("alert").filter({ hasText: mensaje })).toBeVisible();
    await expect(page).toHaveURL(/\/checkout$/);
    expect(await pedidosDe(email)).toHaveLength(3);

    const otro = correoSimulacion("tope-correo-nuevo");
    await ir(page, "/checkout");
    await (await llenarCheckout(page, { email: otro, telefono })).click();
    await expect(page.getByRole("alert").filter({ hasText: mensaje })).toBeVisible();
    expect(await pedidosDe(otro)).toEqual([]);
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 12, stock_reservado: 6 });
  });

  test("una pieza que se despublica mientras la clienta llena el checkout: no hay pedido, sale del carrito y se dice por qué (F14/6)", async ({
    page,
  }) => {
    const sigue = await crearVariante({ precio: 200, stock: 3 });
    const se_va = await crearVariante({ precio: 300, stock: 3 });
    await llenarCarrito(page, [
      { varianteId: sigue.varianteId, precio: 200 },
      { varianteId: se_va.varianteId, precio: 300 },
    ]);
    const email = correoSimulacion("despublicada");
    const boton = await llenarCheckout(page, { email });
    await expect(page.getByText("Pieza de la simulación 2", { exact: true })).toBeVisible();

    // La dueña la pasa a inactivo en el panel mientras tanto.
    await consultaPg("update public.productos set estado = 'inactivo' where id = $1", [se_va.productoId]);
    await boton.click();
    await expect(page.getByRole("alert").filter({ hasText: "Uno de los productos ya no está disponible." })).toBeVisible();
    await expect(
      page.getByRole("status").filter({ hasText: "Pieza de la simulación 2 ya no está disponible y la quitamos de tu carrito." }),
    ).toBeVisible();
    await expect(page.getByText("Pieza de la simulación 2", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Pieza de la simulación 1", { exact: true })).toBeVisible();
    expect(await pedidosDe(email)).toEqual([]);
    expect(await inventarioDe(sigue.varianteId)).toEqual({ stock_actual: 3, stock_reservado: 0 });
    expect((await carritoGuardado(page))?.map((a) => a.varianteId)).toEqual([sigue.varianteId]);

    // Con lo que sigue a la venta, la compra sale.
    await expect(filaResumen(page, "A pagar hoy")).toContainText(mxn(400));
    await boton.click();
    const numero = await numeroAlConfirmar(page);
    const renglones = await consultaPg<{ variante_id: string }>(
      "select i.variante_id from public.pedido_items i join public.pedidos p on p.id = i.pedido_id where p.numero = $1",
      [numero],
    );
    expect(renglones).toEqual([{ variante_id: sigue.varianteId }]);
  });

  test("la clienta con sesión sube su comprobante desde «Mi cuenta» (F3/4)", async ({ page }) => {
    const clienta = await crearUsuario();
    await entrarPorPantalla(page, clienta.email, clienta.password);
    const v = await crearVariante({ precio: 640, stock: 3 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], { email: clienta.email, sb: clienta.sb });

    await ir(page, `/cuenta/pedidos/${p.numero}`);
    const sigue = page.getByRole("region", { name: "Lo que sigue" });
    await expect(sigue.getByRole("heading", { name: "Completa tu transferencia" })).toBeVisible();
    await sigue
      .locator('input[type="file"][aria-label="Subir comprobante"]')
      .setInputFiles({ name: "comprobante.png", mimeType: "image/png", buffer: PNG_1X1 });
    await expect(page.getByRole("status").filter({ hasText: "¡Comprobante recibido!" })).toBeVisible({ timeout: 30_000 });

    const filas = await consultaPg<{ archivo_url: string; estado_revision: string; origen: string; subido_por: string | null; acceso_id: string | null }>(
      "select archivo_url, estado_revision, origen, subido_por, acceso_id from public.comprobantes where pago_id = $1",
      [p.pagoId],
    );
    subidas.push(...filas.map((f) => f.archivo_url));
    expect(filas).toEqual([
      expect.objectContaining({ estado_revision: "en_revision", subido_por: clienta.userId, acceso_id: null }),
    ]);
    expect(filas[0].archivo_url).toMatch(new RegExp(`^pedidos/${p.id}/${p.pagoId}/[0-9a-f-]{36}\\.png$`));
    const [{ estado }] = await consultaPg<{ estado: string }>("select estado::text as estado from public.pedidos where id = $1", [p.id]);
    expect(estado).toBe("por_validar");

    await page.reload();
    await expect(sigue.getByRole("heading", { name: "Comprobante en revisión" })).toBeVisible();
    await expect(sigue.getByRole("button", { name: "Reemplazar el que subí" })).toBeVisible();
  });
});
