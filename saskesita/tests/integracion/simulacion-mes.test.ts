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
 *   transferencia y contra entrega (también de solo preventa, a veces con más anticipo que el
 *   mínimo), con cupón, saldo a favor o puntos canjeados; comprobantes que sube la clienta (por
 *   su enlace o desde su cuenta; a veces nadie los revisa ese día y el cron corre con el pedido en
 *   por_validar y el plazo vencido) o que adjunta el panel, aprobados (a veces con dinero de más)
 *   y rechazados (también por monto incompleto); la marca «me escribió»; envíos y entregas;
 *   cancelaciones de la clienta y de la tienda con sus cuatro causas cerradas y sus cuatro
 *   destinos (también con el paquete en camino y su regreso); devoluciones con y sin descuento por
 *   daño; elecciones de compensación y transferencias; llegadas de preventa, «Ya le avisé»,
 *   liquidaciones, la pena L2 (con los dos topes) o el saldo a favor cuando el saldo vence, plazos
 *   nuevos antes y después de la pena y la cancelación del proveedor; reabastos y saldos que vencen.
 *   Cada saldo de preventa tiene su destino desde que se ve por primera vez: se paga, vence o
 *   recibe un plazo nuevo antes de la pena (y luego se paga).
 * - Al cerrar el día la tienda avisa a las que ya tienen su preventa lista y pasa el reloj
 *   (`pasarUnDia`): los plazos de pago y de compensación de lo de esta corrida se recorren un
 *   día, salen los avisos de los saldos por vencer (A.3) y corren, en orden, los procesos del cron.
 * - Luego, las invariantes (`invariantesDelDia`): todas deben dar cero, también las incidencias de
 *   los procesos. Cada respuesta de negocio de la base debe ser una de las que su flujo admite
 *   (`NEGOCIO_ESPERADO`); cualquier otra, o un error que no es de negocio, rompe el día. Si algo
 *   falla, el mensaje trae la semilla y el día para reproducirlo.
 * - Al final, con las semillas 1, 2 y 3, el mes debe haber ejercitado cada flujo; lo de las
 *   preventas (la pena, el saldo a favor, el mixto, el plazo nuevo) se cuenta en la base.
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
import {
  borrarSubidasDePrueba,
  consultaPg,
  subirComprobanteDePrueba,
} from "../helpers/pedido-confiable";
import { fijarRegla, terminosConL2 } from "../helpers/preventas-bd";
import { asegurarConfig, crearVariante, limpiarTodo, payloadPedido } from "../helpers/siembra";
import {
  ahoraEnLaBase,
  azar,
  balanceDinero,
  CLABES_PRUEBA,
  codigoDeError,
  cuentaExacta,
  dineroPorPedido,
  esCodigoDeNegocio,
  flujosDeLaBase,
  hoyEnLaBase,
  invariantesDelDia,
  pasarUnDia,
  type Respuesta,
} from "../helpers/simulacion-bd";

const ACTIVA = credencialesPresentes() && process.env.PRUEBA_SIMULACION === "1";

/** `SEMILLA` debe ser un entero ≥ 0: «abc» daba NaN y «» daba 0, en silencio. */
function leerSemilla(): number {
  const texto = process.env.SEMILLA ?? "1";
  if (!/^\d+$/.test(texto)) {
    throw new Error(`SEMILLA debe ser un número entero (0, 1, 2…), no «${texto}»`);
  }
  return Number(texto);
}
const SEMILLA = ACTIVA ? leerSemilla() : 1;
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

/**
 * Las respuestas de negocio que cada flujo admite. Los candidatos se eligen para que la base diga
 * que sí (sin comprobante en revisión, con la compensación ya disponible…): un código que no está
 * aquí es una regresión (p. ej. que cancelar_por_clienta empiece a contestar NO_CANCELABLE a un
 * pedido válido) y rompe el día como cualquier error.
 * - Comprar puede quedarse sin pieza (el azar elige productos agotados), no llegar al mínimo del
 *   cupón de $100 (mínimo de $300) o topar con los pedidos sin pagar de una clienta con cuenta
 *   (0034: la misma clienta compra varias veces en el mes).
 */
const NEGOCIO_ESPERADO: Record<string, readonly string[]> = {
  compra_transferencia_manual: ["SIN_STOCK", "CUPON_MINIMO_NO_ALCANZADO", "DEMASIADOS_PEDIDOS_SIN_PAGO"],
  compra_contra_entrega: ["SIN_STOCK", "CUPON_MINIMO_NO_ALCANZADO", "DEMASIADOS_PEDIDOS_SIN_PAGO"],
  compra_preventa: ["SIN_STOCK", "DEMASIADOS_PEDIDOS_SIN_PAGO"],
};

