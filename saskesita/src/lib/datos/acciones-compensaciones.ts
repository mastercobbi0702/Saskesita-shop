"use server";

import { randomUUID } from "node:crypto";
import {
  EXTENSION_POR_MIME,
  firmaCoincide,
  MIME_POR_EXTENSION,
  TAMANO_MAXIMO,
  type MimeComprobante,
} from "@/lib/archivos/firma-archivo";
import { capturarError } from "@/lib/observabilidad";
import type { OpcionCompensacion, SupuestoBonificacion } from "@/lib/reembolsos/presentacion";
import { exigirMismoOrigen } from "@/lib/seguridad/origen";
import { crearClienteAdmin } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { normalizarClabe } from "@/lib/validacion";
import { avisarDespues, esPersonal, fallo, resolverRpc, type ResultadoPanel } from "./resultado-panel";

/**
 * Server Actions de «Reembolsos y créditos» (spec pedido confiable §8.2; A.4,
 * A.5). Cada una envuelve una RPC de 3d o 3e que revisa el rol en la BD y encola
 * sus avisos; aquí se traduce el error y se dispara el trabajador de correos.
 */

export type CausaManual = "defecto" | "paqueteria" | "cancelacion_con_pago";

/**
 * B4-bis T17: AVISO_FUTURO dicho para «Registrar bonificación». Aquí solo llega con una fecha que no ha
 * llegado: sin fecha (o con una que no es fecha) la acción responde CONSTANCIA_REQUERIDA antes de la BD.
 */
const AVISO_FUTURO_BONIFICACION =
  "La fecha y hora en que la clienta pidió la bonificación no pueden ser posteriores a este momento.";

// <compensación>/<uuid>.<ext>: la forma que arma prepararComprobanteReembolsoAction y que
// acepta la RPC (que además admite jpeg; el navegador solo genera jpg).
const RUTA_COMPROBANTE = /^([0-9a-f-]{36})\/[0-9a-f-]{36}\.(png|jpg|webp|pdf)$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// Estas RPC aceptan null en el parámetro; el tipo generado no lo refleja.
const NULO = null as unknown as string;

const texto = (v: string) => v.trim() || NULO;

type Bucket = ReturnType<NonNullable<ReturnType<typeof crearClienteAdmin>>["storage"]["from"]>;

/** Borra un comprobante que no se aceptó; si Storage falla, queda en Sentry (sin datos personales). */
async function borrarComprobante(bucket: Bucket, ruta: string, compensacionId: string): Promise<void> {
  const { error } = await bucket.remove([ruta]);
  if (error) capturarError("panel.reembolso.comprobante.borrar", error, { compensacionId });
}

/** ¿La compensación ya es saldo a favor (la clienta cambió con el panel abierto)? */
async function yaEsSaldo(supabase: Awaited<ReturnType<typeof createClient>>, compensacionId: string): Promise<boolean> {
  const { data } = await supabase
    .from("compensaciones")
    .select("estado")
    .eq("id", compensacionId)
    .maybeSingle<{ estado: string }>();
  return data?.estado === "credito_emitido" || data?.estado === "credito_pendiente_cuenta";
}

/**
 * B4 T7 (C/H4; T&C 10.7): con el panel abierto, la clienta pudo cambiar a saldo a favor. La RPC solo
 * dice OPCION_NO_DISPONIBLE (sin SQL nuevo); si la compensación ya es saldo a favor, se dice claro
 * que no se transfiera ni se entregue el efectivo.
 */
async function siCambioASaldo(
  supabase: Awaited<ReturnType<typeof createClient>>,
  compensacionId: string,
  r: ResultadoPanel,
): Promise<ResultadoPanel> {
  if (r.ok || r.codigo !== "OPCION_NO_DISPONIBLE") return r;
  return (await yaEsSaldo(supabase, compensacionId)) ? fallo("CAMBIO_A_SALDO") : r;
}

export async function verClabeAction(
  compensacionId: string,
): Promise<ResultadoPanel<{ clabe: string; titular: string | null; banco: string | null }>> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  if (!(await esPersonal(supabase, ["administradora"]))) return fallo("ROL_INSUFICIENTE");
  const { data, error } = await supabase
    .from("compensacion_cuentas")
    .select("clabe, titular, banco")
    .eq("compensacion_id", compensacionId)
    .maybeSingle<{ clabe: string | null; titular: string | null; banco: string | null }>();
  if (error) return fallo("ERROR_DESCONOCIDO");
  // Sin fila o purgada (3f la borra 60 días después de transferir). B4-bis T17: si la clienta cambió
  // a saldo a favor con el panel abierto, la CLABE se borró por eso; se dice claro (CAMBIO_A_SALDO).
  if (!data?.clabe) return fallo((await yaEsSaldo(supabase, compensacionId)) ? "CAMBIO_A_SALDO" : "CLABE_INVALIDA");
  return { ok: true, datos: { clabe: data.clabe, titular: data.titular, banco: data.banco } };
}

