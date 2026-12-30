"use server";

import { exigirMismoOrigen } from "@/lib/seguridad/origen";
import { createClient } from "@/lib/supabase/server";
import { updateTag } from "next/cache";
import type { Paqueteria } from "@/types/database";
import type { MedioConstancia } from "./acciones-cancelacion";
import { contarPreventasAbiertas } from "./productos-admin";
import { avisarDespues, esPersonal, fallo, resolverRpc, type ResultadoPanel } from "./resultado-panel";

/**
 * Server Actions de las preventas del panel. Envuelven RPC de 3d que revisan el
 * rol en la BD y encolan sus avisos (ninguna manda correo directo, spec §3.8).
 * Se fueron «marcar preventa lista» (con su correo directo y su botón: «Registrar
 * llegada» por renglón la sustituye) y el pago del saldo de la clienta (ya no
 * liquida en la tienda web).
 */

/**
 * «Ya le avisé por WhatsApp» (spec §3.6): fija el plazo de 7 días de un saldo
 * que esperaba aviso y encola `preventa_llego` (sin el correo no hay pena, A.3).
 */
export async function iniciarPlazoLiquidacionAction(
  pagoId: string,
  pedidoId: string,
): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc(await supabase.rpc("iniciar_plazo_liquidacion", { p_pago_id: pagoId }));
  if (r.ok) avisarDespues(pedidoId);
  return r;
}

/**
 * «Registrar llegada» por renglón (spec §8.4, §3.6): aparta las piezas sin
 * arrancar el plazo; si ya llegó todo lo activo, el pedido pasa a «lista».
 */
export async function registrarLlegadaAction(pedidoId: string, itemIds: string[]): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("registrar_llegada", { p_pedido_id: pedidoId, p_item_ids: itemIds }),
  );
  if (r.ok) {
    updateTag("productos");
    avisarDespues(pedidoId);
  }
  return r;
}

/**
 * «Cancelar preventa (proveedor / retraso)» (solo administradora; §9.5). B4 T13: la clienta lee la
 * etiqueta fija de la causa (T&C 6.10 y 6.11, 0048 §10.4); la nota es interna, opcional y de hasta
 * 500 caracteres: queda en la bitácora (la RPC la recibe en p_motivo).
 */
export async function cancelarPreventaAction(e: {
  pedidoId: string;
  itemIds: string[];
  causa: "proveedor" | "retraso";
  notaInterna?: string;
}): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("cancelar_preventa_renglones", {
      p_pedido_id: e.pedidoId,
      p_item_ids: e.itemIds,
      p_causa: e.causa,
      p_motivo: (e.notaInterna ?? "").trim(),
    }),
  );
  if (r.ok) {
    updateTag("productos");
    avisarDespues(e.pedidoId);
  }
  return r;
}

/**
 * La clienta pidió que le enviemos ya lo de existencia de un carrito mixto
 * atrasado (A.1.1, decisión 7: ella paga ese envío extra).
 */
export async function registrarPedidoExistenciaAction(e: {
  pedidoId: string;
  /** "whatsapp", "correo" o "chat:<id>" (P6, diseño 17.2): con un mensaje, la hora la pone la base. */
  origen: MedioConstancia;
  /** ISO; nulo = ahora: lo pone la base (B7-quater T1, [7]); con un mensaje, la hora del mensaje. */
  avisadoEn: string | null;
  nota: string;
}): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("enviar_existencia_mixto", {
      p_pedido_id: e.pedidoId,
      p_origen: e.origen,
      p_avisado_en: e.avisadoEn ?? (null as unknown as string),
      p_nota: e.nota.trim(),
    }),
  );
  if (r.ok) avisarDespues(e.pedidoId);
  return r;
}

/** «Enviar lo de existencia»: guía del primer paquete; encola `existencia_enviada`. */
export async function enviarLoDeExistenciaAction(e: {
  pedidoId: string;
  paqueteria: Paqueteria;
  guia: string;
}): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("enviar_lo_de_existencia", {
      p_pedido_id: e.pedidoId,
      p_paqueteria: e.paqueteria,
      p_guia: e.guia.trim(),
    }),
  );
  if (r.ok) avisarDespues(e.pedidoId);
  return r;
}

/**
 * «Lo de existencia ya se entregó» (B4 T10, C/H8; D12): fija `existencia_entregada_en` si la
 * clienta no tocó «Ya las recibí»; desde ahí corren sus 5 días hábiles para devolver esas piezas.
 * Idempotente. No encola avisos (D13: «Mi pedido» muestra la fecha) ni toca el catálogo.
 */