/**
 * Lo que hará la clienta con un pago. El inicial (contado o anticipo): lo paga o lo abandona (y
 * liberar_reservas_vencidas cancela el pedido). El saldo de la preventa: lo paga, lo deja vencer o
 * pide un plazo nuevo antes de la pena (y luego lo paga).
 */
type Destino = "paga" | "abandona" | "vence" | "prorroga";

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
  /** Precio y % de anticipo de cada preventa (para pagar más que el anticipo mínimo). */
  const datosPreventa = new Map<string, { precio: number; pct: number }>();
  /** Día en que llega el siguiente embarque de cada preventa (todas las piezas que esperan). */
  const embarque = new Map<string, number>();
  const variantes: string[] = [];
  const cupones = [`${MARCA}-SIM10`, `${MARCA}-SIM100`];
  /** Pedidos que la tienda canceló con el paquete de regreso: falta registrar que volvió. */
  const porVolver: string[] = [];
  /** Pago → su destino (se decide la primera vez que se ve). */
  const destinos = new Map<string, Destino>();
  /** Pedidos con plazo nuevo antes de la pena y después de ella (uno de cada uno por pedido). */
  const conPlazoAntes = new Set<string>();
  const conPlazoTras = new Set<string>();
  /**
   * B7-bis T2: pedidos a los que se les revirtió la pena (plazo nuevo después de ella) y que sí
   * pagan su saldo reabierto. Uno sí y otro no, en turnos (`turno.tras`): el otro lo deja vencer de
   * nuevo.
   */
  const pagaTrasPena = new Set<string>();
  let desde: Date;
  /** Versión de Términos de prueba con la pena L2 (fija, nunca la vigente). */
  let l2: string;
  let nInvitada = 0;
  let nRef = 0;
  /**
   * Turnos de lo que tiene pocas opciones (causas de la tienda, destinos del dinero, cobro o
   * entrega de contra entrega, la regla de la preventa, el proveedor que cancela un renglón o el
   * pedido): se alternan en orden para que el mes las use todas; el pedido sigue saliendo al azar.
   */
  const turno = {
    lado: 0,
    camino: 0,
    causa: 0,
    destino: 0,
    contra: 0,
    reglaSolo: 0,
    reglaMixta: 0,
    proveedor: 0,
    tras: 0,
    adjunto: 0,
  };
  const DESTINOS = ["ofrecer_eleccion", "credito", "reembolso", "fuera_del_sitio"] as const;

  /** Éxitos por flujo, errores de negocio por código y lo raro (errores que no son de negocio o no esperados). */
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
    const codigo = e.split(/[\s:]/)[0];
    if (esCodigoDeNegocio(e) && (NEGOCIO_ESPERADO[flujo] ?? []).includes(codigo)) {
      const k = `${flujo}: ${codigo}`;
      negocio[k] = (negocio[k] ?? 0) + 1;
    } else {
      raros.push(`día ${dia} · ${flujo}: ${e}`);
    }
    return false;
  }

  const q = consultaPg;
  const nota = (texto: string) => `${texto} (simulación, día ${dia})`;

  /** El destino de un pago, decidido con la semilla la primera vez que se ve. */
  function destinoDe(g: { id: string; concepto: string }): Destino {
    let d = destinos.get(g.id);
    if (!d) {
      const x = r.siguiente();
      if (g.concepto === "saldo") d = x < 0.22 ? "paga" : x < 0.86 ? "vence" : "prorroga";
      else d = x < 0.85 ? "paga" : "abandona";
      destinos.set(g.id, d);
    }
    return d;
  }
  /**
   * ¿La clienta paga hoy este pago? Según su destino; la prórroga, después de su plazo nuevo; y el
   * saldo que se reabrió al revertir la pena, si le tocó pagarlo (B7-bis T2).
   */
  const cobrable = (g: { id: string; concepto: string; pedido_id: string }) =>
    destinoDe(g) === "paga" ||
    (destinoDe(g) === "prorroga" && conPlazoAntes.has(g.pedido_id)) ||
    (g.concepto === "saldo" && pagaTrasPena.has(g.pedido_id));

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
      const precio = r.entero(6, 40) * 50;
      const pct = r.elegir([30, 50, 50, 100]);
      const v = await crearVariante({ precio, stock: 0, esPreventa: true, anticipoPct: pct });
      preventa.push(v.varianteId);
      datosPreventa.set(v.varianteId, { precio, pct });
      embarque.set(v.varianteId, r.entero(2, 8));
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
    await borrarSubidasDePrueba();
    await limpiarTodo();
  }, 300_000);

  // ── Lectores de candidatos (siempre en el mismo orden: la semilla los reproduce) ──

  const pedidosEn = (estados: string[], extra = "") =>
    q<{ id: string; numero: string; estado: string; cliente_id: string | null; metodo_pago: string; con_preventa: boolean }>(
      `select p.id, p.numero, p.estado::text as estado, p.cliente_id, p.metodo_pago::text as metodo_pago,
              exists (select 1 from public.pedido_items i where i.pedido_id = p.id and i.es_preventa) as con_preventa
         from public.pedidos p
        where p.email like $1 and p.estado::text = any ($2) ${extra}
        order by p.numero`,
      [PATRON, estados],
    );

  /** Pedidos de preventa que ya llegaron: su plazo para liquidar corre y lo resuelve vencer_anticipos_preventa. */
  const SIN_PREVENTA_LISTA = "and not (p.estado = 'preventa_anticipo' and p.preventa_lista_en is not null)";
  /**
   * Quien cancela antes de tiempo casi nunca es una preventa: si no, casi ninguna llega a su
   * vencimiento (la pena L2, el saldo a favor, el plazo nuevo) dentro del mes. Una de cada cuatro
   * veces el candidato puede ser cualquiera; si no, uno sin preventa (si lo hay).
   */
  const casiSinPreventa = <T extends { con_preventa: boolean }>(ps: T[]): T[] => {
    const sin = ps.filter((p) => !p.con_preventa);
    return r.probabilidad(0.15) || !sin.length ? ps : sin;
  };
  /** Con un comprobante en revisión, la tienda primero lo revisa (COMPROBANTE_POR_REVISAR). */
  const SIN_REVISION = `and not exists (select 1 from public.comprobantes c join public.pagos g on g.id = c.pago_id
                                         where g.pedido_id = p.id and g.estado = 'pendiente'
                                           and c.estado_revision = 'en_revision')`;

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
    // Compras de solo preventa: sin ellas casi no hay pedidos que se cancelen enteros al vencer el
    // saldo (la pena L2 o el saldo a favor sobre todo lo adelantado).
    // La temporada de preventas es la primera quincena: lo que se aparta después casi no alcanza a
    // llegar, vencer y recibir su pena o su plazo nuevo antes del día 30.
    const soloPreventa = r.probabilidad(dia <= 14 ? 0.55 : 0.15);
    const n = soloPreventa ? r.entero(1, 2) : r.entero(1, 3);
    const elegidas = new Set<string>();
    for (let i = 0; i < n; i++) {
      elegidas.add(soloPreventa || r.probabilidad(0.25) ? r.elegir(preventa) : r.elegir(contado));
    }
    const items: { variante_id: string; cantidad: number; anticipo?: number }[] = [...elegidas].map((id) => {
      const cantidad = r.entero(1, 2);
      const pv = datosPreventa.get(id);
      // A veces la clienta adelanta más que el mínimo: con el tope «anticipo_minimo» la pena le
      // devuelve lo de más (A.3).
      if (pv && pv.pct < 100 && r.probabilidad(0.6)) {
        const total = pv.precio * cantidad;
        const minimo = Math.round(total * pv.pct) / 100;
        return { variante_id: id, cantidad, anticipo: minimo + Math.round((total - minimo) / 2) };
      }
      return { variante_id: id, cantidad };
    });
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
    const deMas = items.some((it) => it.anticipo !== undefined);
    if (soloPreventa) hecho("compra_solo_preventa");
    if (deMas) hecho("anticipo_de_mas");
    if (conPreventa && (soloPreventa ? turno.reglaSolo++ : turno.reglaMixta++) % 2 === 0) {
      // La mitad de las preventas (en turnos, aparte las de solo preventa y las mixtas), como si la tienda tuviera la regla «retener» con
      // Términos que traen la pena L2 y la clienta la aceptó: así también se ejercitan la pena y su
      // reversa; las otras se quedan con el «saldo_a_favor» de la configuración. Si adelantó de más,
      // casi siempre con el tope «anticipo_minimo» (la pena le devuelve lo de más); si no,
      // cualquiera de los dos. Si la pena se aplicó lo cuenta la base (flujosDeLaBase).
      const [p] = await q<{ id: string }>("select id from public.pedidos where numero = $1", [d.numero]);
      await fijarRegla(p.id, {
        regla: "retener",
        acepto: true,
        version: l2,
        tope: r.probabilidad(deMas ? 0.9 : 0.5) ? "anticipo_minimo" : "todo_lo_adelantado",
      });
      hecho("preventa_regla_retener");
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

  /**
   * Pagos de transferencia esperando comprobante o su revisión (inicial o el saldo de la preventa
   * con plazo), con sus comprobantes en revisión (los que subió la clienta).
   */
  const pagosPorRevisar = (extra = "") =>
    q<{ id: string; monto: number; concepto: string; pedido_id: string; en_revision: string[] }>(
      `select g.id, g.monto::float8 as monto, g.concepto, g.pedido_id,
              array(select c.id from public.comprobantes c
                     where c.pago_id = g.id and c.estado_revision = 'en_revision' order by c.ronda, c.id) as en_revision
         from public.pagos g join public.pedidos p on p.id = g.pedido_id
        where p.email like $1 and g.tipo = 'transferencia_manual' and g.estado = 'pendiente'
          and g.cerrado_en is null and g.monto > 0 and g.vence_en is not null
          and g.concepto in ('completo', 'anticipo', 'saldo')
          and p.estado in ('pendiente_pago', 'preventa_anticipo', 'por_validar')
          ${extra}
        order by p.numero, g.creado_en`,
      [PATRON],
    );

  /**
   * Los comprobantes que la tienda revisa: los que subió la clienta o, si no hay, los que adjunta el
   * panel con `adjuntar_comprobante_panel`, como la dueña (B7-bis T2: antes, un insert directo que
   * se saltaba la RPC): en turnos, la foto que le mandó por WhatsApp (subida al bucket, con su
   * sha256) o «Lo vi en mi banco» (sin archivo, con nota). Null si la base no lo dejó adjuntar
   * (queda en `raros` y rompe el día).
   */
  async function aRevisar(g: { id: string; pedido_id: string; en_revision: string[] }): Promise<string[] | null> {
    if (g.en_revision.length) return g.en_revision;
    const conArchivo = turno.adjunto++ % 2 === 0;
    const s = conArchivo ? await subirComprobanteDePrueba({ pedidoId: g.pedido_id, pagoId: g.id }) : null;
    const res = await jefa.sb.rpc("adjuntar_comprobante_panel", {
      p_pago_id: g.id,
      p_ruta: s?.ruta ?? null,
      p_nota: conArchivo ? "Comprobante que llegó por WhatsApp" : nota("Lo vi en mi banco"),
      p_sha256: s?.sha256 ?? null,
      p_fecha_transferencia: null,
    });
    if (!resultado(conArchivo ? "comprobante_adjuntado_en_el_panel" : "lo_vi_en_mi_banco", res)) return null;
    return [(res.data as { comprobante_id: string }).comprobante_id];
  }

  async function rechazar(
    g: { id: string; pedido_id: string; en_revision: string[] },
    tipo: "otro" | "monto_incompleto",
    faltante: number | null,
  ): Promise<Respuesta | null> {
    const ids = await aRevisar(g);
    if (!ids) return null;
    return jefa.sb.rpc("rechazar_revision", {
      p_pago_id: g.id,
      p_comprobante_ids: ids,
      p_motivo: tipo === "otro" ? "No se lee el comprobante" : "Llegó solo una parte del monto",
      p_tipo: tipo,
      p_faltante: faltante,
    });
  }

  async function revisar(): Promise<boolean> {
    // El saldo de la preventa se cobra según su destino: el que vence nunca, el de prórroga
    // después de su plazo nuevo.
    const pagos = (await pagosPorRevisar()).filter(cobrable);
    if (!pagos.length) return false;
    const g = r.elegir(pagos);
    const x = r.siguiente();
    if (x < 0.15) {
      const res = await rechazar(g, "otro", null);
      if (res) resultado("comprobante_rechazado", res);
    } else if (x < 0.22 && g.monto > 20) {
      const res = await rechazar(g, "monto_incompleto", Math.round(g.monto * 30) / 100);
      if (res) resultado("comprobante_incompleto", res);
    } else {
      const extra = r.probabilidad(0.1) ? 50 : 0;
      const ids = await aRevisar(g);
      if (!ids) return true;
      const res = await jefa.sb.rpc("aprobar_revision", {
        p_pago_id: g.id,
        p_comprobante_ids: ids,
        p_monto_recibido: g.monto + extra,
        p_referencia: `${MARCA}-sim-${nRef++}`,
        p_modo: "surtir",
        p_fecha_transferencia: null,
      });
      if (resultado(g.concepto === "saldo" ? "preventa_liquidada" : "comprobante_aprobado", res)) {
        if (extra) hecho("pago_de_mas");
        if (g.en_revision.length) hecho("comprobante_de_la_clienta_aprobado");
      }
    }
    return true;
  }

  /**
   * La clienta sube su comprobante a tiempo, como la tienda web: el archivo al bucket con la URL
   * firmada (service role) y registrar_comprobante por su enlace (invitada) o desde su cuenta. El
   * pedido queda en por_validar hasta que la tienda lo revisa; si nadie lo revisa ese día, el cron
   * corre con el plazo ya vencido y no debe cancelarlo (I1, I6).
   */
  async function subirComprobante(): Promise<boolean> {
    const pagos = (
      await pagosPorRevisar(
        `and not exists (select 1 from public.comprobantes c
                          where c.pago_id = g.id and c.estado_revision = 'en_revision')
         and g.vence_en > now() and not public._pago_sin_subida(g.id)`,
      )
    ).filter(cobrable);
    if (!pagos.length) return false;
    const g = r.elegir(pagos);
    const [p] = await q<{ numero: string; cliente_id: string | null }>(
      "select numero, cliente_id from public.pedidos where id = $1",
      [g.pedido_id],
    );
    const clienta = p.cliente_id ? porCliente.get(p.cliente_id) : undefined;
    const s = await subirComprobanteDePrueba({ pedidoId: g.pedido_id, pagoId: g.id });
    resultado(
      clienta ? "subida_desde_su_cuenta" : "subida_por_enlace",
      await admin().rpc("registrar_comprobante", {
        p_numero: p.numero,
        p_token: clienta ? null : (tokens.get(p.numero) ?? null),
        p_auth_uid: clienta?.userId ?? null,
        p_ruta: s.ruta,
        p_sha256: s.sha256,
        p_modo: "agregar",
        p_reemplaza_id: null,
      }),
    );
    return true;
  }

  /** Tres rondas rechazadas (sin intentos) y la marca «me escribió a tiempo» (0047). */
  async function meEscribio(): Promise<boolean> {
    const pagos = await pagosPorRevisar(
      `and g.concepto in ('completo', 'anticipo') and p.estado in ('pendiente_pago', 'por_validar')
       and g.clienta_escribio_en is null and g.vence_en > now() + interval '1 hour'`,
    );
    if (!pagos.length) return false;
    const g = r.elegir(pagos);
    for (let i = 0; i < 3; i++) {
      const [s] = await q<{ sin: boolean }>("select public._pago_sin_subida($1) as sin", [g.id]);
      if (s.sin) break;
      const res = await rechazar(i === 0 ? g : { id: g.id, pedido_id: g.pedido_id, en_revision: [] }, "otro", null);
      if (!res || !resultado("comprobante_rechazado", res)) return true;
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
    if (turno.contra++ % 2 === 0) {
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
    const p = r.elegir(casiSinPreventa(ps));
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

  /**
   * La tienda cancela con una de sus cuatro causas cerradas (T&C 9.1 antes del envío; 7.3 y 7.4 en
   * camino) y, si hay dinero, uno de sus cuatro destinos: ofrecerle elegir, el saldo a favor o el
   * reembolso que ella ya eligió por WhatsApp (con su cuenta), o lo que ya se le devolvió por fuera.
   */
  async function cancelarTienda(): Promise<boolean> {
    // En turnos: una vez en camino (si hay alguno) y otra antes del envío.
    const enCamino = turno.lado++ % 2 === 0 ? await pedidosEn(["enviado", "en_reparto"]) : [];
    if (enCamino.length) {
      const p = r.elegir(enCamino);
      const causa = (["paquete_perdido", "paquete_regreso"] as const)[turno.camino++ % 2];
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
    const ps = await pedidosEn(
      ["pendiente_pago", "pagado", "en_preparacion", "preventa_anticipo"],
      `${SIN_PREVENTA_LISTA} ${SIN_REVISION}`,
    );
    if (!ps.length) return false;
    // Con dinero de por medio la mayoría de las veces: si no, casi nunca hay destino que elegir.
    const conDinero = ps.filter((x) => x.estado !== "pendiente_pago");
    const p = r.elegir(casiSinPreventa(conDinero.length && r.probabilidad(0.6) ? conDinero : ps));
    const causa = (["error_inventario", "danada_antes_envio"] as const)[turno.causa++ % 2];
    // El destino solo cuenta con dinero de por medio (pagado o con el anticipo pagado).
    const destino = p.estado === "pendiente_pago" ? "ofrecer_eleccion" : DESTINOS[turno.destino++ % DESTINOS.length];
    const con =
      destino === "ofrecer_eleccion"
        ? null
        : destino === "fuera_del_sitio"
          ? { nota: "Se lo devolvimos desde el banco el mismo día", referencia: `SPEI-${MARCA}-${nRef++}` }
          : destino === "reembolso"
            ? { ...(await constancia()), clabe: r.elegir(CLABES_PRUEBA), titular: "Titular de Prueba", banco: "Banco de Prueba" }
            : await constancia();
    const res = await jefa.sb.rpc("cancelar_pedido_panel", {
      p_pedido_id: p.id,
      p_motivo: causa,
      p_destino: destino,
      p_constancia: con,
      p_nota_interna: null,
    });
    if (resultado(`cancela_tienda_${causa}`, res)) {
      // Sin dinero (nada pagado) no hay destino: la base responde destino null.
      const d = (res.data as { destino: string | null }).destino;
      if (d) hecho(`cancela_destino_${d}`);
    }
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
    // Las de contra entrega (con «efectivo») van primero la mitad de las veces: son pocas y sin ellas
    // el mes no llega a entregar dinero en el punto de entrega.
    const conEfectivo = cs.filter((k) => k.opciones.includes("efectivo"));
    const c = r.elegir(conEfectivo.length && r.probabilidad(0.5) ? conEfectivo : cs);
    const opciones = c.opciones.filter((o) => ["reembolso", "credito", "efectivo"].includes(o));
    if (!opciones.length) return true;
    const opcion = opciones.includes("efectivo") && r.probabilidad(0.65) ? "efectivo" : r.elegir(opciones);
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
    // Solo las que ya se pueden pagar: antes de disponible_desde (24 h para cambiar de opinión) la
    // base responde DISPONIBLE_DESDE_FUTURO y el panel no ofrece el botón.
    const cs = await q<{ id: string; medio: string | null }>(
      `select k.id, k.medio_devolucion as medio
         from public.compensaciones k join public.pedidos p on p.id = k.pedido_id
        where p.email like $1 and k.estado = 'por_transferir'
          and (k.disponible_desde is null or k.disponible_desde <= now())
        order by p.numero, k.creado_en, k.causa, k.monto_base`,
      [PATRON],
    );
    if (!cs.length) return false;
    // El efectivo se entrega en la siguiente vuelta al punto de entrega: va primero la mitad de las veces.
    const enEfectivo = cs.filter((k) => k.medio === "efectivo");
    const c = enEfectivo.length && r.probabilidad(0.5) ? r.elegir(enEfectivo) : r.elegir(cs);
    const efectivo = c.medio === "efectivo";
    // B7-ter T1 (D-a): no antes de la compra (al minuto), que puede ser de hace unos segundos.
    const [t] = await q<{ t: Date }>("select date_trunc('minute', now()) as t");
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
   * de esa preventa; el siguiente llega entre 5 y 8 días después (entre uno y otro, algunas piezas
   * llegan por partes en llegaPreventa).
   */
  async function embarquesDelDia(): Promise<void> {
    for (const v of await preventasPorLlegar()) {
      if ((embarque.get(v.variante_id) ?? Infinity) > dia) continue;
      embarque.set(v.variante_id, dia + r.entero(5, 8));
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

  /**
   * Plazo nuevo de la preventa (T&C 6.9, «No aplicamos esta pena…»), uno de cada tipo por pedido:
   *  - antes de la pena, al saldo de «prórroga» que está por vencer (o en la gracia); después lo paga;
   *  - después de la pena, sobre el saldo ya cerrado de un pedido al que se le retuvo (su aviso dice
   *    «retener»): se revierte la pena o, si la pieza ya no está, se le devuelve lo adelantado.
   */
  async function plazoNuevo(): Promise<boolean> {
    const antes = (
      await q<{ id: string; pago_id: string }>(
        `select p.id, g.id as pago_id from public.pedidos p
           join public.pagos g on g.pedido_id = p.id and g.concepto = 'saldo' and g.estado = 'pendiente'
                              and g.cerrado_en is null
          where p.email like $1 and p.estado = 'preventa_anticipo' and g.vence_en < now() + interval '3 days'
            and not exists (select 1 from public.comprobantes c
                             where c.pago_id = g.id and c.estado_revision = 'en_revision')
          order by p.numero`,
        [PATRON],
      )
    ).filter((c) => !conPlazoAntes.has(c.id) && destinoDe({ id: c.pago_id, concepto: "saldo" }) === "prorroga");
    const tras = (
      await q<{ id: string }>(
        `select p.id from public.pedidos p
          where p.email like $1
            and exists (select 1 from public.avisos a
                         where a.clave_idem = 'vencida:' || p.id and a.datos ->> 'regla' = 'retener')
            and exists (select 1 from public.pagos g
                         where g.pedido_id = p.id and g.concepto = 'saldo' and g.estado = 'pendiente'
                           and g.cerrado_motivo in ('preventa_vencida', 'mixto_vencido'))
          order by p.numero`,
        [PATRON],
      )
    ).filter((c) => !conPlazoTras.has(c.id));
    const candidatos = [...antes.map((c) => ({ id: c.id, tras: false })), ...tras.map((c) => ({ id: c.id, tras: true }))];
    if (!candidatos.length) return false;
    const c = r.elegir(candidatos);
    (c.tras ? conPlazoTras : conPlazoAntes).add(c.id);
    const res = await jefa.sb.rpc("dar_plazo_nuevo_preventa", {
      p_pedido_id: c.id,
      p_causa: "falla_nuestra",
      p_nota: "El sitio no dejó subir el comprobante",
    });
    // B7-bis T2: con la pena revertida (el saldo se reabrió), uno sí lo paga y otro no, en turnos.
    // Si la pieza ya no estaba (SIN_PENA_PREVENTA), se le devolvió lo adelantado: no hay saldo.
    if (
      resultado(c.tras ? "plazo_nuevo_tras_pena" : "plazo_nuevo_antes_de_pena", res) &&
      c.tras &&
      (res.data as { revertida?: boolean } | null)?.revertida &&
      turno.tras++ % 2 === 0
    ) {
      pagaTrasPena.add(c.id);
    }
    return true;
  }

  async function proveedorCancela(): Promise<boolean> {
    // Un renglón que no ha llegado, en turnos: de un pedido al que le queda algo más (la revocación
    // parcial del proveedor) o el último que le queda (el pedido entero se cae).
    const ps = await q<{ id: string; item_id: string; parcial: boolean }>(
      `select p.id, i.id as item_id,
              exists (select 1 from public.pedido_items o
                       where o.pedido_id = p.id and o.cancelado_en is null and o.id <> i.id) as parcial
         from public.pedidos p join public.pedido_items i on i.pedido_id = p.id
        where p.email like $1 and p.estado = 'preventa_anticipo'
          and i.es_preventa and i.cancelado_en is null and i.llegada_registrada_en is null
        order by p.numero, i.producto_nombre`,
      [PATRON],
    );
    if (!ps.length) return false;
    const deTurno = ps.filter((x) => x.parcial === (turno.proveedor++ % 2 === 0));
    const c = r.elegir(deTurno.length ? deTurno : ps);
    resultado(
      c.parcial ? "proveedor_cancela_un_renglon" : "proveedor_cancela",
      await jefa.sb.rpc("cancelar_preventa_renglones", {
        p_pedido_id: c.id,
        p_item_ids: [c.item_id],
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
    [28, comprar],
    [34, revisar],
    [10, subirComprobante],
    [2, meEscribio],
    [6, contraEntrega],
    [16, enviar],
    [3, cancelarClienta],
    [4, cancelarTienda],
    [4, regresoPaquete],
    [5, pedirDevolucion],
    [5, recibirDevolucion],
    [7, elegirCompensacion],
    [5, transferir],
    [5, llegaPreventa],
    [6, plazoNuevo],
    [2, proveedorCancela],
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
      const dondeEstamos = `semilla ${SEMILLA}, día ${dia}`;
      let rotas: string[];
      try {
        await embarquesDelDia();
        const n = r.entero(12, 18);
        for (let i = 0; i < n; i++) await unaAccion();
        await avisarListas();

        const { dia: procesos, cancelados_en_revision } = await pasarUnDia(PATRON);
        for (const [k, v] of Object.entries(procesos)) if (v > 0) hechos[`proceso_${k}`] = (hechos[`proceso_${k}`] ?? 0) + v;

        rotas = [
          ...cancelados_en_revision.map((x) => `${x}: el cron lo canceló con su comprobante a tiempo en revisión`),
          ...(await invariantesDelDia({ patron: PATRON, desde, variantes, cupones })),
        ];
      } catch (e) {
        // Una excepción fuera de resultado() (una consulta, la siembra de un comprobante…) también
        // dice dónde pasó.
        throw new Error(`${dondeEstamos}: ${(e as Error).message}`, { cause: e });
      }
      if (rotas.length || raros.length) console.log(`\n✗ ${dondeEstamos}\n  ${[...raros, ...rotas].join("\n  ")}`);
      expect(raros, `${dondeEstamos}: errores que no son de negocio o que su flujo no admite`).toEqual([]);
      expect(rotas, `${dondeEstamos}: invariantes rotas`).toEqual([]);
    }

    const balance = await balanceDinero(PATRON);
    const exacta = cuentaExacta(await dineroPorPedido(PATRON));
    const deLaBase = await flujosDeLaBase(PATRON);
    console.log(`\n──── SEMILLA ${SEMILLA} · ${DIAS} días en ${Math.round((Date.now() - inicio) / 1000)} s ────`);
    for (const [k, v] of Object.entries(hechos).sort()) console.log(`  ${k.padEnd(38)} ${v}`);
    console.log("\n  Contado en la base:");
    for (const [k, v] of Object.entries(deLaBase).sort()) console.log(`  ${k.padEnd(38)} ${v}`);
    console.log("\n  Errores de negocio (respuestas esperadas de la base):");
    for (const [k, v] of Object.entries(negocio).sort((a, b) => b[1] - a[1])) console.log(`    ${v}×  ${k}`);
    console.log(
      `\n  Dinero del mes: cobrado ${balance.cobrado.toFixed(2)} + saldo usado ${balance.saldoUsado.toFixed(2)}` +
        ` = ventas ${balance.ventas.toFixed(2)} + saldos emitidos ${balance.saldosEmitidos.toFixed(2)}` +
        ` + reembolsos ${balance.reembolsos.toFixed(2)} + pendientes ${balance.pendientes.toFixed(2)}` +
        `\n  Pedidos con su dinero en cuenta exacta: ${exacta.exacta}; solo entre 0 y el total: ${exacta.topes}`,
    );

    // El mes debió ejercitar de verdad cada flujo: lo que hizo la prueba (éxitos de cada llamada) y
    // lo que pasó en la base (los procesos del cron y las preventas).
    const FLUJOS = [
      "compra_transferencia_manual",
      "compra_contra_entrega",
      "compra_preventa",
      "compra_solo_preventa",
      "compra_con_cupon",
      "compra_con_saldo",
      "anticipo_de_mas",
      "canje_puntos",
      "comprobante_aprobado",
      "comprobante_rechazado",
      "comprobante_incompleto",
      "comprobante_de_la_clienta_aprobado",
      // B7-bis T2: sin comprobante de la clienta, el panel lo adjunta por su RPC.
      "comprobante_adjuntado_en_el_panel",
      "lo_vi_en_mi_banco",
      "subida_por_enlace",
      "subida_desde_su_cuenta",
      "pago_de_mas",
      "me_escribio",
      "contra_entrega_cobrada",
      "contra_entrega_entregada",
      "enviado",
      "entregado",
      "cancela_clienta",
      "cancela_tienda_error_inventario",
      "cancela_tienda_danada_antes_envio",
      "cancela_tienda_paquete_perdido",
      "cancela_tienda_paquete_regreso",
      "cancela_destino_ofrecer_eleccion",
      "cancela_destino_credito",
      "cancela_destino_reembolso",
      "cancela_destino_fuera_del_sitio",
      "regreso_paquete",
      "devolucion_pedida",
      "devolucion_recibida",
      "devolucion_con_descuento",
      "transferido",
      "entregado_en_efectivo",
      "llegada_preventa",
      "embarque_preventa",
      "ya_le_avise",
      "preventa_liquidada",
      "plazo_nuevo_antes_de_pena",
      "plazo_nuevo_tras_pena",
      "proveedor_cancela",
      "proveedor_cancela_un_renglon",
      "saldo_caduca",
      "proceso_liberados",
      "proceso_por_validar_vencidos",
    ];
    // Lo que pasó en la base (no basta con haber llamado): la pena con «retener» y el saldo a favor
    // de un pedido de solo preventa, el mixto que vence, la pena con el tope del anticipo mínimo y
    // el plazo nuevo antes y después de la pena.
    const DE_LA_BASE = [
      "vencida_retener",
      "vencida_saldo_a_favor",
      "mixto_vencido",
      "pena_anticipo_minimo",
      "plazo_nuevo_antes_de_pena",
      "plazo_nuevo_tras_pena",
      "subida_clienta",
    ];
    const sinEjercitar = [
      ...FLUJOS.filter((f) => !hechos[f]),
      ...DE_LA_BASE.filter((f) => !deLaBase[f]).map((f) => `${f} (en la base)`),
    ];
    // B7-bis T2: si el plazo nuevo después de la pena la revirtió (la pieza seguía apartada y el
    // saldo se reabrió), el primero de esos saldos se paga. Sin pena revertida en el mes (la pieza
    // ya no estaba y se devolvió lo adelantado) no hay saldo reabierto que pagar.
    if (deLaBase.pena_revertida && !deLaBase.preventa_liquidada_tras_pena)
      sinEjercitar.push("preventa_liquidada_tras_pena (en la base)");
    if (!Object.keys(hechos).some((k) => k.startsWith("elige_"))) sinEjercitar.push("elige_*");
    if (SEMILLAS_DE_REFERENCIA.includes(SEMILLA)) {
      expect(sinEjercitar, `semilla ${SEMILLA}: flujos que el mes no ejercitó`).toEqual([]);
    } else if (sinEjercitar.length) {
      console.log(`\n  Aviso: la semilla ${SEMILLA} no llegó a ejercitar ${sinEjercitar.join(", ")}`);
    }
    expect(Date.now() - inicio, "menos de 10 minutos").toBeLessThan(600_000);
  }, 900_000);
});
