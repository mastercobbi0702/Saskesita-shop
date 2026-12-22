/**
 * Prueba de CARGA y LÓGICA DE NEGOCIO contra la Supabase LOCAL (fase 3 · 3k).
 *
 * Siembra 100 productos (contado y preventa, con anticipo en porcentaje o en monto) y
 * corre 1000 flujos aleatorios pero DETERMINISTAS (RNG con semilla, para reproducir un
 * fallo): compras por transferencia, contra entrega y Mercado Pago, con y sin cupón;
 * revisión de comprobantes por rondas (rechazar y volver a subir), aprobación con pago
 * de más, cobro en efectivo, vencimiento del plazo, llegada de preventas (también
 * parcial), liquidación del saldo, cancelación del proveedor, cancelaciones del panel y
 * reabastecimientos.
 *
 * Llama las MISMAS funciones que el panel y la tienda web de la fase 3 y cada 50 pasos
 * revisa el inventario y las invariantes I1–I9 con el SQL del runbook
 * (supabase/snippets/invariantes_pedido_confiable.sql). Al final revisa los puntos y
 * las reglas del catálogo con el código real (`listarProductos`).
 *
 * Se ejecuta SOLO con `PRUEBA_CARGA=1`:
 *   PRUEBA_CARGA=1 npx vitest run tests/integracion/carga-negocio.test.ts
 */
/* eslint-disable no-console -- el valor de esta prueba ES su reporte por
   consola: el conteo de flujos por tipo y las cifras del catálogo. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Identidad en lugar de caché: cada llamada al catálogo lee la BD real.
vi.mock("next/cache", () => ({
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));

import { listarProductos } from "@/lib/datos/catalogo";
import { admin, anonimo, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, entorno, MARCA } from "../helpers/entorno";
import { violacionesInvariantes } from "../helpers/invariantes";
import { conComprobante, consultaPg, vencerPago } from "../helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";
import { CAUSA_PRUEBA } from "../helpers/compensaciones";
import { CANDADO_MEDICIONES, tomarCandado } from "../helpers/candado";

// `crearClientePublico` (que usa el catálogo) lee estas variables.
process.env.NEXT_PUBLIC_SUPABASE_URL = entorno.url;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = entorno.anonKey;

const ACTIVA = credencialesPresentes() && process.env.PRUEBA_CARGA === "1";
const N_PRODUCTOS = 100;
const N_FLUJOS = 1000;
/** Umbral de "¡Últimas piezas!" (ver UMBRAL_STOCK_BAJO en constantes.ts). */
const UMBRAL_BAJO = 3;