/** «Registrar lo que eligió por WhatsApp» (COH-21): exige el teléfono del pedido y una nota. */
export async function registrarEleccionAction(e: {
  compensacionId: string;
  pedidoId: string;
  opcion: OpcionCompensacion;
  clabe: string;
  titular: string;
  banco: string;
  telefonoCoincide: boolean;
  nota: string;
}): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("registrar_eleccion_compensacion", {
      p_id: e.compensacionId,
      p_opcion: e.opcion,
      p_clabe: normalizarClabe(e.clabe) || NULO,
      p_titular: texto(e.titular),
      p_banco: texto(e.banco),
      p_telefono_coincide: e.telefonoCoincide,
      p_nota: e.nota.trim(),
    }),
  );
  if (r.ok) avisarDespues(e.pedidoId);
  return r;
}

/**
 * Paso 1 del comprobante de la transferencia: URL firmada de subida al bucket
 * privado `reembolsos` (3a: sin INSERT para nadie; sube el servidor). El
 * navegador sube directo y luego llama a marcarTransferidaAction con la ruta.
 */
export async function prepararComprobanteReembolsoAction(e: {
  compensacionId: string;
  mime: string;
  tamano: number;
}): Promise<ResultadoPanel<{ ruta: string; token: string }>> {
  await exigirMismoOrigen();
  // hasOwn: `constructor` o `toString` no son tipos de archivo.
  if (!Object.hasOwn(EXTENSION_POR_MIME, e.mime) || e.tamano <= 0 || e.tamano > TAMANO_MAXIMO) {
    return fallo("ARCHIVO_INVALIDO");
  }
  if (!UUID.test(e.compensacionId)) return fallo("RUTA_INVALIDA");
  const extension = EXTENSION_POR_MIME[e.mime as MimeComprobante];
  const supabase = await createClient();
  if (!(await esPersonal(supabase, ["administradora"]))) return fallo("ROL_INSUFICIENTE");
  const servicio = crearClienteAdmin();
  if (!servicio) return fallo("SOLO_SERVIDOR");
  const ruta = `${e.compensacionId}/${randomUUID()}.${extension}`;
  const { data, error } = await servicio.storage.from("reembolsos").createSignedUploadUrl(ruta);
  if (error || !data) {
    capturarError("panel.reembolso.comprobante.firmar", error ?? new Error("sin URL firmada"), {
      compensacionId: e.compensacionId,
    });
    return fallo("ERROR_DESCONOCIDO");
  }
  return { ok: true, datos: { ruta, token: data.token } };
}

/** Paso 2: revisa los bytes del comprobante (si lo hay) y marca la transferencia. */
export async function marcarTransferidaAction(e: {
  compensacionId: string;
  pedidoId: string;
  referencia: string;
  ruta: string | null;
  /** D12: "mercadopago" = se devolvió desde la cuenta de Mercado Pago; `referencia` es el folio del pago. */
  medio?: "transferencia" | "mercadopago";
}): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  // Antes de tocar Storage con service role: una Server Action no pasa por el layout del panel.
  if (!(await esPersonal(supabase, ["administradora"]))) return fallo("ROL_INSUFICIENTE");
  let bucket: Bucket | null = null;
  if (e.ruta) {
    const partes = RUTA_COMPROBANTE.exec(e.ruta);
    if (!partes || partes[1] !== e.compensacionId) return fallo("RUTA_INVALIDA");
    const mime = MIME_POR_EXTENSION[partes[2]];
    const servicio = crearClienteAdmin();
    if (!servicio) return fallo("SOLO_SERVIDOR");
    bucket = servicio.storage.from("reembolsos");
    const { data: archivo, error } = await bucket.download(e.ruta);
    if (error || !archivo) {
      capturarError("panel.reembolso.comprobante.descargar", error ?? new Error("sin archivo"), {
        compensacionId: e.compensacionId,
      });
      return fallo("ARCHIVO_INVALIDO");
    }
    const bytes = new Uint8Array(await archivo.arrayBuffer());
    if (bytes.length > TAMANO_MAXIMO || !firmaCoincide(bytes, mime)) {
      await borrarComprobante(bucket, e.ruta, e.compensacionId);
      return fallo("ARCHIVO_INVALIDO");
    }
  }
  const r = await siCambioASaldo(
    supabase,
    e.compensacionId,
    resolverRpc(
      await supabase.rpc("marcar_compensacion_transferida", {
        p_id: e.compensacionId,
        p_referencia: e.referencia.trim(),
        p_ruta: e.ruta ?? NULO,
        p_medio: e.medio ?? "transferencia",
      }),
    ),
  );
  // Que no quede un comprobante huérfano si la BD no aceptó la transferencia.
  if (!r.ok && e.ruta && bucket) await borrarComprobante(bucket, e.ruta, e.compensacionId);
  if (r.ok) avisarDespues(e.pedidoId);
  return r;
}

