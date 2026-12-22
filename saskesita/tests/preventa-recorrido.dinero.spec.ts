/**
 * B7-bis T5 · Las preventas del lado de la clienta, de la pantalla a la base (área 4 de la matriz):
 *  - PV-03/4 · en el checkout, «Adelantar más» y «Pagar completo»: el pago de hoy y el saldo que
 *    quedan en la base son los que eligió.
 *  - PV-03/5 · el cupón no aplica con una preventa: si la pieza pasa a preventa mientras la clienta
 *    tiene su cupón, «Confirmar» lo dice y el pedido sale sin cupón.
 *  - PV-04/5 · el límite por persona («Puedes apartar hasta N…; ya tienes M.», con «Ajustar mi
 *    carrito») y «Esta preventa ya cerró» en el checkout.
 *  - PV-05/4 · «Mi pedido» de un mixto dice «Pedido mixto: se envía completo cuando llegue la
 *    preventa.».
 *  - PV-09/10 · en la gracia, «Lo que sigue» dice hasta cuándo liquidar o cancelar (y, con la pena,
 *    que pierde su anticipo).
 *  - PV-03/10 · un anticipo pagado de más se abona al saldo de la preventa desde «Mi pedido».
 *  - PV-10/2 · la clienta cancela su preventa: le toca todo lo que pagó (anticipo + envío), sin
 *    bono, a elegir reembolso o saldo a favor.
 *  - PV-12/3 · la oferta por un retraso de más de 90 días: reembolso o saldo a favor con el 10 %
 *    extra; al elegir, el renglón se cancela.
 * Proyecto `dinero` (en paralelo, sin sesión: la clienta entra por su enlace o por el checkout, cada
 * contexto con su IP, R14). También corre en la pasada con la tienda encendida (`TIENDA_ENCENDIDA=1`):
 * lo que cambia con ella se lee de la base. Todo lo sembrado lleva la MARCA.
 */