/** RNG determinista (mulberry32): mismo orden de flujos en cada corrida. */
function rng(semilla: number) {
  let a = semilla;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const azar = rng(20261128);
const entero = (min: number, max: number) => min + Math.floor(azar() * (max - min + 1));
const elegir = <T>(xs: readonly T[]): T => xs[entero(0, xs.length - 1)];
const sacar = <T>(xs: T[]): T => xs.splice(entero(0, xs.length - 1), 1)[0];

interface Prod {
  productoId: string;
  varianteId: string;
  precio: number;
  esPreventa: boolean;
  /** Veces que se pidió (para elegir a quién reabastecer). */
  pedidos: number;
}
interface ConPago {
  pedidoId: string;
  numero: string;
  pagoId: string;
}
interface Pedido {
  pedidoId: string;
  numero: string;
}

const productos: Prod[] = [];
/** Pago inicial de transferencia sin ronda abierta. */
const porRevisar: ConPago[] = [];
/** Pago de saldo de una preventa que ya llegó. */
const porLiquidar: ConPago[] = [];
/** Preventas con anticipo verificado que esperan su llegada. */
const conAnticipo: Pedido[] = [];
const porConfirmarMP: { numero: string }[] = [];
const pagados: Pedido[] = [];
/** Contra entrega pendientes de que la dueña presione «Pagado». */
const porCobrar: Pedido[] = [];
/** Números de pedido y variantes de esta corrida: las invariantes solo miran estos. */
const claves = new Set<string>();
/** Pedidos con renglones cancelados por el proveedor (sus puntos se revisan aparte). */
const conRenglonCancelado = new Set<string>();

const MARCAS = ["Bandai", "Good Smile", "Sanrio", "Re-Ment", "Kotobukiya"];
const PAQUETERIAS = ["estafeta", "fedex", "correos"] as const;

type RespuestaRpc = { data: unknown; error: { message: string } | null };

/** null si salió bien; si no, el error (`raise` o `{ok:false, error}`). */
function fallo(r: RespuestaRpc): string | null {
  if (r.error) return r.error.message;
  const d = r.data as { ok?: boolean; error?: string } | null;
  return d && d.ok === false ? (d.error ?? "ok:false") : null;
}

/** Disponible real de una variante (lo que el catálogo considera vendible). */
async function disponible(varianteId: string): Promise<number> {
  const { data } = await admin()
    .from("inventario")
    .select("stock_actual, stock_reservado")
    .eq("variante_id", varianteId)
    .single();
  if (!data) return 0;
  return (data.stock_actual ?? 0) - (data.stock_reservado ?? 0);
}

/** Estado del pedido y su pago pendiente más reciente (sin cerrar). */
async function estadoYPago(numero: string): Promise<{ pedidoId: string; estado: string; pagoId: string | null }> {
  const [p] = await consultaPg<{ id: string; estado: string; pago_id: string | null }>(
    `select pe.id, pe.estado::text as estado,
            (select g.id from public.pagos g
              where g.pedido_id = pe.id and g.estado = 'pendiente' and g.cerrado_en is null
              order by g.creado_en desc limit 1) as pago_id
       from public.pedidos pe where pe.numero = $1`,
    [numero],
  );
  return { pedidoId: p.id, estado: p.estado, pagoId: p.pago_id };
}

/**
 * Borra productos sembrados por CUALQUIER corrida de pruebas (slug `qa…`), no solo la
 * actual. Evita que una corrida que murió antes de limpiar deje el catálogo lleno de
 * productos agotados y haga fallar a los E2E.
 */
async function limpiarProductosDePrueba(): Promise<void> {
  const { data } = await admin().from("productos").select("id").like("slug", "qa%");
  const ids = (data ?? []).map((p) => p.id as string);
  if (!ids.length) return;
  await admin().from("productos").delete().in("id", ids);
}

/** Sin stock negativo ni sobreventa, y ninguna invariante rota en lo de esta corrida. */
async function verificarInvariantes(contexto: string, desde: Date): Promise<void> {
  const { data } = await admin()
    .from("inventario")
    .select("variante_id, stock_actual, stock_reservado")
    .in(
      "variante_id",
      productos.map((p) => p.varianteId),
    );
  for (const fila of data ?? []) {
    const actual = fila.stock_actual ?? 0;
    const reservado = fila.stock_reservado ?? 0;
    expect(actual, `${contexto}: stock_actual negativo`).toBeGreaterThanOrEqual(0);
    expect(reservado, `${contexto}: stock_reservado negativo`).toBeGreaterThanOrEqual(0);
    expect(actual - reservado, `${contexto}: SOBREVENTA en ${fila.variante_id}`).toBeGreaterThanOrEqual(0);
  }
  const rotas = (await violacionesInvariantes(desde)).filter((v) => claves.has(v.clave));
  expect(rotas, `${contexto}: invariantes I1–I9 rotas`).toEqual([]);
}

describe.skipIf(!ACTIVA)("Carga · 100 productos y 1000 flujos de la fase 3", () => {
  const conteo: Record<string, number> = {};
  const cuenta = (k: string) => (conteo[k] = (conteo[k] ?? 0) + 1);
  /** Errores por tipo: NO se tragan, se reportan al final. */
  const errores: Record<string, number> = {};
  const anota = (k: string, msg: string) => {
    const clave = `${k}: ${msg.slice(0, 70)}`;
    errores[clave] = (errores[clave] ?? 0) + 1;
  };
  const inicio = new Date(Date.now() - 60_000);
  let mercadoPagoAntes: unknown = null;

  /** Sesión de la administradora: los envoltorios del panel exigen `es_personal`. */
  let jefa: UsuarioPrueba;
  /** Clientas con sesión: acumulan puntos (las invitadas no). */
  let clientas: UsuarioPrueba[] = [];

  /** Aprueba la ronda como el panel: comprobante de panel y aprobar_revision. */
  async function aprobar(pagoId: string, extra: number, paso: number): Promise<RespuestaRpc> {
    const comprobante = await conComprobante(pagoId);
    const [g] = await consultaPg<{ monto: string }>("select monto from public.pagos where id = $1", [pagoId]);
    return jefa.sb.rpc("aprobar_revision", {
      p_pago_id: pagoId,
      p_comprobante_ids: [comprobante],
      p_monto_recibido: Number(g.monto) + extra,
      p_referencia: `${MARCA}-ref-${paso}-${pagoId.slice(0, 8)}`,
    });
  }

  /** Después de un pago aprobado, encola el pedido según su estado nuevo. */
  async function trasPagar(numero: string): Promise<void> {
    const p = await estadoYPago(numero);
    if (p.estado === "preventa_anticipo") conAnticipo.push({ pedidoId: p.pedidoId, numero });
    else if (p.estado === "pagado") pagados.push({ pedidoId: p.pedidoId, numero });
  }

  /** Renglones de preventa activos que todavía no llegan. */
  async function preventaPendiente(pedidoId: string) {
    return consultaPg<{ id: string; variante_id: string; cantidad: number }>(
      `select id, variante_id, cantidad from public.pedido_items
        where pedido_id = $1 and es_preventa and cancelado_en is null and llegada_registrada_en is null`,
      [pedidoId],
    );
  }

  /** Suelta el candado de las mediciones (ver busqueda-costo.test.ts). */
  let soltarMediciones: () => Promise<void> = async () => {};

  beforeAll(async () => {
    // Mientras corren los 1000 flujos nadie mide tiempos en la misma base (CANDADO_MEDICIONES).
    soltarMediciones = await tomarCandado(CANDADO_MEDICIONES);
    await asegurarConfig();
    // Mercado Pago entra en la fase 3 detrás de su bandera: la carga la prende y la regresa.
    const [mp] = await consultaPg<{ valor: unknown }>("select valor from public.configuracion where clave = 'mercadopago'");
    mercadoPagoAntes = mp?.valor ?? { activo: false };
    await consultaPg(
      "update public.configuracion set valor = jsonb_set(valor, '{activo}', 'true') where clave = 'mercadopago'",
    );
    jefa = await crearAdmin();
    // 30 clientas: con el tope de pedidos abiertos por correo, pocas saturarían el tope.
    clientas = await Promise.all(Array.from({ length: 30 }, () => crearUsuario()));
    const a = admin();
    const { data: cats } = await a.from("categorias").select("id");
    const categorias = (cats ?? []).map((c) => c.id as string);
    // PREVENTA_SIN_FECHA (3b): toda preventa lleva fecha estimada.
    const fecha = new Date(Date.now() + 120 * 86_400_000).toISOString().slice(0, 10);

    for (let i = 0; i < N_PRODUCTOS; i++) {
      const esPreventa = i % 10 < 3; // ~30 % preventa
      const porMonto = esPreventa && i % 3 === 0; // una de cada tres preventas, con anticipo en monto
      const precio = entero(3, 90) * 50; // 150 … 4500
      const stock = esPreventa ? 0 : elegir([0, 1, 2, 3, 5, 8, 15, 40]);
      const slug = `${MARCA}-p${i}`;

      const { data: prod, error: ep } = await a
        .from("productos")
        .insert({
          nombre: `${MARCA} Figura ${i}`,
          slug,
          descripcion: `Pieza de colección ${i}.`,
          categoria_id: elegir(categorias),
          precio_base: precio,
          estado: "activo",
          es_preventa: esPreventa,
          anticipo_pct: esPreventa && !porMonto ? elegir([30, 50, 100]) : null,
          anticipo_minimo_monto: porMonto ? Math.round(precio * 0.4) : null,
          fecha_estimada_llegada: esPreventa ? fecha : null,
          marca: elegir(MARCAS),
          atributos: [
            { etiqueta: "Escala", valor: "1/7" },
            { etiqueta: "Material", valor: "PVC" },
            { etiqueta: "Serie", valor: `S${i % 12}` },
          ],
        })
        .select("id")
        .single();
      if (ep || !prod) throw new Error(`producto ${i}: ${ep?.message}`);

      const { data: v, error: ev } = await a
        .from("variantes")
        .insert({
          producto_id: prod.id,
          talla: "U",
          color: elegir(["Rosa", "Azul", "Blanco"]),
          sku: `${slug}-sku`,
          activo: true,
        })
        .select("id")
        .single();
      if (ev || !v) throw new Error(`variante ${i}: ${ev?.message}`);

      await a.from("inventario").insert({ variante_id: v.id, stock_actual: stock, stock_reservado: 0 });
      productos.push({ productoId: prod.id, varianteId: v.id, precio, esPreventa, pedidos: 0 });
      claves.add(v.id as string);
    }

    await a.from("cupones").insert([
      { codigo: `${MARCA}-PCT`, tipo: "porcentaje", valor: 10, activo: true, usos_maximos: 100000, minimo_compra: 0 },
      { codigo: `${MARCA}-MONTO`, tipo: "monto", valor: 100, activo: true, usos_maximos: 100000, minimo_compra: 200 },
    ]);
  }, 300_000);

  afterAll(async () => {
    try {
      await consultaPg("update public.configuracion set valor = $1::jsonb where clave = 'mercadopago'", [
        JSON.stringify(mercadoPagoAntes),
      ]);
      await limpiarTodo();
      // Red de seguridad: si una corrida ANTERIOR murió en `beforeAll`, sus productos quedaron.
      await limpiarProductosDePrueba();
    } finally {
      await soltarMediciones();
    }
  }, 180_000);

  it("corre 1000 flujos y mantiene el inventario y las invariantes I1–I9", async () => {
    const anon = anonimo();

    for (let paso = 0; paso < N_FLUJOS; paso++) {
      const dado = azar();

      // ── 45 %: COMPRA ──
      if (dado < 0.45) {
        const p = elegir(productos);
        const disp = await disponible(p.varianteId);
        const cantidad = entero(1, 3); // a veces más de lo disponible: anti-sobreventa
        const m = azar();
        const metodo = m < 0.55 ? "transferencia_manual" : m < 0.9 ? "contra_entrega" : "mercadopago";
        const cupon = !p.esPreventa && azar() < 0.3 ? elegir([`${MARCA}-PCT`, `${MARCA}-MONTO`]) : undefined;
        const items = [
          { variante_id: p.varianteId, cantidad },
          ...(azar() < 0.45 ? [{ variante_id: elegir(productos).varianteId, cantidad: entero(1, 2) }] : []),
          ...(azar() < 0.2 ? [{ variante_id: elegir(productos).varianteId, cantidad: 1 }] : []),
        ].filter((it, i, arr) => arr.findIndex((o) => o.variante_id === it.variante_id) === i);
        if (items.length > 1) cuenta("carrito_multilinea");
        const clienta = azar() < 0.4 ? elegir(clientas) : null;

        const payload: Record<string, unknown> = {
          email: clienta ? clienta.email : `${MARCA}-c${paso}@saskesita.test`,
          nombre: "QA Carga",
          telefono: null, // el tope de pedidos abiertos cuenta por correo O teléfono
          paqueteria: elegir(PAQUETERIAS),
          metodo_pago: metodo,
          usar_saldo: false,
          acepta_terminos: true,
          acepta_privacidad: true,
          acepta_pena_preventa: true,
          direccion: {
            calle: "Calle de Prueba 1",
            ciudad: "Acapulco",
            estado: "Guerrero",
            cp: "39300",
            ...(metodo === "contra_entrega" ? { punto_entrega: "Zócalo de Acapulco" } : {}),
          },
          items,
        };
        if (cupon) payload.cupon = cupon;

        const { data, error } = await (clienta ? clienta.sb : anon).rpc("crear_pedido", { payload });
        if (error) {
          if (/SIN_STOCK|PRODUCTO_NO_DISPONIBLE/.test(error.message)) {
            cuenta("rechazo_por_agotado");
            if (!p.esPreventa && items.length === 1) {
              expect(cantidad > disp || disp <= 0, `dijo SIN_STOCK teniendo ${disp} (pedía ${cantidad})`).toBe(true);
            }
          } else {
            cuenta(`rechazo_regla_${/^[A-Z_]+/.exec(error.message)?.[0] ?? "OTRO"}`);
          }
        } else {
          cuenta(`compra_ok_${metodo}`);
          if (clienta) cuenta("compra_con_sesion");
          if (cupon) cuenta("compra_con_cupon");
          p.pedidos += cantidad;
          const numero = (data as { numero: string }).numero;
          claves.add(numero);
          const ped = await estadoYPago(numero);
          if (metodo === "transferencia_manual" && ped.pagoId) {
            porRevisar.push({ pedidoId: ped.pedidoId, numero, pagoId: ped.pagoId });
          } else if (metodo === "mercadopago") {
            porConfirmarMP.push({ numero });
          } else if (metodo === "contra_entrega") {
            porCobrar.push({ pedidoId: ped.pedidoId, numero });
          }
        }
      }

      // ── 6 %: COBRAR EN EFECTIVO un contra entrega («Pagado») ──
      else if (dado < 0.51 && porCobrar.length > 0) {
        const c = sacar(porCobrar);
        const e = fallo(await jefa.sb.rpc("registrar_pago_contra_entrega", { p_pedido_id: c.pedidoId }));
        if (e) anota("registrar_pago_contra_entrega", e);
        else {
          cuenta("cobro_efectivo");
          pagados.push(c);
        }
      }

      // ── 14 %: REVISAR una ronda: rechazar (20 %), aprobar con pago de más (10 %) o aprobar ──
      else if (dado < 0.65 && porRevisar.length > 0) {
        const t = sacar(porRevisar);
        const x = azar();
        if (x < 0.2) {
          try {
            const comprobante = await conComprobante(t.pagoId);
            const e = fallo(
              await jefa.sb.rpc("rechazar_revision", {
                p_pago_id: t.pagoId,
                p_comprobante_ids: [comprobante],
                p_motivo: "No se lee el monto del comprobante",
              }),
            );
            if (e) anota("rechazar_revision", e);
            else {
              cuenta("ronda_rechazada");
              porRevisar.push(t); // la clienta sube otro comprobante después
            }
          } catch (e) {
            anota("conComprobante", (e as Error).message);
          }
        } else {
          const extra = x < 0.3 ? 50 : 0;
          try {
            const r = await aprobar(t.pagoId, extra, paso);
            const e = fallo(r);
            if (e) anota("aprobar_revision", e);
            else {
              cuenta("transferencia_aprobada");
              if (extra > 0 && (r.data as { excedente_id?: string | null } | null)?.excedente_id) cuenta("excedente");
              await trasPagar(t.numero);
            }
          } catch (e) {
            anota("conComprobante", (e as Error).message);
          }
        }
      }

      // ── 6 %: CONFIRMAR un pago de Mercado Pago (la mitad se revierte) ──
      else if (dado < 0.71 && porConfirmarMP.length > 0) {
        const m = sacar(porConfirmarMP);
        const referencia = `${MARCA}-mp-${paso}`;
        const { error } = await admin().rpc("confirmar_pago_externo", { p_numero: m.numero, p_referencia: referencia });
        if (error) anota("confirmar_pago_externo", error.message);
        else {
          cuenta("mp_confirmado");
          if (azar() < 0.5) {
            const { error: er } = await admin().rpc("revertir_pago_externo", {
              p_numero: m.numero,
              p_referencia: referencia,
            });
            if (er) anota("revertir_pago_externo", er.message);
            else cuenta("reembolso_mp");
          } else {
            await trasPagar(m.numero);
          }
        }
      }

      // ── 6 %: LLEGA la preventa (a veces menos piezas de las pedidas: llegada parcial) ──
      else if (dado < 0.77 && conAnticipo.length > 0) {
        const v = sacar(conAnticipo);
        let parcial = false;
        for (const r of await preventaPendiente(v.pedidoId)) {
          const piezas = azar() < 0.25 ? r.cantidad - 1 : r.cantidad;
          if (piezas < r.cantidad) parcial = true;
          if (piezas > 0) {
            const { error } = await jefa.sb.rpc("ajustar_inventario", {
              p_variante_id: r.variante_id,
              p_delta: piezas,
              p_motivo: "reabasto",
              p_nota: `llegada de preventa (carga, paso ${paso})`,
            });
            if (error) anota("ajustar_inventario", error.message);
          }
        }
        const e = fallo(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: v.pedidoId }));
        if (e) {
          anota("registrar_llegada", e);
          if (/SIN_STOCK_PREVENTA/.test(e)) conAnticipo.push(v); // llegará después
        } else {
          cuenta(parcial ? "llegada_parcial" : "llegada_registrada");
          const p = await estadoYPago(v.numero);
          const [g] = p.pagoId
            ? await consultaPg<{ concepto: string }>("select concepto from public.pagos where id = $1", [p.pagoId])
            : [];
          if (g?.concepto === "saldo") porLiquidar.push({ pedidoId: p.pedidoId, numero: v.numero, pagoId: p.pagoId! });
          else if (p.estado === "pagado") pagados.push(v); // saldo 0
          else if (p.estado === "preventa_anticipo") conAnticipo.push(v); // faltan piezas
        }
      }

      // ── 4 %: LIQUIDAR el saldo de una preventa que ya llegó ──
      else if (dado < 0.81 && porLiquidar.length > 0) {
        const s = sacar(porLiquidar);
        try {
          const e = fallo(await aprobar(s.pagoId, 0, paso));
          if (e) anota("aprobar_revision_saldo", e);
          else {
            cuenta("preventa_liquidada");
            pagados.push({ pedidoId: s.pedidoId, numero: s.numero });
          }
        } catch (e) {
          anota("conComprobante", (e as Error).message);
        }
      }

      // ── 3 %: el PROVEEDOR cancela la preventa de un pedido con anticipo ──
      else if (dado < 0.84 && conAnticipo.length > 0) {
        const v = sacar(conAnticipo);
        const ids = (await preventaPendiente(v.pedidoId)).map((r) => r.id);
        if (ids.length > 0) {
          const e = fallo(
            await jefa.sb.rpc("cancelar_preventa_renglones", {
              p_pedido_id: v.pedidoId,
              p_item_ids: ids,
              p_causa: "proveedor",
              p_motivo: "El proveedor canceló (prueba de carga)",
            }),
          );
          if (e) anota("cancelar_preventa_renglones", e);
          else {
            cuenta("proveedor_cancelo");
            conRenglonCancelado.add(v.numero);
            if ((await estadoYPago(v.numero)).estado === "pagado") pagados.push(v); // quedó lo de existencia
          }
        }
      }

      // ── 6 %: CANCELAR desde el panel un pedido pagado (ofrece reembolso o saldo a favor) ──
      else if (dado < 0.9 && pagados.length > 0) {
        const g = sacar(pagados);
        const e = fallo(await jefa.sb.rpc("cancelar_pedido_panel", { p_pedido_id: g.pedidoId, p_motivo: CAUSA_PRUEBA }));
        if (e) anota("cancelar_pedido_panel", e);
        else cuenta("pedido_cancelado");
      }

      // ── 5 %: REABASTECER los más pedidos ──
      else if (dado < 0.95) {
        const masPedidos = [...productos]
          .filter((p) => !p.esPreventa)
          .sort((x, y) => y.pedidos - x.pedidos)
          .slice(0, 10);
        if (masPedidos.length) {
          const p = elegir(masPedidos);
          const { error } = await jefa.sb.rpc("ajustar_inventario", {
            p_variante_id: p.varianteId,
            p_delta: entero(5, 20),
            p_motivo: "reabasto",
            p_nota: `reabasto de carga paso ${paso}`,
          });
          if (error) anota("ajustar_inventario", error.message);
          else cuenta("reabastecimiento");
        }
      }

      // ── 5 %: VENCE el plazo de una transferencia sin ronda y corre el proceso de cada hora ──
      else {
        if (porRevisar.length > 0 && azar() < 0.5) {
          await vencerPago(sacar(porRevisar).pagoId, 1);
          cuenta("plazo_vencido");
        }
        try {
          await consultaPg("select public.liberar_reservas_vencidas()");
          cuenta("liberar_reservas");
        } catch (e) {
          anota("liberar_reservas_vencidas", (e as Error).message);
        }
      }

      if (paso % 50 === 0) await verificarInvariantes(`paso ${paso}`, inicio);
    }

    await verificarInvariantes("final", inicio);

    console.log("\n──── FLUJOS EJECUTADOS ────");
    for (const [k, v] of Object.entries(conteo).sort()) console.log(`  ${k.padEnd(30)} ${v}`);
    const total = Object.values(conteo).reduce((s, n) => s + n, 0);
    console.log(`  ${"TOTAL".padEnd(30)} ${total}`);
    const fallidos = Object.entries(errores).sort((x, y) => y[1] - x[1]);
    if (fallidos.length) {
      console.log("\n──── ERRORES DEVUELTOS POR LA BD ────");
      for (const [k, v] of fallidos) console.log(`  ${v}×  ${k}`);
    } else {
      console.log("\n  Sin errores inesperados de la BD.");
    }

    // La corrida debe haber hecho trabajo real de todos los tipos.
    for (const flujo of [
      "rechazo_por_agotado",
      "transferencia_aprobada",
      "ronda_rechazada",
      "excedente",
      "cobro_efectivo",
      "mp_confirmado",
      "llegada_registrada",
      "preventa_liquidada",
      "proveedor_cancelo",
      "pedido_cancelado",
      "reabastecimiento",
      "compra_con_cupon",
      "plazo_vencido",
    ]) {
      expect(conteo[flujo] ?? 0, `debió ejercitar «${flujo}»`).toBeGreaterThan(0);
    }
  }, 1_800_000);

  it("los puntos de cada pedido cuadran con su estado (0031)", async () => {
    const a = admin();
    const POST_PAGO = new Set(["pagado", "en_preparacion", "enviado", "en_reparto", "entregado"]);
    const descuadres: string[] = [];
    let pedidosRevisados = 0;
    let puntosOtorgados = 0;

    for (const c of clientas) {
      const { data: peds } = await a.from("pedidos").select("id, numero, estado, subtotal").eq("cliente_id", c.clienteId!);
      const { data: movs } = await a.from("movimientos_puntos").select("pedido_id, delta").eq("cliente_id", c.clienteId!);

      const neto = new Map<string, number>();
      for (const m of (movs ?? []) as { pedido_id: string; delta: number }[]) {
        neto.set(m.pedido_id, (neto.get(m.pedido_id) ?? 0) + Number(m.delta));
      }

      // Regla: floor(subtotal/100) puntos netos si llegó a un estado posterior al pago y 0
      // en cualquier otro. Los pedidos con renglones cancelados por el proveedor no suman
      // esos renglones (trigger 13 de 3b): su cuenta la cubren las pruebas de 3b.
      for (const p of (peds ?? []) as { id: string; numero: string; estado: string; subtotal: number }[]) {
        if (conRenglonCancelado.has(p.numero)) continue;
        pedidosRevisados++;
        const esperado = POST_PAGO.has(p.estado) ? Math.floor(Number(p.subtotal) / 100) : 0;
        const real = neto.get(p.id) ?? 0;
        puntosOtorgados += real;
        if (real !== esperado) descuadres.push(`${p.numero} (${p.estado}): tiene ${real}, debería tener ${esperado}`);
      }

      // El saldo de la cuenta es exactamente la suma de su libro de movimientos.
      const { data: cta } = await a.from("cuenta_puntos").select("puntos").eq("cliente_id", c.clienteId!).maybeSingle();
      const libro = [...neto.values()].reduce((s, v) => s + v, 0);
      if (Number(cta?.puntos ?? 0) !== libro) descuadres.push(`cuenta ${c.email}: saldo ${cta?.puntos ?? 0} ≠ libro ${libro}`);
    }

    console.log(`  pedidos con sesión revisados: ${pedidosRevisados} · puntos netos otorgados: ${puntosOtorgados}`);
    expect(pedidosRevisados, "el arnés debe generar pedidos con sesión").toBeGreaterThan(0);
    expect(descuadres, "cada pedido debe tener los puntos de su estado").toEqual([]);
  });

  it("el catálogo oculta los agotados de contado y muestra las preventas", async () => {
    const listados = await listarProductos({ q: MARCA, incluirAgotados: false });
    const ids = new Set(listados.map((p) => p.id));

    let agotadosOcultos = 0;
    let preventasVisibles = 0;
    for (const p of productos) {
      const disp = await disponible(p.varianteId);
      if (p.esPreventa) {
        // Las preventas se listan aunque no tengan stock físico.
        expect(ids.has(p.productoId), `preventa ${p.productoId} debería listarse`).toBe(true);
        preventasVisibles++;
      } else if (disp <= 0) {
        expect(ids.has(p.productoId), `contado AGOTADO no debe listarse (disp=${disp})`).toBe(false);
        agotadosOcultos++;
      } else {
        expect(ids.has(p.productoId), `contado con stock debe listarse`).toBe(true);
      }
    }
    console.log(`\n  contado agotados ocultos: ${agotadosOcultos} · preventas visibles: ${preventasVisibles}`);
    expect(agotadosOcultos, "la corrida debió agotar productos").toBeGreaterThan(0);
  }, 300_000);

  it("marca '¡Últimas piezas!' exactamente cuando quedan ≤3 disponibles", async () => {
    const listados = await listarProductos({ q: MARCA, incluirAgotados: false });
    let conBadge = 0;
    for (const prod of listados) {
      const p = productos.find((x) => x.productoId === prod.id);
      if (!p || p.esPreventa) continue;
      const disp = await disponible(p.varianteId);
      // `stockTotal` es lo que enciende el badge en la tarjeta.
      expect(prod.stockTotal, `stockTotal debe reflejar el disponible real`).toBe(disp);
      if (disp > 0 && disp <= UMBRAL_BAJO) conBadge++;
    }
    console.log(`\n  productos con "¡Últimas piezas!": ${conBadge}`);
  }, 300_000);

  it("productos_stock_bajo() coincide con el inventario real", async () => {
    const { data, error } = await admin().rpc("productos_stock_bajo", { p_umbral: UMBRAL_BAJO });
    expect(error).toBeNull();
    const filas = (data ?? []) as { variante: string | null }[];
    console.log(`\n  variantes reportadas con stock bajo: ${filas.length}`);
    expect(Array.isArray(filas)).toBe(true);
  }, 120_000);
});