/** COH-13: entrega en efectivo en un punto de Acapulco, con fecha y nota, sin CLABE. */
export async function marcarEfectivoAction(e: {
  compensacionId: string;
  pedidoId: string;
  entregadoEn: string;
  puntoEntrega: string;
  nota: string;
}): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = await siCambioASaldo(
    supabase,
    e.compensacionId,
    resolverRpc(
      await supabase.rpc("marcar_compensacion_transferida", {
        p_id: e.compensacionId,
        p_referencia: NULO,
        p_ruta: NULO,
        p_medio: "efectivo",
        p_entregado_en: e.entregadoEn,
        p_punto_entrega: e.puntoEntrega,
        p_nota: e.nota.trim(),
      }),
    ),
  );
  if (r.ok) avisarDespues(e.pedidoId);
  return r;
}

/** «Reabrir (rebotó)»: vuelve a esperar elección y se borra la CLABE (caso borde 32). */
export async function reabrirCompensacionAction(e: {
  compensacionId: string;
  pedidoId: string;
  motivo: string;
}): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("reabrir_compensacion", { p_id: e.compensacionId, p_motivo: e.motivo.trim() }),
  );
  if (r.ok) avisarDespues(e.pedidoId);
  return r;
}

export async function cancelarCompensacionAction(e: {
  compensacionId: string;
  pedidoId: string;
  nota: string;
}): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("cancelar_compensacion", { p_id: e.compensacionId, p_nota: e.nota.trim() }),
  );
  if (r.ok) avisarDespues(e.pedidoId);
  return r;
}

/**
 * Lo que responde registrar_bonificacion_pedido. Con `ya_registrada` (ese reclamo ya estaba:
 * mismo supuesto, fecha y hora), `monto` y `base` son los de la que ya estaba (B4-bis T16).
 */
export interface BonificacionRegistrada {
  ok: true;
  ya_registrada: boolean;
  compensacion_id: string;
  monto?: number;
  base?: number;
}

/**
 * B4 T9 (C/H5; T&C 9.4 y 13.2, LFPC 92 y 92 Ter, D8): la bonificación que la clienta pidió, como un
 * pago aparte (0048 §5.3). La BD revisa el rol (administradora), el supuesto, el rango (20 % a 100 %
 * de lo pagado o de las piezas) y la fecha; aquí solo se descarta lo que no puede ser. Sin caché que
 * invalidar (R10): no toca el catálogo.
 */
export async function registrarBonificacionPedidoAction(e: {
  pedidoId: string;
  supuesto: SupuestoBonificacion;
  monto: number;
  /** Cuándo la pidió la clienta (ISO): desde ahí corren los 3 días hábiles y los 15 días. */
  reclamadoEn: string;
  nota: string;
  /** Vacío: todo el pedido. Un id por pieza: el repetido es otra pieza del mismo renglón (B4-bis T16). */
  itemIds: string[];
}): Promise<ResultadoPanel<BonificacionRegistrada>> {
  await exigirMismoOrigen();
  if (!Number.isFinite(e.monto) || e.monto <= 0) return fallo("BONIFICACION_FUERA_DE_RANGO");
  if (!e.reclamadoEn || Number.isNaN(Date.parse(e.reclamadoEn))) return fallo("CONSTANCIA_REQUERIDA");
  const supabase = await createClient();
  const r = resolverRpc<BonificacionRegistrada>(
    await supabase.rpc("registrar_bonificacion_pedido", {
      p_pedido_id: e.pedidoId,
      p_supuesto: e.supuesto,
      p_monto: Math.round(e.monto * 100) / 100,
      p_reclamado_en: e.reclamadoEn,
      p_nota: e.nota.trim(),
      p_item_ids: e.itemIds.length > 0 ? e.itemIds : (null as unknown as string[]),
    }),
  );
  if (r.ok) avisarDespues(e.pedidoId);
  // B4-bis T17 (n.º 6): en este formulario la fecha es «Fecha y hora en que la pidió».
  if (!r.ok && r.codigo === "AVISO_FUTURO") return { ...r, error: AVISO_FUTURO_BONIFICACION };
  return r;
}

