"use server";

import { createHash, randomUUID } from "node:crypto";
import { updateTag } from "next/cache";
import {
  EXTENSION_POR_MIME,
  esMimeComprobante,
  firmaCoincide,
  MIME_POR_EXTENSION,
  TAMANO_MAXIMO,
} from "@/lib/archivos/firma-archivo";
import { capturarError } from "@/lib/observabilidad";
import { exigirMismoOrigen } from "@/lib/seguridad/origen";
import { crearClienteAdmin } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  avisarDespues,
  esPersonal,
  fallo,
  resolverRpc,
  type ResultadoPanel,
} from "./resultado-panel";

/**
 * Server Actions de «Comprobantes» (spec pedido confiable §8.1 y §5 «La dueña»).
 * Cada una envuelve una RPC de 3b que revisa el rol en la BD y encola sus
 * avisos; aquí solo se traduce el error y se dispara el trabajador de correos.
 * Sustituyen a validarPagoAction (spec §3.8).
 */

export type ModoAprobacion = "surtir" | "registrar_y_compensar";
/** B3 T10 (0047 §5): «No aparece en mi estado de cuenta» ya no se cierra; se rechaza con aviso. */
export type MotivoCierre = "no_corresponde" | "duplicado";

const NOTA_ADJUNTO = "Comprobante de WhatsApp";
/**
 * B7-bis T5: PAGO_NO_ACEPTA_COMPROBANTE en el panel es un pago cerrado (p. ej. el saldo que cerró el vencimiento
 * y la BD no reabrió); el texto general («no se paga con comprobante») es el de la tienda web.
 */
const PAGO_CERRADO = "Este pago ya está cerrado y no acepta comprobante. Recarga la página para ver qué se puede hacer.";
// Estas RPC aceptan null en el parámetro; el tipo generado no lo refleja.
const NULO = null as unknown as string;

type Cliente = Awaited<ReturnType<typeof createClient>>;

/** El pedido de un pago, solo para personal (la ruta del adjunto cuelga de él). */
async function pedidoDelPago(supabase: Cliente, pagoId: string): Promise<ResultadoPanel<string>> {
  if (!(await esPersonal(supabase))) return fallo("ROL_INSUFICIENTE");
  const { data } = await supabase
    .from("pagos")
    .select("pedido_id")
    .eq("id", pagoId)
    .maybeSingle<{ pedido_id: string }>();
  return data ? { ok: true, datos: data.pedido_id } : fallo("PAGO_INEXISTENTE");
}

export async function aprobarRevisionAction(e: {
  pagoId: string;
  pedidoId: string;
  comprobanteIds: string[];
  montoRecibido: number;
  referencia: string;
  modo: ModoAprobacion;
  fechaTransferencia: string | null;
}): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("aprobar_revision", {
      p_pago_id: e.pagoId,
      p_comprobante_ids: e.comprobanteIds,
      p_monto_recibido: e.montoRecibido,
      p_referencia: e.referencia.trim() || NULO,
      p_modo: e.modo,
      p_fecha_transferencia: e.fechaTransferencia ?? undefined,
    }),
  );
  if (r.ok) {
    // Surtir o reactivar descuenta inventario.
    updateTag("productos");
    avisarDespues(e.pedidoId);
  }
  return r;
}

export async function rechazarRevisionAction(e: {
  pagoId: string;
  pedidoId: string;
  comprobanteIds: string[];
  motivo: string;
  montoIncompleto: boolean;
  faltante: number | null;
}): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("rechazar_revision", {
      p_pago_id: e.pagoId,
      p_comprobante_ids: e.comprobanteIds,
      p_motivo: e.motivo.trim(),
      p_tipo: e.montoIncompleto ? "monto_incompleto" : "otro",
      p_faltante: e.montoIncompleto ? (e.faltante ?? undefined) : undefined,
    }),
  );
  if (r.ok) avisarDespues(e.pedidoId);
  return r;
}