export async function marcarExistenciaEntregadaAction(pedidoId: string): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  return resolverRpc(await supabase.rpc("marcar_existencia_entregada", { p_pedido_id: pedidoId }));
}

// ---------------------------------------------------------------------------
// Fase 5 · pantalla «Preventas» (spec preventas §3 a §6). El rol lo revisa la BD
// en cada RPC; «Cerrar ahora» y «Pasar a existencia» escriben en productos con la
// sesión (RLS, como el editor de 3j) y revisan el rol aquí.
// ---------------------------------------------------------------------------

/** Respuesta de la llegada por producto y de su vista previa (Tarea 3 de la fase 5). */
export interface ResultadoLlegada {
  variante_id: string;
  piezas_llegaron: number;
  reparto: {
    pedido_id: string;
    numero: string;
    item_id: string;
    piezas: number;
    estado: "guardadas" | "completa" | "lista";
  }[];
  disponible: number;
  revisar_primero: string[];
  vista_previa?: boolean;
}

/** Vista previa del reparto: corre el reparto real y lo deshace (no deja cambios). */
export async function vistaPreviaLlegadaAction(e: {
  varianteId: string;
  piezas: number;
}): Promise<ResultadoPanel<ResultadoLlegada>> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  return resolverRpc<ResultadoLlegada>(
    await supabase.rpc("vista_previa_llegada_producto", {
      p_variante_id: e.varianteId,
      p_piezas_llegaron: e.piezas,
    }),
  );
}

/**
 * «Registrar llegada» por producto (spec §3): suma las piezas y las reparte en
 * orden de compra (D6). Con 0 piezas es «Repartir» lo que ya estaba disponible.
 */
export async function registrarLlegadaProductoAction(e: {
  varianteId: string;
  piezas: number;
  nota: string;
}): Promise<ResultadoPanel<ResultadoLlegada>> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc<ResultadoLlegada>(
    await supabase.rpc("registrar_llegada_producto", {
      p_variante_id: e.varianteId,
      p_piezas_llegaron: e.piezas,
      p_nota: e.nota.trim() || undefined,
    }),
  );
  if (r.ok) {
    updateTag("productos");
    avisarDespues();
  }
  return r;
}

/** «Saltar» en la fila (D6; solo administradora): lo guardado pasa a la siguiente. */
export async function saltarEnFilaAction(e: { itemId: string; motivo: string }): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc(await supabase.rpc("saltar_en_fila", { p_item_id: e.itemId, p_motivo: e.motivo.trim() }));
  if (r.ok) avisarDespues();
  return r;
}

/** «Cambiar fecha» (spec §4): encola «Nueva fecha estimada»; no mueve la llegada prometida. */
export async function cambiarFechaEstimadaAction(e: {
  productoId: string;
  fecha: string;
  nota: string;
}): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.fecha)) return fallo("FECHA_INVALIDA");
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("cambiar_fecha_estimada", {
      p_producto_id: e.productoId,
      p_fecha: e.fecha,
      p_nota: e.nota.trim() || undefined,
    }),
  );
  if (r.ok) {
    updateTag("productos");
    avisarDespues();
  }
  return r;
}

/** Respuesta de `dar_plazo_nuevo_preventa` (0049 §PV-06). */
export interface ResultadoPlazoNuevo {
  ok: true;
  /** «sin_cambio»: su plazo ya terminaba después; «devuelto»: sin pieza, se ofrece todo lo adelantado. */
  resultado?: "plazo_nuevo" | "sin_cambio" | "devuelto";
  vence_en?: string;
  /** Se revirtió la pena: la pieza se volvió a apartar. */
  revertida?: boolean;
  compensacion_id?: string | null;
  monto?: number;
  /** Ya se le había ofrecido devolver lo adelantado: no cambió nada. */
  ya_aplicado?: boolean;
  /** B6 T10 (8): con «devuelto», true solo si se revisó el inventario y la pieza ya no estaba. */
  sin_pieza?: boolean;
  /**
   * B6 T10 (8): por qué se devolvió en vez de revertir la pena: sin la pieza, con el saldo ya registrado
   * («Registrar el pago y compensar»), con lo que llegó del saldo ya devuelto, o sin reversa posible.
   */
  motivo?: "sin_pieza" | "saldo_registrado" | "recibido_devuelto" | "sin_reversa";
}