/** Reclamaciones `defecto`/`paqueteria` y pagos pendientes de compensar (tope Bp en la BD). */
export async function registrarCompensacionManualAction(e: {
  pedidoId: string;
  causa: CausaManual;
  monto: number;
  opciones: OpcionCompensacion[];
  nota: string;
  reclamadoEn: string | null;
  devolucionId: string | null;
}): Promise<ResultadoPanel<string>> {
  await exigirMismoOrigen();
  if (!Number.isFinite(e.monto) || e.monto <= 0) return fallo("MONTO_INSUFICIENTE");
  const supabase = await createClient();
  const r = resolverRpc<string>(
    await supabase.rpc("registrar_compensacion_manual", {
      p_pedido_id: e.pedidoId,
      p_causa: e.causa,
      p_monto_de_pago: Math.round(e.monto * 100) / 100,
      p_opciones: e.opciones,
      p_nota: e.nota.trim(),
      p_reclamado_en: e.reclamadoEn ?? undefined,
      p_devolucion_id: e.devolucionId ?? undefined,
    }),
  );
  if (r.ok) avisarDespues(e.pedidoId);
  return r;
}

/** COH-15: confirmar ya las propuestas de retraso (también salen solas a los 3 hábiles). */
export async function confirmarOfertasRetrasoAction(ids: string[]): Promise<ResultadoPanel<number>> {
  await exigirMismoOrigen();
  if (ids.length === 0) return fallo("OPCION_NO_DISPONIBLE");
  const supabase = await createClient();
  const r = resolverRpc<number>(await supabase.rpc("confirmar_ofertas_retraso", { p_ids: ids }));
  if (r.ok) avisarDespues();
  return r;
}

export async function descartarOfertaRetrasoAction(e: {
  compensacionId: string;
  pedidoId: string;
  motivo: "ya_llego" | "si_viene_con_fecha";
  nota: string;
}): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  return resolverRpc(
    await supabase.rpc("descartar_oferta_retraso", {
      p_id: e.compensacionId,
      p_motivo: e.motivo,
      p_nota: e.nota.trim(),
    }),
  );
}

/**
 * «Ya lo reembolsé por fuera» (§8.2, sistema anterior): quita `requiere_reembolso`
 * de un pedido de legado sin compensación y deja la constancia en la bitácora.
 */
export async function confirmarReembolsoLegadoAction(e: {
  pedidoId: string;
  referencia: string;
  nota: string;
}): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const referencia = e.referencia.trim();
  const nota = e.nota.trim();
  if (referencia.length < 3 || nota.length < 5) return fallo("CONSTANCIA_REQUERIDA");
  const supabase = await createClient();
  if (!(await esPersonal(supabase, ["administradora"]))) return fallo("ROL_INSUFICIENTE");
  const { data: sesion } = await supabase.auth.getUser();
  const servicio = crearClienteAdmin();
  if (!servicio) return fallo("SOLO_SERVIDOR");
  // shortcut: el contrato no tiene RPC para esto (Cambios propuestos, C3); el servidor, ya revisado el rol, escribe con service role.
  const { data: pedido, error: errPedido } = await servicio
    .from("pedidos")
    .select("id, requiere_reembolso")
    .eq("id", e.pedidoId)
    .maybeSingle<{ id: string; requiere_reembolso: boolean }>();
  if (errPedido) return fallo("ERROR_DESCONOCIDO");
  if (!pedido?.requiere_reembolso) return fallo("OPCION_NO_DISPONIBLE");
  const { count, error: errVivas } = await servicio
    .from("compensaciones")
    .select("id", { count: "exact", head: true })
    .eq("pedido_id", e.pedidoId)
    .not("estado", "in", "(cancelada,sin_efecto)");
  // Si no se pudo contar, NO se quita la marca: podría haber una compensación viva (dinero doble).
  if (errVivas || count === null) return fallo("ERROR_DESCONOCIDO");
  if (count > 0) return fallo("OPCION_NO_DISPONIBLE");
  const { error } = await servicio
    .from("pedidos")
    .update({ requiere_reembolso: false })
    .eq("id", e.pedidoId)
    .eq("requiere_reembolso", true);
  if (error) return fallo("ERROR_DESCONOCIDO");
  const { error: errBitacora } = await servicio.from("auditoria_pedidos").insert({
    tabla: "pedidos",
    registro_id: e.pedidoId,
    accion: "REEMBOLSO_FUERA_DEL_SITIO",
    datos_antes: { requiere_reembolso: true },
    datos_despues: { requiere_reembolso: false, referencia, nota },
    actor_auth_uid: sesion.user?.id ?? null,
  });
  // La marca ya se quitó: la constancia perdida se avisa para reponerla a mano desde Sentry.
  if (errBitacora) capturarError("panel.reembolso_legado.bitacora", errBitacora, { pedidoId: e.pedidoId, referencia });
  return { ok: true, datos: { ok: true } };
}