/** «Cerrar sin aviso»: la ronda queda archivada y la clienta no recibe correo. */
export async function cerrarRevisionSinAvisoAction(e: {
  pagoId: string;
  motivo: MotivoCierre;
  nota: string;
}): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  return resolverRpc(
    await supabase.rpc("cerrar_revision_sin_aviso", {
      p_pago_id: e.pagoId,
      p_motivo: e.motivo,
      p_nota: e.nota.trim(),
    }),
  );
}

/**
 * «Me escribió a tiempo» (B3 T12; 0047 §3, D3): la clienta sin intentos escribió
 * antes de su plazo y el pedido ya no se cancela solo. La BD revisa el rol, la
 * hora y la nota. Sin correo: «Mi pedido» lo dice.
 */
export async function registrarClientaEscribioAction(e: {
  pagoId: string;
  escribioEn: string;
  nota: string;
}): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("registrar_clienta_escribio", {
      p_pago_id: e.pagoId,
      p_escribio_en: e.escribioEn,
      p_nota: e.nota.trim(),
    }),
  );
  // Aquí MOTIVO_INVALIDO es la hora o la nota: este formulario no tiene lista de motivos.
  return !r.ok && r.codigo === "MOTIVO_INVALIDO"
    ? { ...r, error: "Escribe la hora del mensaje y una nota de al menos 5 letras." }
    : r;
}

/**
 * Paso 1 de «Adjuntar comprobante de WhatsApp» (spec §5): URL firmada de subida
 * con service role. El navegador sube directo (sin el límite de 1 MB de las
 * Server Actions) y luego llama a confirmarAdjuntoPanelAction.
 */
export async function prepararAdjuntoPanelAction(e: {
  pagoId: string;
  mime: string;
  tamano: number;
}): Promise<ResultadoPanel<{ ruta: string; token: string }>> {
  await exigirMismoOrigen();
  if (!esMimeComprobante(e.mime) || e.tamano <= 0 || e.tamano > TAMANO_MAXIMO) {
    return fallo("ARCHIVO_INVALIDO");
  }
  const extension = EXTENSION_POR_MIME[e.mime];
  const supabase = await createClient();
  const pedido = await pedidoDelPago(supabase, e.pagoId);
  if (!pedido.ok) return pedido;
  const servicio = crearClienteAdmin();
  if (!servicio) return fallo("SOLO_SERVIDOR");
  const ruta = `pedidos/${pedido.datos}/${e.pagoId}/${randomUUID()}.${extension}`;
  const { data, error } = await servicio.storage.from("comprobantes").createSignedUploadUrl(ruta);
  if (error || !data) {
    capturarError("panel.adjunto.firma", error ?? new Error("sin datos"), { pagoId: e.pagoId });
    return fallo("ERROR_DESCONOCIDO");
  }
  return { ok: true, datos: { ruta, token: data.token } };
}