/**
 * B5 T8 (B/PV-06; T&C 6.9, viñeta «No aplicamos esta pena…», y aviso 4 «Siempre»): «Dar plazo nuevo y
 * avisarle». Solo la administradora (lo revisa la BD), con causa y nota de 5 a 500 caracteres, que
 * queda en la bitácora. Antes de la pena, 7 días desde hoy más 3 de gracia; con la pena ya aplicada,
 * la revierte si la pieza sigue en la tienda o le ofrece devolver todo lo adelantado.
 */
export async function darPlazoNuevoPreventaAction(e: {
  pedidoId: string;
  causa: "falla_nuestra" | "fuerza_mayor";
  nota: string;
}): Promise<ResultadoPanel<ResultadoPlazoNuevo>> {
  await exigirMismoOrigen();
  const nota = typeof e.nota === "string" ? e.nota.trim() : "";
  // Como char_length de la BD: cuenta caracteres, no unidades UTF-16.
  const largo = [...nota].length;
  if (!["falla_nuestra", "fuerza_mayor"].includes(e.causa) || largo < 5 || largo > 500) {
    return fallo("MOTIVO_INVALIDO");
  }
  const supabase = await createClient();
  const r = resolverRpc<ResultadoPlazoNuevo>(
    await supabase.rpc("dar_plazo_nuevo_preventa", { p_pedido_id: e.pedidoId, p_causa: e.causa, p_nota: nota }),
  );
  if (r.ok) {
    // Revertir la pena vuelve a apartar la pieza: el catálogo cambia (R10).
    if (r.datos.revertida === true) updateTag("productos");
    avisarDespues(e.pedidoId);
  }
  return r;
}

/** «Cancelar por el proveedor» (spec §5): a todas las clientas; salta los comprobantes en revisión. */
export async function cancelarPreventaProductoAction(e: {
  productoId: string;
  nota: string;
}): Promise<ResultadoPanel<{ cancelados: number; revisar_primero: string[]; errores: { numero: string; error: string }[] }>> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc<{ cancelados: number; revisar_primero: string[]; errores: { numero: string; error: string }[] }>(
    await supabase.rpc("cancelar_preventa_producto", { p_producto_id: e.productoId, p_nota: e.nota.trim() }),
  );
  if (r.ok) {
    updateTag("productos");
    avisarDespues();
  }
  return r;
}

/** «Cerrar ahora» (spec §5): desde este instante ya no se aparta (el cierre queda 2 s atrás, supuesto 20). */
export async function cerrarPreventaAhoraAction(productoId: string): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  if (!(await esPersonal(supabase, ["administradora"]))) return fallo("ROL_INSUFICIENTE");
  const { error } = await supabase
    .from("productos")
    // 2 s atrás: ver el supuesto 20 (un reloj adelantado dejaría el cierre en el futuro y «Avísame» avisaría «se abrió»).
    .update({ preventa_cierre_en: new Date(Date.now() - 2_000).toISOString() })
    .eq("id", productoId)
    .eq("es_preventa", true);
  if (error) return fallo("ERROR_DESCONOCIDO");
  updateTag("productos");
  return { ok: true, datos: {} };
}

/**
 * «Pasar a existencia» (spec §6; pedido confiable §8.6): solo sin renglones de
 * preventa abiertos. Deja el producto de contado y limpia lo de preventa (los CHECK
 * de la 0036 exigen contado sin anticipo).
 */
export async function pasarAExistenciaAction(productoId: string): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  if (!(await esPersonal(supabase, ["administradora"]))) return fallo("ROL_INSUFICIENTE");
  const abiertas = await contarPreventasAbiertas(supabase, productoId);
  if (abiertas === null) return fallo("ERROR_DESCONOCIDO");
  if (abiertas > 0) {
    return {
      ok: false,
      codigo: "PREVENTAS_ABIERTAS",
      error: `Todavía hay ${abiertas} renglón(es) de preventa sin llegar ni cancelar. Pásala a existencia cuando lleguen o se cancelen.`,
    };
  }
  const { error } = await supabase
    .from("productos")
    .update({
      es_preventa: false,
      anticipo_pct: null,
      anticipo_minimo_monto: null,
      fecha_estimada_llegada: null,
      preventa_cierre_en: null,
      preventa_cupo: null,
      preventa_limite_por_persona: null,
    })
    .eq("id", productoId);
  if (error) return fallo("ERROR_DESCONOCIDO");
  updateTag("productos");
  return { ok: true, datos: {} };
}
