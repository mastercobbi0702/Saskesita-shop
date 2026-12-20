/**
 * B7 T4 · Un mes simulado en la base, con las invariantes revisadas cada día (Postventa 7,
 * Faltantes 2 y 9). La prueba de carga (carga-negocio.test.ts) no llega al envío, la
 * entrega, la cancelación de la clienta, las devoluciones, las compensaciones ni los puntos:
 * aquí sí, durante 30 días seguidos y sin atajos de SQL en lo que hace la gente.
 *
 * - Datos: 30 clientas con cuenta, invitadas con su correo, 40 productos de contado y de
 *   preventa y dos cupones. La configuración de la tienda va encendida (`encenderTienda`); el
 *   activar real no hace falta: todo corre con service role, como la tienda web, o con la
 *   sesión de la administradora o de la clienta.
 * - Cada día, con la semilla (`SEMILLA`, 1 por omisión), acciones al azar: pedidos por
 *   transferencia y contra entrega, con cupón, saldo a favor o puntos canjeados; comprobantes
 *   aprobados (a veces con dinero de más) y rechazados (también por monto incompleto); la marca
 *   «me escribió»; envíos y entregas; cancelaciones de la clienta y de la tienda con sus causas
 *   cerradas (también con el paquete en camino y su regreso); devoluciones con y sin descuento
 *   por daño; elecciones de compensación y transferencias; llegadas de preventa, «Ya le avisé»,
 *   liquidaciones, plazos nuevos y la cancelación del proveedor; reabastos y saldos que vencen.
 * - Al cerrar el día la tienda avisa a las que ya tienen su preventa lista y pasa el reloj
 *   (`pasarUnDia`): los plazos de pago y de compensación de lo de esta corrida se recorren un
 *   día, salen los avisos de los saldos por vencer (A.3) y corren, en orden, los procesos del cron.
 * - Luego, las invariantes (`invariantesDelDia`): todas deben dar cero. Si una falla, el mensaje
 *   trae la semilla y el día para reproducirla.
 *
 * Se ejecuta SOLO con `PRUEBA_SIMULACION=1`, sola (cambia la configuración global):
 *   PRUEBA_SIMULACION=1 SEMILLA=2 npx vitest run --project integracion tests/integracion/simulacion-mes.test.ts
 */
/* eslint-disable no-console -- el resumen del mes (flujos, errores de negocio y el balance del
   dinero) es parte del valor de esta prueba. */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { crearPedidoComoTienda } from "../helpers/crear-pedido";
import { apagarTienda, encenderTienda } from "../helpers/encendido";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { conComprobante, consultaPg } from "../helpers/pedido-confiable";
import { fijarRegla, terminosConL2 } from "../helpers/preventas-bd";
import { asegurarConfig, crearVariante, limpiarTodo, payloadPedido } from "../helpers/siembra";
import {
  ahoraEnLaBase,
  azar,
  balanceDinero,
  CLABES_PRUEBA,
  codigoDeError,
  esCodigoDeNegocio,
  hoyEnLaBase,
  invariantesDelDia,
  pasarUnDia,
  type Respuesta,
} from "../helpers/simulacion-bd";

const ACTIVA = credencialesPresentes() && process.env.PRUEBA_SIMULACION === "1";
const SEMILLA = Number(process.env.SEMILLA ?? "1");
/**
 * Las semillas de la aceptación (B7 T4): con ellas el mes TIENE que ejercitar cada flujo, para que
 * un cambio de pesos no deje la simulación sin dientes. Con otra semilla un mes al azar puede no
 * llegar a alguno (p. ej. ningún saldo vencido antes del día 30): se avisa en la salida y las
 * invariantes, que son la prueba, siguen igual de estrictas.
 */
const SEMILLAS_DE_REFERENCIA = [1, 2, 3];
const DIAS = 30;
const N_CLIENTAS = 30;
const N_CONTADO = 28;
const N_PREVENTA = 12;
const PATRON = `${MARCA}-%`;
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
const PUNTO = "Zócalo de Acapulco";