/** Paso 2: revisa los bytes contra el tipo, calcula el SHA-256 y registra la ronda. */
export async function confirmarAdjuntoPanelAction(e: {
  pagoId: string;
  ruta: string;
  nota: string;
  fechaTransferencia: string | null;
}): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const pedido = await pedidoDelPago(supabase, e.pagoId);
  if (!pedido.ok) return pedido;
  // Misma regla que la subida de la clienta (3g): solo `<uuid>.<png|jpg|webp|pdf>` dentro de la carpeta del pago.
  const prefijo = `pedidos/${pedido.datos}/${e.pagoId}/`;
  const nombre = e.ruta.startsWith(prefijo) ? e.ruta.slice(prefijo.length) : "";
  const coincide = /^[0-9a-f-]{36}\.(png|jpg|webp|pdf)$/.exec(nombre);
  if (!coincide) return fallo("RUTA_INVALIDA");
  const mime = MIME_POR_EXTENSION[coincide[1]];
  const servicio = crearClienteAdmin();
  if (!servicio) return fallo("SOLO_SERVIDOR");
  const bucket = servicio.storage.from("comprobantes");
  const { data: archivo, error } = await bucket.download(e.ruta);
  if (error || !archivo) {
    capturarError("panel.adjunto.descarga", error ?? new Error("sin datos"), { pagoId: e.pagoId });
    return fallo("ARCHIVO_INVALIDO");
  }
  const bytes = new Uint8Array(await archivo.arrayBuffer());
  if (bytes.length > TAMANO_MAXIMO || !firmaCoincide(bytes, mime)) {
    const { error: errorBorrado } = await bucket.remove([e.ruta]);
    if (errorBorrado) capturarError("panel.adjunto.borrado", errorBorrado, { pagoId: e.pagoId });
    return fallo("ARCHIVO_INVALIDO");
  }
  const r = resolverRpc(
    await supabase.rpc("adjuntar_comprobante_panel", {
      p_pago_id: e.pagoId,
      p_ruta: e.ruta,
      p_nota: e.nota.trim() || NOTA_ADJUNTO,
      p_sha256: createHash("sha256").update(bytes).digest("hex"),
      p_fecha_transferencia: e.fechaTransferencia ?? NULO,
    }),
  );
  if (r.ok) avisarDespues(pedido.datos);
  // B7-bis T5: la BD no registró la ronda (p. ej. el saldo que cerró el vencimiento y no se reabrió): el archivo sobra.
  if (!r.ok && r.codigo === "PAGO_NO_ACEPTA_COMPROBANTE") {
    const { error: errorBorrado } = await bucket.remove([e.ruta]);
    if (errorBorrado) capturarError("panel.adjunto.borrado", errorBorrado, { pagoId: e.pagoId });
    return { ...r, error: PAGO_CERRADO };
  }
  return r;
}

/** «Lo vi en mi banco»: un comprobante sin archivo, con nota obligatoria. */
export async function loViEnMiBancoAction(e: {
  pagoId: string;
  pedidoId: string;
  nota: string;
  fechaTransferencia: string | null;
}): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  if (e.nota.trim().length < 5) return fallo("MOTIVO_INVALIDO");
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("adjuntar_comprobante_panel", {
      p_pago_id: e.pagoId,
      p_ruta: NULO,
      p_nota: e.nota.trim(),
      p_sha256: NULO,
      p_fecha_transferencia: e.fechaTransferencia ?? NULO,
    }),
  );
  if (r.ok) avisarDespues(e.pedidoId);
  if (!r.ok && r.codigo === "PAGO_NO_ACEPTA_COMPROBANTE") return { ...r, error: PAGO_CERRADO };
  return r;
}

export async function extenderPlazoAction(e: {
  pagoId: string;
  pedidoId: string;
  horas: number;
  motivo: string;
}): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("extender_plazo_pago", {
      p_pago_id: e.pagoId,
      p_horas: e.horas,
      p_motivo: e.motivo.trim(),
    }),
  );
  if (r.ok) avisarDespues(e.pedidoId);
  return r;
}

/**
 * Para cuando se pausa la subida o falla el correo: todo lo que vence en 24 h.
 * La BD salta los pagos con una ronda abierta o sin horas que ampliar (D-A y D-C,
 * 2026-11-30). Devuelve cuántos amplió y, si 3b lo agrega, cuántos omitió.
 */
export type ResumenMasivo = number | { ampliados: number; omitidos?: number };

export async function extenderPlazosMasivoAction(e: {
  horas: number;
  motivo: string;
}): Promise<ResultadoPanel<ResumenMasivo>> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc<ResumenMasivo>(
    await supabase.rpc("extender_plazos_masivo", { p_horas: e.horas, p_motivo: e.motivo.trim() }),
  );
  if (r.ok) avisarDespues();
  return r;
}