import "./helpers/setup-ws";
import type { BrowserContext, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { nuevoContexto } from "./helpers/acceso";
import { marcarCasillasLegales } from "./helpers/checkout";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { apartar, crearPreventaProducto, verificar } from "./helpers/fila";
import { conComprobante, consultaPg, rpcComoPersonal, rpcServidor } from "./helpers/pedido-confiable";
import { pedir, type PedidoCreado } from "./helpers/pedido-y-pago";
import { fijarRegla, terminosConL2, vencerSaldo } from "./helpers/preventas-bd";
import { propuestaRetraso } from "./helpers/reembolsos-e2e";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";
import { correoSimulacion, ir, llenarCheckout, mxn, numeroAlConfirmar } from "./helpers/simulacion";
import { fechaHoraCentro, masDias } from "../src/lib/plazos/formato";

const CLAVE_CARRITO = "saskesita_carrito_v1";
const PRECIO = 1000; // crearPreventaProducto: anticipo del 50 %
const ENVIO = 200; // Estafeta, asegurarConfig()

interface Articulo {
  varianteId: string;
  precio: number;
  preventa?: boolean;
  cantidad?: number;
}

/** El carrito guardado como lo deja «Agregar» (forma de `ArticuloCarrito`); el checkout lo pone al día. */
async function alCheckout(page: Page, articulos: Articulo[]): Promise<void> {
  const carrito = articulos.map((a, i) => ({
    varianteId: a.varianteId,
    slug: `${MARCA}-t5`,
    nombre: `Pieza T5 ${i + 1}`,
    categoria: "Figura",
    emoji: "🎎",
    varianteDesc: null,
    precio: a.precio,
    esPreventa: a.preventa ?? false,
    anticipoPct: a.preventa ? 50 : null,
    cantidad: a.cantidad ?? 1,
    stockMax: 50,
  }));
  await ir(page, "/checkout");
  await page.evaluate(([clave, valor]) => localStorage.setItem(clave, valor), [CLAVE_CARRITO, JSON.stringify(carrito)] as const);
  await ir(page, "/checkout");
}

/** El carrito guardado en el navegador. */
const carritoGuardado = (page: Page) =>
  page.evaluate((clave) => JSON.parse(localStorage.getItem(clave) ?? "[]"), CLAVE_CARRITO) as Promise<
    { varianteId: string; cantidad: number }[]
  >;

/** La alerta del formulario del checkout (Next pinta otra, vacía, para anunciar la ruta). */
const alerta = (page: Page, texto: string | RegExp) => page.getByRole("alert").filter({ hasText: texto });

const nombreDe = async (productoId: string) =>
  (await consultaPg<{ nombre: string }>("select nombre from public.productos where id = $1", [productoId]))[0].nombre;

/**
 * El código que el correo le habría llevado: cuando la pantalla ya lo pidió (su fila existe), se
 * pide otro por la RPC del servidor y ese es el vigente (como en mi-pedido.dinero.spec.ts).
 */
async function codigoFresco(pedidoId: string, proposito: string, pedirOtro: () => Promise<{ codigo: string }>) {
  await expect
    .poll(
      async () =>
        (
          await consultaPg<{ n: number }>(
            "select count(*)::int n from public.codigos_acceso where pedido_id = $1 and proposito = $2",
            [pedidoId, proposito],
          )
        )[0].n,
      { timeout: 15_000 },
    )
    .toBeGreaterThan(0);
  return (await pedirOtro()).codigo;
}

/** «Mi pedido» por el enlace privado, en un contexto sin sesión y con su IP. */
async function abrirMiPedido(contexto: BrowserContext, p: PedidoCreado): Promise<Page> {
  const page = await contexto.newPage();
  await page.goto(`/p/${p.respuesta.token as string}`);
  await expect(page).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
  return page;
}

test.describe("E2E · preventas del lado de la clienta (B7-bis T5, área 4)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");

  let jefa: UsuarioPrueba;
  test.beforeAll(async () => {
    test.setTimeout(120_000);
    await asegurarConfig();
    jefa = await crearAdmin();
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("«Adelantar más» y «Pagar completo»: el pago de hoy y el saldo cambian en la base (PV-03/4)", async ({ browser }) => {
    test.setTimeout(150_000);
    const pv = await crearPreventaProducto({ precio: PRECIO });
    for (const caso of [
      { nombre: "adelantar", anticipo: 700 },
      { nombre: "completo", anticipo: PRECIO },
    ]) {
      const contexto = await nuevoContexto(browser);
      try {
        const page = await contexto.newPage();
        await alCheckout(page, [{ varianteId: pv.varianteId, precio: PRECIO, preventa: true }]);
        const campo = page.getByLabel(/^Anticipo de hoy/);
        await expect(campo).toHaveValue("500");
        // Con una preventa en el carrito el cupón no se ofrece (T&C 3.7).
        await expect(page.getByLabel("¿Tienes un cupón?")).toHaveCount(0);
        if (caso.nombre === "completo") {
          await page.getByRole("button", { name: "Pagar completo" }).click();
        } else {
          await campo.fill(String(caso.anticipo));
          await campo.blur();
        }
        await expect(campo).toHaveValue(String(caso.anticipo));
        await expect(page.getByText("A pagar hoy").locator("xpath=..")).toContainText(mxn(caso.anticipo + ENVIO));

        const email = correoSimulacion(`t5-anticipo-${caso.nombre}`);
        const confirmar = await llenarCheckout(page, { email });
        await confirmar.click();
        const numero = await numeroAlConfirmar(page);

        const [pedido] = await consultaPg<{ total: number; anticipo: number; saldo: number; pagos: number[] }>(
          `select pe.total::float8 as total, i.anticipo_monto::float8 as anticipo, i.saldo_monto::float8 as saldo,
                  array(select g.monto::float8 from public.pagos g where g.pedido_id = pe.id order by g.creado_en) as pagos
             from public.pedidos pe join public.pedido_items i on i.pedido_id = pe.id
            where pe.numero = $1`,
          [numero],
        );
        expect(pedido, caso.nombre).toEqual({
          total: PRECIO + ENVIO,
          anticipo: caso.anticipo,
          saldo: PRECIO - caso.anticipo,
          // Hoy paga lo que eligió de anticipo y el envío; el saldo se cobra cuando llegue.
          pagos: [caso.anticipo + ENVIO],
        });
      } finally {
        await contexto.close();
      }
    }
  });

  test("el cupón no aplica con una preventa: si la pieza pasa a preventa, «Confirmar» lo dice y el pedido sale sin cupón (PV-03/5)", async ({
    browser,
  }) => {
    test.setTimeout(150_000);
    const v = await crearVariante({ precio: 500, stock: 5 });
    const codigo = `${MARCA}-T5PV`.toUpperCase();
    const [cupon] = await consultaPg<{ id: string }>(
      `insert into public.cupones (codigo, tipo, valor, activo, minimo_compra, usos_maximos, usos_actuales)
       values ($1, 'monto', 50, true, 0, null, 0) returning id`,
      [codigo],
    );
    const email = correoSimulacion("t5-cupon");
    const contexto = await nuevoContexto(browser);
    try {
      const page = await contexto.newPage();
      await alCheckout(page, [{ varianteId: v.varianteId, precio: 500 }]);
      await page.getByLabel("¿Tienes un cupón?").fill(codigo);
      await page.getByRole("button", { name: "Aplicar", exact: true }).click();
      await expect(page.getByText(`Cupón ${codigo} aplicado`)).toBeVisible();

      // Mientras la clienta llena sus datos, la dueña la convierte en preventa.
      await consultaPg(
        `update public.productos set es_preventa = true, anticipo_pct = 50,
                fecha_estimada_llegada = (now() at time zone 'America/Mexico_City')::date + 60
          where id = $1`,
        [v.productoId],
      );
      const confirmar = await llenarCheckout(page, { email });
      await confirmar.click();
      await expect(alerta(page, "cupones")).toContainText("Los cupones no aplican a pedidos con preventa.");
      expect(await consultaPg("select 1 from public.pedidos where email = $1", [email]), "no se creó nada").toHaveLength(0);

      // El carrito se puso al día: ya es preventa, con su anticipo, y el cupón ya no está.
      await expect(page.getByLabel(/^Anticipo de hoy/)).toHaveValue("250");
      await expect(page.getByText(`Cupón ${codigo} aplicado`)).toHaveCount(0);
      await expect(page.getByLabel("¿Tienes un cupón?")).toHaveCount(0);
      await expect(page.getByText(/^Descuento/)).toHaveCount(0);

      await marcarCasillasLegales(page);
      await page.getByRole("button", { name: "Confirmar pedido" }).click();
      const numero = await numeroAlConfirmar(page);
      const [pedido] = await consultaPg<{ cupon: string | null; descuento: number; preventa: boolean; pago: number }>(
        `select pe.cupon_id as cupon, pe.descuento::float8 as descuento, bool_and(i.es_preventa) as preventa,
                (select g.monto::float8 from public.pagos g where g.pedido_id = pe.id) as pago
           from public.pedidos pe join public.pedido_items i on i.pedido_id = pe.id
          where pe.numero = $1 group by pe.id`,
        [numero],
      );
      expect(pedido).toEqual({ cupon: null, descuento: 0, preventa: true, pago: 250 + ENVIO });
      const [{ usos }] = await consultaPg<{ usos: number }>("select usos_actuales as usos from public.cupones where id = $1", [
        cupon.id,
      ]);
      expect(usos, "el cupón no se gastó").toBe(0);
    } finally {
      await contexto.close();
    }
  });

  test("el límite por persona y una preventa cerrada, en el checkout (PV-04/5)", async ({ browser }) => {
    test.setTimeout(150_000);
    const conLimite = await crearPreventaProducto({ precio: PRECIO, limite: 3 });
    const email = correoSimulacion("t5-limite");
    await apartar(conLimite.varianteId, 1, { email }); // ya tiene 1 de este producto
    const nombre = await nombreDe(conLimite.productoId);

    const contexto = await nuevoContexto(browser);
    try {
      const page = await contexto.newPage();
      await alCheckout(page, [{ varianteId: conLimite.varianteId, precio: PRECIO, preventa: true, cantidad: 3 }]);
      const confirmar = await llenarCheckout(page, { email });
      await confirmar.click();
      const limite = alerta(page, "Puedes apartar hasta");
      await expect(limite).toContainText(`Puedes apartar hasta 3 piezas de este producto (${nombre}); ya tienes 1.`);
      await limite.getByRole("button", { name: "Ajustar mi carrito a 2" }).click();
      await expect.poll(async () => (await carritoGuardado(page)).map((a) => a.cantidad)).toEqual([2]);
      await marcarCasillasLegales(page);
      await page.getByRole("button", { name: "Confirmar pedido" }).click();
      const numero = await numeroAlConfirmar(page);
      const [{ cantidad }] = await consultaPg<{ cantidad: number }>(
        "select i.cantidad from public.pedido_items i join public.pedidos pe on pe.id = i.pedido_id where pe.numero = $1",
        [numero],
      );
      expect(cantidad).toBe(2);
    } finally {
      await contexto.close();
    }

    const cerrada = await crearPreventaProducto({ precio: PRECIO, cierreEn: new Date(Date.now() - 3_600_000).toISOString() });
    const nombreCerrada = await nombreDe(cerrada.productoId);
    const otro = await nuevoContexto(browser);
    try {
      const page = await otro.newPage();
      await alCheckout(page, [{ varianteId: cerrada.varianteId, precio: PRECIO, preventa: true }]);
      const emailCerrada = correoSimulacion("t5-cerrada");
      const confirmar = await llenarCheckout(page, { email: emailCerrada });
      await confirmar.click();
      const aviso = alerta(page, "ya cerró");
      await expect(aviso).toContainText(`Esta preventa ya cerró (${nombreCerrada}).`);
      expect(await consultaPg("select 1 from public.pedidos where email = $1", [emailCerrada])).toHaveLength(0);
      await aviso.getByRole("button", { name: "Quitar esta preventa de mi carrito" }).click();
      await expect.poll(async () => (await carritoGuardado(page)).length).toBe(0);
    } finally {
      await otro.close();
    }
  });

  test("«Mi pedido» de un mixto dice que se envía completo cuando llegue la preventa (PV-05/4)", async ({ browser }) => {
    test.setTimeout(90_000);
    const existencia = await crearVariante({ precio: 300, stock: 3 });
    const pv = await crearPreventaProducto({ precio: PRECIO });
    const mixto = await pedir([
      { variante_id: existencia.varianteId, cantidad: 1 },
      { variante_id: pv.varianteId, cantidad: 1 },
    ]);
    const solo = await pedir([{ variante_id: pv.varianteId, cantidad: 1 }]);
    const NOTA = "Pedido mixto: se envía completo cuando llegue la preventa.";

    const contexto = await nuevoContexto(browser);
    try {
      const page = await abrirMiPedido(contexto, mixto);
      await expect(page.getByRole("main").getByText(NOTA, { exact: true })).toBeVisible();
      const otra = await abrirMiPedido(contexto, solo);
      await expect(otra.getByRole("main").getByRole("heading", { name: `Pedido #${solo.numero}` })).toBeVisible();
      await expect(otra.getByText(NOTA)).toHaveCount(0);
    } finally {
      await contexto.close();
    }
  });

  test("en la gracia, «Lo que sigue» dice hasta cuándo liquidar o cancelar, y con la pena que pierde su anticipo (PV-09/10)", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const l2 = await terminosConL2(true);
    const enGracia = async (regla: "retener" | "saldo_a_favor") => {
      const pv = await crearPreventaProducto({ precio: PRECIO, stock: 1 });
      const p = await apartar(pv.varianteId);
      await verificar(jefa, p);
      const r = await rpcComoPersonal(jefa, "registrar_llegada", { p_pedido_id: p.id, p_item_ids: null });
      expect(r.error, r.error?.message).toBeNull();
      const [g] = await consultaPg<{ id: string }>(
        "select id from public.pagos where pedido_id = $1 and concepto = 'saldo' order by creado_en desc limit 1",
        [p.id],
      );
      const plazo = await rpcComoPersonal(jefa, "iniciar_plazo_liquidacion", { p_pago_id: g.id });
      expect(plazo.error, plazo.error?.message).toBeNull();
      await fijarRegla(p.id, { regla, acepto: regla === "retener", version: regla === "retener" ? l2 : null });
      await vencerSaldo(g.id, 1); // su plazo venció anoche: está en sus 3 días de gracia
      const [{ vence }] = await consultaPg<{ vence: Date }>("select vence_en as vence from public.pagos where id = $1", [g.id]);
      return { p, finGracia: fechaHoraCentro(masDias(vence.toISOString(), 3)) };
    };
    const conPena = await enGracia("retener");
    const sinPena = await enGracia("saldo_a_favor");

    const contexto = await nuevoContexto(browser);
    try {
      for (const [caso, texto] of [
        [conPena, `Tu plazo venció; liquida o cancela antes del ${conPena.finGracia}, o pierdes tu anticipo.`],
        [sinPena, `Tu plazo venció; liquida o cancela antes del ${sinPena.finGracia}.`],
      ] as const) {
        const page = await abrirMiPedido(contexto, caso.p);
        const sigue = page.getByRole("region", { name: "Lo que sigue" });
        await expect(sigue.getByText(texto, { exact: true })).toBeVisible();
      }
    } finally {
      await contexto.close();
    }
  });

  test("un anticipo pagado de más se abona al saldo de la preventa desde «Mi pedido» (PV-03/10)", async ({ browser }) => {
    test.setTimeout(120_000);
    const pv = await crearPreventaProducto({ precio: PRECIO });
    const p = await apartar(pv.varianteId);
    const comprobante = await conComprobante(p.pagoId);
    const [{ monto }] = await consultaPg<{ monto: number }>("select monto::float8 as monto from public.pagos where id = $1", [p.pagoId]);
    // Le transfirió $100 de más a la tienda.
    const r = await jefa.sb.rpc("aprobar_revision", {
      p_pago_id: p.pagoId,
      p_comprobante_ids: [comprobante],
      p_monto_recibido: monto + 100,
      p_referencia: `${MARCA}-T5-EXCEDENTE`,
    });
    expect(r.error, r.error?.message).toBeNull();
    const [exc] = await consultaPg<{ id: string; opciones: string[] }>(
      "select id, opciones::text[] as opciones from public.compensaciones where pedido_id = $1 and causa = 'excedente'",
      [p.id],
    );
    expect(exc.opciones).toContain("abonar_saldo");

    const contexto = await nuevoContexto(browser);
    try {
      const page = await abrirMiPedido(contexto, p);
      const principal = page.getByRole("main");
      const tarjeta = principal.getByRole("heading", { name: "Tienes $100.00 a tu favor por un pago de más" });
      await expect(tarjeta).toBeVisible();
      await principal.getByRole("radio", { name: "Abonarlo al saldo de mi preventa" }).check();
      await principal.getByRole("button", { name: "Continuar" }).click();
      // Por el enlace, abonarlo pide el código del correo.
      await expect(principal.getByLabel("Código de 6 dígitos")).toBeVisible();
      const codigo = await codigoFresco(p.id, "confirmar_compensacion", () =>
        rpcServidor("solicitar_codigo_confirmacion", {
          p_numero: p.numero,
          p_token: p.respuesta.token,
          p_auth_uid: null,
          p_compensacion_id: exc.id,
          p_opcion: "abonar_saldo",
          p_clabe: null,
        }),
      );
      await principal.getByLabel("Código de 6 dígitos").fill(codigo);
      await principal.getByRole("button", { name: "Confirmar", exact: true }).click();
      await expect(tarjeta).toHaveCount(0, { timeout: 15_000 });

      const [comp] = await consultaPg<{ estado: string; opcion: string }>(
        "select estado::text as estado, opcion_elegida::text as opcion from public.compensaciones where id = $1",
        [exc.id],
      );
      expect(comp).toEqual({ estado: "sin_efecto", opcion: "abonar_saldo" });
      const [item] = await consultaPg<{ anticipo: number; saldo: number }>(
        "select anticipo_monto::float8 as anticipo, saldo_monto::float8 as saldo from public.pedido_items where pedido_id = $1",
        [p.id],
      );
      // El anticipo sube lo que pagó de más y el saldo que pagará al llegar baja lo mismo.
      expect(item).toEqual({ anticipo: 600, saldo: 400 });
    } finally {
      await contexto.close();
    }
  });

  test("la clienta cancela su preventa: le toca anticipo + envío, sin bono, a elegir reembolso o saldo a favor (PV-10/2)", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const pv = await crearPreventaProducto({ precio: PRECIO });
    const p = await apartar(pv.varianteId);
    await verificar(jefa, p);
    const [pagado] = await consultaPg<{ anticipo: number; envio: number; aprobado: number }>(
      `select (select sum(i.anticipo_monto) from public.pedido_items i where i.pedido_id = pe.id)::float8 as anticipo,
              pe.envio_costo::float8 as envio,
              (select sum(coalesce(g.monto_recibido, g.monto)) from public.pagos g
                where g.pedido_id = pe.id and g.estado = 'aprobado')::float8 as aprobado
         from public.pedidos pe where pe.id = $1`,
      [p.id],
    );
    expect(pagado).toEqual({ anticipo: 500, envio: ENVIO, aprobado: 500 + ENVIO });

    const contexto = await nuevoContexto(browser);
    try {
      const page = await abrirMiPedido(contexto, p);
      const principal = page.getByRole("main");
      await principal.getByRole("button", { name: "Cancelar mi compra" }).click();
      await expect(principal.getByLabel("Código de 6 dígitos")).toBeVisible();
      const codigo = await codigoFresco(p.id, "cancelar_compra", () =>
        rpcServidor("solicitar_codigo_cancelacion", { p_numero: p.numero, p_token: p.respuesta.token, p_auth_uid: null }),
      );
      await principal.getByLabel("Código de 6 dígitos").fill(codigo);
      await principal.getByRole("button", { name: "Confirmar la cancelación" }).click();
      await expect(principal.locator('[aria-current="step"]')).toContainText("Cancelado", { timeout: 15_000 });

      // L1: todo lo que pagó (el anticipo y el envío), sin el 10 % (eso es solo del proveedor o del retraso).
      const total = pagado.anticipo + pagado.envio;
      await expect(principal.getByRole("heading", { name: `Tienes ${mxn(total)} a tu favor por tu cancelación` })).toBeVisible();
      await expect(principal.getByRole("radio", { name: "Reembolso a mi cuenta bancaria" })).toBeVisible();
      await expect(principal.getByRole("radio", { name: "Saldo a favor en la tienda", exact: true })).toBeVisible();
      await expect(principal.getByText(/% extra/)).toHaveCount(0);
      const comps = await consultaPg<{ causa: string; monto: number; bono: number; opciones: string[]; estado: string }>(
        `select causa, (monto_de_pago + monto_de_saldo)::float8 as monto, bono_pct::float8 as bono,
                opciones::text[] as opciones, estado::text as estado
           from public.compensaciones where pedido_id = $1`,
        [p.id],
      );
      expect(comps).toEqual([
        { causa: "revocacion", monto: total, bono: 0, opciones: ["reembolso", "credito"], estado: "esperando_eleccion" },
      ]);
    } finally {
      await contexto.close();
    }
  });

  test("la oferta por un retraso: reembolso o saldo a favor con el 10 % extra; al elegir, el renglón se cancela (PV-12/3)", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const { p, compensacionId } = await propuestaRetraso(jefa);
    const ofrecer = await jefa.sb.rpc("confirmar_ofertas_retraso", { p_ids: [compensacionId] });
    expect(ofrecer.error, ofrecer.error?.message).toBeNull();
    // El 10 % extra, como lo deja _crear_compensacion con el bono activo en la configuración (que es
    // global: aquí se pone en esta oferta y no se toca la configuración de las demás pruebas).
    await consultaPg("update public.compensaciones set bono_pct = 10 where id = $1", [compensacionId]);
    const [oferta] = await consultaPg<{ monto: number; anticipo: number }>(
      `select (c.monto_de_pago + c.monto_de_saldo)::float8 as monto,
              (select sum(i.anticipo_monto) from public.pedido_items i where i.pedido_id = c.pedido_id)::float8 as anticipo
         from public.compensaciones c where c.id = $1`,
      [compensacionId],
    );
    // El extra va sobre lo que pagó por la pieza, nunca sobre el envío (preventa-bono.encendido).
    const conBono = oferta.monto + oferta.anticipo * 0.1;

    const contexto = await nuevoContexto(browser);
    try {
      const page = await abrirMiPedido(contexto, p);
      const principal = page.getByRole("main");
      await expect(
        principal.getByRole("heading", { name: `Tienes ${mxn(oferta.monto)} a tu favor por el retraso de tu preventa` }),
      ).toBeVisible();
      await expect(principal.getByRole("radio", { name: "Reembolso a mi cuenta bancaria" })).toBeVisible();
      await expect(principal.getByRole("radio", { name: "Prefiero esperar" })).toBeVisible();
      await principal.getByRole("radio", { name: "Saldo a favor en la tienda (con 10 % extra)" }).check();
      await principal.getByRole("button", { name: "Continuar" }).click();
      await expect(principal.getByLabel("Código de 6 dígitos")).toBeVisible();
      const codigo = await codigoFresco(p.id, "confirmar_compensacion", () =>
        rpcServidor("solicitar_codigo_confirmacion", {
          p_numero: p.numero,
          p_token: p.respuesta.token,
          p_auth_uid: null,
          p_compensacion_id: compensacionId,
          p_opcion: "credito",
          p_clabe: null,
        }),
      );
      await principal.getByLabel("Código de 6 dígitos").fill(codigo);
      await principal.getByRole("button", { name: "Confirmar", exact: true }).click();
      // Invitada: el saldo a favor la espera hasta que cree su cuenta, ya con el 10 %.
      await expect(principal.getByRole("heading", { name: `Tienes ${mxn(conBono)} de saldo a favor` })).toBeVisible({
        timeout: 15_000,
      });

      const [comp] = await consultaPg<{ estado: string; credito: number }>(
        "select estado::text as estado, monto_credito::float8 as credito from public.compensaciones where id = $1",
        [compensacionId],
      );
      expect(comp).toEqual({ estado: "credito_pendiente_cuenta", credito: conBono });
      const [pedido] = await consultaPg<{ estado: string; renglones: { causa: string | null; cancelado: boolean }[] }>(
        `select pe.estado::text as estado,
                jsonb_agg(jsonb_build_object('causa', i.cancelacion_causa, 'cancelado', i.cancelado_en is not null)) as renglones
           from public.pedidos pe join public.pedido_items i on i.pedido_id = pe.id
          where pe.id = $1 group by pe.id`,
        [p.id],
      );
      expect(pedido).toEqual({ estado: "cancelado", renglones: [{ causa: "retraso", cancelado: true }] });
    } finally {
      await contexto.close();
    }
  });
});