describe.skipIf(!ACTIVA)(`Simulación · un mes en la base (semilla ${SEMILLA})`, () => {
  const r = azar(SEMILLA);
  let jefa: UsuarioPrueba;
  const clientas: UsuarioPrueba[] = [];
  /** cliente_id → la clienta con su sesión. */
  const porCliente = new Map<string, UsuarioPrueba>();
  /** numero → token del enlace del checkout (las invitadas lo necesitan para pedir sus códigos). */
  const tokens = new Map<string, string>();
  const contado: string[] = [];
  const preventa: string[] = [];
  /** Día en que llega el embarque de cada preventa (todas las piezas que esperan). */
  const embarque = new Map<string, number>();
  const variantes: string[] = [];
  const cupones = [`${MARCA}-SIM10`, `${MARCA}-SIM100`];
  /** Pedidos que la tienda canceló con el paquete de regreso: falta registrar que volvió. */
  const porVolver: string[] = [];
  /** Saldo de preventa → ¿la clienta lo va a pagar? (se decide la primera vez que se ve). */
  const pagaraSaldo = new Map<string, boolean>();
  const conPlazoNuevo = new Set<string>();
  let desde: Date;
  /** Versión de Términos de prueba con la pena L2 (fija, nunca la vigente). */
  let l2: string;
  let nInvitada = 0;
  let nRef = 0;

  /** Éxitos por flujo, errores de negocio por código y lo raro (errores que no son de negocio). */
  const hechos: Record<string, number> = {};
  const negocio: Record<string, number> = {};
  const raros: string[] = [];
  let dia = 0;

  const hecho = (k: string) => (hechos[k] = (hechos[k] ?? 0) + 1);
  /** Anota el resultado de una llamada: true si salió bien. */
  function resultado(flujo: string, res: Respuesta): boolean {
    const e = codigoDeError(res);
    if (!e) {
      hecho(flujo);
      return true;
    }
    if (esCodigoDeNegocio(e)) {
      const k = `${flujo}: ${e.split(/[\s:]/)[0]}`;
      negocio[k] = (negocio[k] ?? 0) + 1;
    } else {
      raros.push(`día ${dia} · ${flujo}: ${e}`);
    }
    return false;
  }

  const q = consultaPg;
  const nota = (texto: string) => `${texto} (simulación, día ${dia})`;

  beforeAll(async () => {
    await asegurarConfig();
    await encenderTienda({ revalidar: async () => undefined });
    desde = new Date((await ahoraEnLaBase()).getTime() - 60_000);
    jefa = await crearAdmin();
    l2 = await terminosConL2(true);
    for (let i = 0; i < N_CLIENTAS; i++) {
      const c = await crearUsuario();
      clientas.push(c);
      porCliente.set(c.clienteId!, c);
    }
    for (let i = 0; i < N_CONTADO; i++) {
      const v = await crearVariante({ precio: r.entero(3, 40) * 50, stock: r.elegir([1, 2, 3, 5, 8, 12]) });
      contado.push(v.varianteId);
    }
    for (let i = 0; i < N_PREVENTA; i++) {
      const v = await crearVariante({
        precio: r.entero(6, 40) * 50,
        stock: 0,
        esPreventa: true,
        anticipoPct: r.elegir([30, 50, 50, 100]),
      });
      preventa.push(v.varianteId);
      embarque.set(v.varianteId, r.entero(2, 10));
    }
    variantes.push(...contado, ...preventa);
    const { error } = await admin()
      .from("cupones")
      .insert([
        { codigo: cupones[0], tipo: "porcentaje", valor: 10, activo: true, usos_maximos: 100000, minimo_compra: 0 },
        { codigo: cupones[1], tipo: "monto", valor: 100, activo: true, usos_maximos: 100000, minimo_compra: 300 },
      ]);
    if (error) throw new Error(`cupones: ${error.message}`);
  }, 300_000);

  afterAll(async () => {
    await apagarTienda({ revalidar: async () => undefined });
    await limpiarTodo();
  }, 300_000);

  // ── Lectores de candidatos (siempre en el mismo orden: la semilla los reproduce) ──

  const pedidosEn = (estados: string[], extra = "") =>
    q<{ id: string; numero: string; cliente_id: string | null; metodo_pago: string }>(
      `select p.id, p.numero, p.cliente_id, p.metodo_pago::text as metodo_pago
         from public.pedidos p
        where p.email like $1 and p.estado::text = any ($2) ${extra}
        order by p.numero`,
      [PATRON, estados],
    );

  /** Pedidos de preventa que ya llegaron: su plazo para liquidar corre y lo resuelve vencer_anticipos_preventa. */
  const SIN_PREVENTA_LISTA = "and not (p.estado = 'preventa_anticipo' and p.preventa_lista_en is not null)";

  /** La clienta (con sesión) o la invitada (con su token y un código): cómo identificarse. */
  async function identidad(p: { numero: string; cliente_id: string | null }) {
    const clienta = p.cliente_id ? porCliente.get(p.cliente_id) : undefined;
    if (clienta) return { p_token: null, p_auth_uid: clienta.userId, p_codigo: null as string | null };
    const token = tokens.get(p.numero) ?? null;
    const k = await admin().rpc("solicitar_codigo_cancelacion", { p_numero: p.numero, p_token: token, p_auth_uid: null });
    if (!resultado("codigo_invitada", k)) return null;
    return { p_token: token, p_auth_uid: null, p_codigo: (k.data as { codigo: string }).codigo };
  }

  // ── Las acciones ──

  async function comprar(): Promise<boolean> {
    const conCuenta = r.probabilidad(0.65);
    const clienta = conCuenta ? r.elegir(clientas) : null;
    const n = r.entero(1, 3);
    const elegidas = new Set<string>();
    for (let i = 0; i < n; i++) {
      elegidas.add(r.probabilidad(0.25) ? r.elegir(preventa) : r.elegir(contado));
    }
    const items = [...elegidas].map((id) => ({ variante_id: id, cantidad: r.entero(1, 2) }));
    const conPreventa = items.some((it) => preventa.includes(it.variante_id));
    const metodo = !conPreventa && r.probabilidad(0.35) ? "contra_entrega" : "transferencia_manual";
    let usarSaldo = false;
    if (clienta) {
      const [pts] = await q<{ puntos: number }>(
        "select coalesce((select puntos from public.cuenta_puntos where cliente_id = $1), 0)::int as puntos",
        [clienta.clienteId],
      );
      if (pts.puntos >= 10 && r.probabilidad(0.5)) {
        const canje = await clienta.sb.rpc("canjear_puntos", { p_puntos: r.entero(10, pts.puntos) });
        if (resultado("canje_puntos", canje)) usarSaldo = true;
      }
      const [s] = await q<{ n: number }>(
        `select count(*)::int as n from public.saldos_a_favor
          where cliente_id = $1 and estado = 'disponible' and monto > 0
            and (expira_en is null or expira_en >= (now() at time zone 'America/Mexico_City')::date)`,
        [clienta.clienteId],
      );
      if (s.n > 0 && r.probabilidad(0.6)) usarSaldo = true;
    }
    const cupon = !conPreventa && r.probabilidad(0.25) ? r.elegir(cupones) : null;
    const payload: Record<string, unknown> = {
      ...payloadPedido(items, {
        metodo,
        email: clienta?.email ?? `${MARCA}-sim-inv${nInvitada++}@saskesita.test`,
        usarSaldo,
      }),
      auth_uid: clienta?.userId ?? null,
      ...(cupon ? { cupon } : {}),
    };
    if (metodo === "contra_entrega") {
      (payload.direccion as Record<string, unknown>).punto_entrega = PUNTO;
    }
    const res = await crearPedidoComoTienda(payload);
    if (!resultado(conPreventa ? "compra_preventa" : `compra_${metodo}`, res)) return true;
    const d = res.data as { numero: string; token: string };
    tokens.set(d.numero, d.token);
    if (conPreventa && r.probabilidad(0.5)) {
      // La mitad de las preventas, como si la tienda tuviera la regla «retener» con Términos que
      // traen la pena L2 y la clienta la aceptó: así también se ejercitan la pena y su reversa.
      const [p] = await q<{ id: string }>("select id from public.pedidos where numero = $1", [d.numero]);
      await fijarRegla(p.id, { regla: "retener", acepto: true, version: l2 });
      hecho("preventa_con_pena");
    }
    if (cupon) hecho("compra_con_cupon");
    if (usarSaldo) {
      const [p] = await q<{ s: number }>("select saldo_aplicado::float8 as s from public.pedidos where numero = $1", [
        d.numero,
      ]);
      if (p.s > 0) hecho("compra_con_saldo");
    }
    return true;
  }

  /** Pagos de transferencia esperando comprobante (inicial o el saldo de la preventa con plazo). */
  const pagosPorRevisar = (extra = "") =>
    q<{ id: string; monto: number; concepto: string; pedido_id: string }>(
      `select g.id, g.monto::float8 as monto, g.concepto, g.pedido_id
         from public.pagos g join public.pedidos p on p.id = g.pedido_id
        where p.email like $1 and g.tipo = 'transferencia_manual' and g.estado = 'pendiente'
          and g.cerrado_en is null and g.monto > 0 and g.vence_en is not null
          and g.concepto in ('completo', 'anticipo', 'saldo')
          and p.estado in ('pendiente_pago', 'preventa_anticipo')
          and not exists (select 1 from public.comprobantes c
                           where c.pago_id = g.id and c.estado_revision = 'en_revision')
          ${extra}
        order by p.numero, g.creado_en`,
      [PATRON],
    );

  async function rechazar(pagoId: string, tipo: "otro" | "monto_incompleto", faltante: number | null) {
    const comp = await conComprobante(pagoId);
    return jefa.sb.rpc("rechazar_revision", {
      p_pago_id: pagoId,
      p_comprobante_ids: [comp],
      p_motivo: tipo === "otro" ? "No se lee el comprobante" : "Llegó solo una parte del monto",
      p_tipo: tipo,
      p_faltante: faltante,
    });
  }

  async function revisar(): Promise<boolean> {
    // La mitad de las clientas nunca liquidan su preventa: su saldo vence (A.3, la pena o el saldo
    // a favor) y a veces la tienda le da un plazo nuevo.
    const pagos = (await pagosPorRevisar()).filter((g) => {
      if (g.concepto !== "saldo") return true;
      if (!pagaraSaldo.has(g.id)) pagaraSaldo.set(g.id, r.probabilidad(0.5));
      return pagaraSaldo.get(g.id);
    });
    if (!pagos.length) return false;
    const g = r.elegir(pagos);
    const x = r.siguiente();
    if (x < 0.15) {
      resultado("comprobante_rechazado", await rechazar(g.id, "otro", null));
    } else if (x < 0.22 && g.monto > 20) {
      resultado("comprobante_incompleto", await rechazar(g.id, "monto_incompleto", Math.round(g.monto * 30) / 100));
    } else {
      const extra = r.probabilidad(0.1) ? 50 : 0;
      const comp = await conComprobante(g.id);
      const res = await jefa.sb.rpc("aprobar_revision", {
        p_pago_id: g.id,
        p_comprobante_ids: [comp],
        p_monto_recibido: g.monto + extra,
        p_referencia: `${MARCA}-sim-${nRef++}`,
        p_modo: "surtir",
        p_fecha_transferencia: null,
      });
      if (resultado(g.concepto === "saldo" ? "preventa_liquidada" : "comprobante_aprobado", res) && extra) {
        hecho("pago_de_mas");
      }
    }
    return true;
  }

  /** Tres rondas rechazadas (sin intentos) y la marca «me escribió a tiempo» (0047). */
  async function meEscribio(): Promise<boolean> {
    const pagos = await pagosPorRevisar(
      `and g.concepto in ('completo', 'anticipo') and p.estado = 'pendiente_pago'
       and g.clienta_escribio_en is null and g.vence_en > now() + interval '1 hour'`,
    );
    if (!pagos.length) return false;
    const g = r.elegir(pagos);
    for (let i = 0; i < 3; i++) {
      const [s] = await q<{ sin: boolean }>("select public._pago_sin_subida($1) as sin", [g.id]);
      if (s.sin) break;
      if (!resultado("comprobante_rechazado", await rechazar(g.id, "otro", null))) return true;
    }
    const [t] = await q<{ t: Date }>("select now() - interval '1 minute' as t");
    resultado(
      "me_escribio",
      await jefa.sb.rpc("registrar_clienta_escribio", {
        p_pago_id: g.id,
        p_escribio_en: t.t.toISOString(),
        p_nota: "Me escribió por WhatsApp con su comprobante",
      }),
    );
    return true;
  }

  async function contraEntrega(): Promise<boolean> {
    const ps = await pedidosEn(["pendiente_pago"], "and p.metodo_pago = 'contra_entrega'");
    if (!ps.length) return false;
    const p = r.elegir(ps);
    if (r.probabilidad(0.5)) {
      resultado("contra_entrega_cobrada", await jefa.sb.rpc("registrar_pago_contra_entrega", { p_pedido_id: p.id }));
    } else {
      resultado("contra_entrega_entregada", await jefa.sb.rpc("entregar_contra_entrega", { p_pedido_id: p.id }));
    }
    return true;
  }

  async function enviar(): Promise<boolean> {
    const ps = await q<{ id: string; estado: string; metodo_pago: string }>(
      `select p.id, p.estado::text as estado, p.metodo_pago::text as metodo_pago from public.pedidos p
        where p.email like $1 and p.estado in ('pagado', 'en_preparacion', 'enviado', 'en_reparto')
        order by p.numero`,
      [PATRON],
    );
    if (!ps.length) return false;
    const p = r.elegir(ps);
    let cambio: Record<string, unknown>;
    let flujo: string;
    if (p.estado === "pagado" && p.metodo_pago === "contra_entrega" && r.probabilidad(0.5)) {
      [cambio, flujo] = [{ estado: "entregado" }, "entregado"];
    } else if (p.estado === "pagado" && r.probabilidad(0.5)) {
      [cambio, flujo] = [{ estado: "en_preparacion" }, "en_preparacion"];
    } else if (p.estado === "pagado" || p.estado === "en_preparacion") {
      cambio = { estado: "enviado", paqueteria: r.elegir(["estafeta", "fedex", "correos"]), guia_tracking: `${MARCA}-G${nRef++}` };
      flujo = "enviado";
    } else if (p.estado === "enviado" && r.probabilidad(0.4)) {
      [cambio, flujo] = [{ estado: "en_reparto" }, "en_reparto"];
    } else {
      [cambio, flujo] = [{ estado: "entregado" }, "entregado"];
    }
    const { error } = await jefa.sb.from("pedidos").update(cambio).eq("id", p.id);
    resultado(flujo, { data: null, error });
    return true;
  }

  async function cancelarClienta(): Promise<boolean> {
    // Con la preventa ya lista, la clienta liquida o la deja vencer; no la cancela.
    const ps = await pedidosEn(["pendiente_pago", "pagado", "preventa_anticipo"], SIN_PREVENTA_LISTA);
    if (!ps.length) return false;
    const p = r.elegir(ps);
    const id = await identidad(p);
    if (!id) return true;
    resultado(
      "cancela_clienta",
      await admin().rpc("cancelar_por_clienta", { p_numero: p.numero, ...id, p_item_ids: null }),
    );
    return true;
  }

  /** Lo que eligió la clienta por WhatsApp, como lo pide el panel (A.5, COH-21). */
  async function constancia() {
    return {
      medio: "whatsapp",
      fecha: await hoyEnLaBase(),
      telefono_coincide: true,
      nota: "Lo pidió por WhatsApp desde su número",
    };
  }

  async function cancelarTienda(): Promise<boolean> {
    const enCamino = r.probabilidad(0.25) ? await pedidosEn(["enviado", "en_reparto"]) : [];
    if (enCamino.length) {
      const p = r.elegir(enCamino);
      const causa = r.elegir(["paquete_perdido", "paquete_regreso"]);
      const ok = resultado(
        `cancela_tienda_${causa}`,
        await jefa.sb.rpc("cancelar_pedido_panel", {
          p_pedido_id: p.id,
          p_motivo: causa,
          p_destino: "ofrecer_eleccion",
          p_constancia: await constancia(),
          p_nota_interna: nota("La paquetería avisó"),
        }),
      );
      if (ok && causa === "paquete_regreso") porVolver.push(p.id);
      return true;
    }
    const ps = await pedidosEn(["pendiente_pago", "pagado", "en_preparacion", "preventa_anticipo"], SIN_PREVENTA_LISTA);
    if (!ps.length) return false;
    const p = r.elegir(ps);
    const credito = r.probabilidad(0.3);
    resultado(
      credito ? "cancela_tienda_con_credito" : "cancela_tienda",
      await jefa.sb.rpc("cancelar_pedido_panel", {
        p_pedido_id: p.id,
        p_motivo: r.elegir(["error_inventario", "danada_antes_envio"]),
        p_destino: credito ? "credito" : "ofrecer_eleccion",
        p_constancia: credito ? await constancia() : null,
        p_nota_interna: null,
      }),
    );
    return true;
  }

  async function regresoPaquete(): Promise<boolean> {
    if (!porVolver.length) return false;
    const id = porVolver.splice(r.entero(0, porVolver.length - 1), 1)[0];
    resultado(
      "regreso_paquete",
      await jefa.sb.rpc("registrar_regreso_paquete", {
        p_pedido_id: id,
        p_volvio: r.probabilidad(0.8),
        p_nota: "Llegó el paquete de regreso a la tienda",
      }),
    );
    return true;
  }

  async function pedirDevolucion(): Promise<boolean> {
    const ps = await pedidosEn(
      ["entregado"],
      `and not exists (select 1 from public.devoluciones d where d.pedido_id = p.id and d.estado = 'solicitada')`,
    );
    if (!ps.length) return false;
    const p = r.elegir(ps);
    const items = await q<{ id: string }>(
      `select i.id from public.pedido_items i
        where i.pedido_id = $1 and i.cancelado_en is null
          and not exists (select 1 from public.devoluciones d
                           where d.pedido_id = i.pedido_id and d.estado <> 'rechazada'
                             and i.id = any (coalesce(d.pedido_item_ids, '{}'::uuid[])))
        order by i.producto_nombre`,
      [p.id],
    );
    if (!items.length) return true;
    const ids = r.probabilidad(0.5) ? items.map((i) => i.id) : [r.elegir(items).id];
    const id = await identidad(p);
    if (!id) return true;
    resultado("devolucion_pedida", await admin().rpc("solicitar_devolucion", { p_numero: p.numero, ...id, p_item_ids: ids }));
    return true;
  }

  async function recibirDevolucion(): Promise<boolean> {
    const ds = await q<{ id: string; valor: number }>(
      `select d.id,
              (select coalesce(min(i.precio_unitario), 0) from public.pedido_items i
                where i.id = any (coalesce(d.pedido_item_ids, '{}'::uuid[])))::float8 as valor
         from public.devoluciones d join public.pedidos p on p.id = d.pedido_id
        where p.email like $1 and d.estado = 'solicitada'
        order by p.numero, d.solicitada_en`,
      [PATRON],
    );
    if (!ds.length) return false;
    const d = r.elegir(ds);
    if (r.probabilidad(0.35) && d.valor >= 50) {
      const ruta = `${d.id}/${randomUUID()}.jpg`;
      const { error } = await admin().storage.from("devoluciones").upload(ruta, JPG, { contentType: "image/jpeg" });
      if (error) throw new Error(`foto del daño: ${error.message}`);
      resultado(
        "devolucion_con_descuento",
        await jefa.sb.rpc("recibir_devolucion_con_descuento", {
          p_devolucion_id: d.id,
          p_descuento: Math.round(d.valor * 10) / 100,
          p_motivo: "Rayón profundo en el frente",
          p_fotos: [ruta],
          p_nota: nota("Llegó con daño"),
          p_punto_entrega: null,
        }),
      );
    } else {
      resultado(
        "devolucion_recibida",
        await jefa.sb.rpc("marcar_devolucion_recibida", {
          p_devolucion_id: d.id,
          p_nota: nota("Llegó bien"),
          p_punto_entrega: null,
        }),
      );
    }
    return true;
  }

  async function elegirCompensacion(): Promise<boolean> {
    const cs = await q<{ id: string; opciones: string[]; numero: string; cliente_id: string | null }>(
      `select k.id, k.opciones, p.numero, p.cliente_id
         from public.compensaciones k join public.pedidos p on p.id = k.pedido_id
        where p.email like $1 and k.estado = 'esperando_eleccion' and k.causa <> 'retraso'
        order by p.numero, k.creado_en, k.causa, k.monto_base`,
      [PATRON],
    );
    if (!cs.length) return false;
    const c = r.elegir(cs);
    const opciones = c.opciones.filter((o) => ["reembolso", "credito", "efectivo"].includes(o));
    if (!opciones.length) return true;
    const opcion = opciones.includes("efectivo") && r.probabilidad(0.5) ? "efectivo" : r.elegir(opciones);
    const clabe = r.elegir(CLABES_PRUEBA);
    const clienta = c.cliente_id ? porCliente.get(c.cliente_id) : undefined;
    if (clienta && opcion !== "efectivo" && r.probabilidad(0.5)) {
      let codigo: string | null = null;
      if (opcion === "reembolso") {
        const k = await admin().rpc("solicitar_codigo_confirmacion", {
          p_numero: c.numero,
          p_token: null,
          p_auth_uid: clienta.userId,
          p_compensacion_id: c.id,
          p_opcion: opcion,
          p_clabe: clabe,
        });
        if (!resultado("codigo_eleccion", k)) return true;
        codigo = (k.data as { codigo: string }).codigo;
      }
      resultado(
        `elige_${opcion}_clienta`,
        await admin().rpc("elegir_compensacion", {
          p_numero: c.numero,
          p_token: null,
          p_auth_uid: clienta.userId,
          p_compensacion_id: c.id,
          p_opcion: opcion,
          p_codigo: codigo,
          p_clabe: opcion === "reembolso" ? clabe : null,
          p_titular: opcion === "reembolso" ? "Titular de Prueba" : null,
          p_banco: opcion === "reembolso" ? "Banco de Prueba" : null,
        }),
      );
    } else {
      resultado(
        `elige_${opcion}_panel`,
        await jefa.sb.rpc("registrar_eleccion_compensacion", {
          p_id: c.id,
          p_opcion: opcion,
          p_clabe: opcion === "reembolso" ? clabe : null,
          p_titular: opcion === "reembolso" ? "Titular de Prueba" : null,
          p_banco: opcion === "reembolso" ? "Banco de Prueba" : null,
          p_telefono_coincide: true,
          p_nota: "Lo eligió por WhatsApp desde su número",
        }),
      );
    }
    return true;
  }

  async function transferir(): Promise<boolean> {
    const cs = await q<{ id: string; medio: string | null }>(
      `select k.id, k.medio_devolucion as medio
         from public.compensaciones k join public.pedidos p on p.id = k.pedido_id
        where p.email like $1 and k.estado = 'por_transferir'
        order by p.numero, k.creado_en, k.causa, k.monto_base`,
      [PATRON],
    );
    if (!cs.length) return false;
    // El efectivo se entrega en la siguiente vuelta al punto de entrega: va primero la mitad de las veces.
    const enEfectivo = cs.filter((k) => k.medio === "efectivo");
    const c = enEfectivo.length && r.probabilidad(0.5) ? r.elegir(enEfectivo) : r.elegir(cs);
    const efectivo = c.medio === "efectivo";
    const [t] = await q<{ t: Date }>("select now() - interval '1 minute' as t");
    resultado(
      efectivo ? "entregado_en_efectivo" : "transferido",
      await jefa.sb.rpc("marcar_compensacion_transferida", {
        p_id: c.id,
        p_referencia: efectivo ? null : `SPEI-${MARCA}-${nRef++}`,
        p_ruta: null,
        p_medio: c.medio ?? "transferencia",
        p_entregado_en: efectivo ? t.t.toISOString() : null,
        p_punto_entrega: efectivo ? PUNTO : null,
        p_nota: efectivo ? "Se lo entregamos en el punto de entrega" : null,
      }),
    );
    return true;
  }

  /** Piezas de preventa que esperan su llegada, por variante (de los pedidos con el anticipo pagado). */
  const preventasPorLlegar = () =>
    q<{ variante_id: string; faltan: number }>(
      `select i.variante_id, sum(i.cantidad - i.piezas_apartadas)::int as faltan
         from public.pedido_items i join public.pedidos p on p.id = i.pedido_id
        where p.email like $1 and i.es_preventa and i.cancelado_en is null
          and i.llegada_registrada_en is null and p.estado = 'preventa_anticipo'
        group by i.variante_id
        order by min(i.producto_nombre)`,
      [PATRON],
    );

  /** Llegan algunas piezas de una preventa (una parte de lo que se espera). */
  async function llegaPreventa(): Promise<boolean> {
    const vs = await preventasPorLlegar();
    if (!vs.length) return false;
    const v = r.elegir(vs);
    resultado(
      "llegada_preventa",
      await jefa.sb.rpc("registrar_llegada_producto", {
        p_variante_id: v.variante_id,
        p_piezas_llegaron: r.entero(1, Math.max(1, v.faltan)),
        p_nota: null,
      }),
    );
    return true;
  }

  /**
   * El embarque: desde su día, el primero en que hay piezas esperándolo trae todas las que faltan
   * de esa preventa (una sola vez; lo demás llega por partes en llegaPreventa).
   */
  async function embarquesDelDia(): Promise<void> {
    for (const v of await preventasPorLlegar()) {
      if ((embarque.get(v.variante_id) ?? Infinity) > dia) continue;
      embarque.delete(v.variante_id);
      resultado(
        "embarque_preventa",
        await jefa.sb.rpc("registrar_llegada_producto", {
          p_variante_id: v.variante_id,
          p_piezas_llegaron: v.faltan,
          p_nota: null,
        }),
      );
    }
  }

  /** Al cierre del día la tienda avisa a las que ya tienen su preventa lista («ya le avisé»). */
  async function avisarListas(): Promise<void> {
    const gs = await q<{ id: string }>(
      `select g.id from public.pagos g join public.pedidos p on p.id = g.pedido_id
        where p.email like $1 and g.concepto = 'saldo' and g.estado = 'pendiente'
          and g.cerrado_en is null and g.vence_en is null
          and p.estado = 'preventa_anticipo' and p.preventa_lista_en is not null
        order by p.numero`,
      [PATRON],
    );
    for (const g of gs) {
      resultado("ya_le_avise", await jefa.sb.rpc("iniciar_plazo_liquidacion", { p_pago_id: g.id }));
    }
  }

  async function plazoNuevo(): Promise<boolean> {
    // Antes de la pena: el plazo ya corre y está por vencer (o vencido, en la gracia). Después de la
    // pena: solo si se retuvo (regla «retener»); sin pena la base responde SIN_PENA.
    const ps = await q<{ id: string }>(
      `select p.id from public.pedidos p
        where p.email like $1
          and ((p.estado = 'preventa_anticipo'
                and exists (select 1 from public.pagos g where g.pedido_id = p.id and g.concepto = 'saldo'
                             and g.estado = 'pendiente' and g.cerrado_en is null
                             and g.vence_en < now() + interval '2 days'))
            or (p.regla_no_liquidada = 'retener'
                and exists (select 1 from public.pagos g where g.pedido_id = p.id and g.concepto = 'saldo'
                             and g.cerrado_motivo in ('preventa_vencida', 'mixto_vencido'))))
        order by p.numero`,
      [PATRON],
    );
    // Un plazo nuevo por pedido: después, si no liquida, su saldo vence.
    const libres = ps.filter((p) => !conPlazoNuevo.has(p.id));
    if (!libres.length) return false;
    const p = r.elegir(libres);
    conPlazoNuevo.add(p.id);
    resultado(
      "plazo_nuevo",
      await jefa.sb.rpc("dar_plazo_nuevo_preventa", {
        p_pedido_id: p.id,
        p_causa: "falla_nuestra",
        p_nota: "El sitio no dejó subir el comprobante",
      }),
    );
    return true;
  }

  async function proveedorCancela(): Promise<boolean> {
    const ps = await pedidosEn(["preventa_anticipo"]);
    if (!ps.length) return false;
    const p = r.elegir(ps);
    const items = await q<{ id: string }>(
      `select id from public.pedido_items
        where pedido_id = $1 and es_preventa and cancelado_en is null and llegada_registrada_en is null
        order by producto_nombre`,
      [p.id],
    );
    if (!items.length) return true;
    resultado(
      "proveedor_cancela",
      await jefa.sb.rpc("cancelar_preventa_renglones", {
        p_pedido_id: p.id,
        p_item_ids: items.map((i) => i.id),
        p_causa: "proveedor",
        p_motivo: "El proveedor canceló la preventa",
      }),
    );
    return true;
  }

  async function reabastecer(): Promise<boolean> {
    const vs = await q<{ variante_id: string }>(
      `select variante_id from public.inventario
        where variante_id = any ($1::uuid[]) and stock_actual - stock_reservado <= 1
        order by array_position($1::uuid[], variante_id)`,
      [contado],
    );
    if (!vs.length) return false;
    resultado(
      "reabasto",
      await jefa.sb.rpc("ajustar_inventario", {
        p_variante_id: r.elegir(vs).variante_id,
        p_delta: r.entero(3, 10),
        p_motivo: "reabasto",
        p_nota: nota("Llegó mercancía"),
      }),
    );
    return true;
  }

  /** Un saldo a favor llega a su fecha de caducidad (lo vence mantenimiento_diario). */
  async function caducaSaldo(): Promise<boolean> {
    const ss = await q<{ id: string }>(
      `select s.id from public.saldos_a_favor s join public.clientes c on c.id = s.cliente_id
        where c.email like $1 and s.estado = 'disponible' and s.monto > 0
        order by s.creado_en, c.email, s.monto_original`,
      [PATRON],
    );
    if (!ss.length) return false;
    await q(
      `update public.saldos_a_favor
          set expira_en = (now() at time zone 'America/Mexico_City')::date - 1 where id = $1`,
      [r.elegir(ss).id],
    );
    hecho("saldo_caduca");
    return true;
  }

  const ACCIONES: [number, () => Promise<boolean>][] = [
    [30, comprar],
    [20, revisar],
    [2, meEscribio],
    [6, contraEntrega],
    [16, enviar],
    [3, cancelarClienta],
    [3, cancelarTienda],
    [2, regresoPaquete],
    [5, pedirDevolucion],
    [5, recibirDevolucion],
    [7, elegirCompensacion],
    [5, transferir],
    [4, llegaPreventa],
    [5, plazoNuevo],
    [1, proveedorCancela],
    [3, reabastecer],
    [1, caducaSaldo],
  ];
  const PESO = ACCIONES.reduce((s, [w]) => s + w, 0);

  async function unaAccion(): Promise<void> {
    for (let intento = 0; intento < 4; intento++) {
      let x = r.siguiente() * PESO;
      const [, accion] = ACCIONES.find(([w]) => (x -= w) < 0) ?? ACCIONES[0];
      if (await accion()) return;
    }
    await comprar();
  }

  it("30 días de tienda: cada día cuadran el inventario, las reservas, los saldos, los cupones y el dinero", async () => {
    const inicio = Date.now();
    for (dia = 1; dia <= DIAS; dia++) {
      await embarquesDelDia();
      const n = r.entero(10, 16);
      for (let i = 0; i < n; i++) await unaAccion();
      await avisarListas();

      const procesos = await pasarUnDia(PATRON);
      for (const [k, v] of Object.entries(procesos)) if (v > 0) hechos[`proceso_${k}`] = (hechos[`proceso_${k}`] ?? 0) + v;

      const rotas = await invariantesDelDia({ patron: PATRON, desde, variantes, cupones });
      const dondeEstamos = `semilla ${SEMILLA}, día ${dia}`;
      if (rotas.length || raros.length) console.log(`\n✗ ${dondeEstamos}\n  ${[...raros, ...rotas].join("\n  ")}`);
      expect(raros, `${dondeEstamos}: errores que no son de negocio`).toEqual([]);
      expect(rotas, `${dondeEstamos}: invariantes rotas`).toEqual([]);
    }

    const balance = await balanceDinero(PATRON);
    console.log(`\n──── SEMILLA ${SEMILLA} · ${DIAS} días en ${Math.round((Date.now() - inicio) / 1000)} s ────`);
    for (const [k, v] of Object.entries(hechos).sort()) console.log(`  ${k.padEnd(34)} ${v}`);
    console.log("\n  Errores de negocio (respuestas esperadas de la base):");
    for (const [k, v] of Object.entries(negocio).sort((a, b) => b[1] - a[1])) console.log(`    ${v}×  ${k}`);
    console.log(
      `\n  Dinero del mes: cobrado ${balance.cobrado.toFixed(2)} + saldo usado ${balance.saldoUsado.toFixed(2)}` +
        ` = ventas ${balance.ventas.toFixed(2)} + saldos emitidos ${balance.saldosEmitidos.toFixed(2)}` +
        ` + reembolsos ${balance.reembolsos.toFixed(2)} + pendientes ${balance.pendientes.toFixed(2)}`,
    );

    // El mes debió ejercitar de verdad cada flujo.
    const FLUJOS = [
      "compra_transferencia_manual",
      "compra_contra_entrega",
      "compra_preventa",
      "compra_con_cupon",
      "compra_con_saldo",
      "canje_puntos",
      "comprobante_aprobado",
      "comprobante_rechazado",
      "comprobante_incompleto",
      "pago_de_mas",
      "me_escribio",
      "contra_entrega_cobrada",
      "contra_entrega_entregada",
      "enviado",
      "entregado",
      "cancela_clienta",
      "cancela_tienda",
      "devolucion_pedida",
      "devolucion_recibida",
      "devolucion_con_descuento",
      "transferido",
      "llegada_preventa",
      "embarque_preventa",
      "ya_le_avise",
      "preventa_liquidada",
      "plazo_nuevo",
      "preventa_con_pena",
      "entregado_en_efectivo",
      "proceso_liberados",
      "proceso_vencidas",
    ];
    const sinEjercitar = FLUJOS.filter((f) => !hechos[f]);
    if (!Object.keys(hechos).some((k) => k.startsWith("elige_"))) sinEjercitar.push("elige_*");
    if (SEMILLAS_DE_REFERENCIA.includes(SEMILLA)) {
      expect(sinEjercitar, `semilla ${SEMILLA}: flujos que el mes no ejercitó`).toEqual([]);
    } else if (sinEjercitar.length) {
      console.log(`\n  Aviso: la semilla ${SEMILLA} no llegó a ejercitar ${sinEjercitar.join(", ")}`);
    }
    expect(Date.now() - inicio, "menos de 10 minutos").toBeLessThan(600_000);
  }, 900_000);
});
