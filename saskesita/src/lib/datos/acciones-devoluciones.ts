"use server";

import { randomUUID } from "node:crypto";
import { updateTag } from "next/cache";
import { EXTENSION_POR_MIME, firmaCoincide, MIME_POR_EXTENSION } from "@/lib/archivos/firma-archivo";
import { mensajesParaConstancia } from "@/lib/chat/leer";
import type { MensajeConstancia } from "@/lib/chat/tipos";
import { capturarError } from "@/lib/observabilidad";
import {
  normalizarNumeroPedido,
  type MotivoRechazoDevolucion,
  type TipoDevolucion,
} from "@/lib/reembolsos/presentacion";
import { exigirMismoOrigen } from "@/lib/seguridad/origen";
import { crearClienteAdmin } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { EstadoPedido } from "@/types/database";
import type { MedioConstancia } from "./acciones-cancelacion";
import { avisarDespues, esPersonal, fallo, resolverRpc, type ResultadoPanel } from "./resultado-panel";

/**
 * Server Actions de la pestaña «Devoluciones» (spec pedido confiable §8.2, A.2;
 * decisiones 11 y 17). Las RPC de 3e revisan el rol y encolan los avisos.
 */

export interface PedidoParaDevolucion {
  pedidoId: string;
  numero: string;
  estado: EstadoPedido;
  /**
   * B4 T10 (C/H8): mixto atrasado con lo de existencia ya enviado, esperando la preventa: solo se
   * reclaman o devuelven las piezas de existencia (la BD rechaza la preventa con OPCION_NO_DISPONIBLE).
   */
  soloExistencia: boolean;
  renglones: { id: string; descripcion: string; cantidad: number; esPreventa: boolean }[];
  /** P6 (diseño 17.6): los mensajes de la clienta que sirven de constancia; [] sin la 0054. */
  mensajes: MensajeConstancia[];
}

const ESPERA_PREVENTA: EstadoPedido[] = ["preventa_anticipo", "por_validar", "pagado", "en_preparacion"];

// Estas RPC aceptan null en el parámetro; el tipo generado no lo refleja.
const NULO = null as unknown as string;
const SIN_PIEZAS = null as unknown as string[];

/** Paso 1 de «Registrar devolución o reclamación»: el pedido y sus piezas vivas. */
export async function buscarPedidoDevolucionAction(numero: string): Promise<ResultadoPanel<PedidoParaDevolucion>> {
  await exigirMismoOrigen();
  const normal = normalizarNumeroPedido(numero);
  if (!normal) return fallo("PEDIDO_INEXISTENTE");
  const supabase = await createClient();
  if (!(await esPersonal(supabase))) return fallo("ROL_INSUFICIENTE");
  const { data, error } = await supabase
    .from("pedidos")
    .select(
      "id, numero, estado, existencia_enviada_en, pedido_items(id, producto_nombre, variante_desc, cantidad, cancelado_en, es_preventa)",
    )
    .eq("numero", normal)
    .maybeSingle<{
      id: string;
      numero: string;
      estado: EstadoPedido;
      existencia_enviada_en: string | null;
      pedido_items: {
        id: string;
        producto_nombre: string;
        variante_desc: string | null;
        cantidad: number;
        cancelado_en: string | null;
        es_preventa: boolean;
      }[];
    }>();
  if (error) return fallo("ERROR_DESCONOCIDO");
  if (!data) return fallo("PEDIDO_INEXISTENTE");
  const mensajes = await mensajesParaConstancia(data.id);
  return {
    ok: true,
    datos: {
      pedidoId: data.id,
      numero: data.numero,
      estado: data.estado,
      soloExistencia: data.existencia_enviada_en !== null && ESPERA_PREVENTA.includes(data.estado),
      renglones: (data.pedido_items ?? [])
        .filter((r) => !r.cancelado_en)
        .map((r) => ({
          id: r.id,
          descripcion: [r.producto_nombre, r.variante_desc].filter(Boolean).join(" · "),
          cantidad: Number(r.cantidad),
          esPreventa: Boolean(r.es_preventa),
        })),
      mensajes,
    },
  };
}

/**
 * B7-ter T1 (D-b): la base devuelve la solicitud que ya había (misma hora y tipo, o una devolución
 * abierta) en vez de crear otra. El panel lo dice en lugar de recargar como si hubiera salido bien.
 * Revisión: la que ya había puede ser esta misma (doble clic, o la misma hora y tipo aunque ya se haya
 * resuelto) o una revocación que sigue abierta; el texto cubre los dos casos.
 */
const SOLICITUD_YA_ABIERTA =
  "Esta solicitud ya estaba registrada (con el mismo mensaje o la misma hora) o hay una devolución de este pedido que sigue abierta; no se creó otra. Si es otro mensaje, regístralo con su propia hora; otra devolución se registra cuando se resuelva la abierta.";

export async function registrarDevolucionAction(e: {
  pedidoId: string;
  tipo: TipoDevolucion;
  /** P6: "chat:<id>" es un mensaje de la clienta en la tienda web; con él `avisadoEn` va nulo. */
  origen: MedioConstancia;
  /** ISO; nulo con un mensaje (la base toma su hora). */
  avisadoEn: string | null;
  itemIds: string[] | null;
  nota: string;
}): Promise<ResultadoPanel<string>> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc<{ devolucion_id: string; ya_existia: boolean }>(
    await supabase.rpc("registrar_devolucion_panel", {
      p_pedido_id: e.pedidoId,
      p_tipo: e.tipo,
      p_origen: e.origen,
      p_avisado_en: e.avisadoEn ?? NULO,
      p_item_ids: e.itemIds && e.itemIds.length > 0 ? e.itemIds : SIN_PIEZAS,
      p_nota: e.nota.trim(),
    }),
  );
  if (!r.ok) return r;
  if (r.datos.ya_existia) return { ok: false, codigo: "SOLICITUD_YA_ABIERTA", error: SOLICITUD_YA_ABIERTA };
  avisarDespues(e.pedidoId);
  return { ok: true, datos: r.datos.devolucion_id };
}

/** La clienta entregó la pieza a la paquetería (la guía es opcional, COH-09). */
export async function marcarDevolucionEnviadaAction(e: {
  devolucionId: string;
  pedidoId: string;
  guia: string;
  enviadoEn: string;
}): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("marcar_devolucion_enviada", {
      p_devolucion_id: e.devolucionId,
      p_guia: e.guia.trim() || NULO,
      p_enviado_en: e.enviadoEn,
    }),
  );
  if (r.ok) avisarDespues(e.pedidoId);
  return r;
}

/** «Devolución recibida»; con punto de Acapulco queda «entregada en persona» (decisión 17). */
export async function marcarDevolucionRecibidaAction(e: {
  devolucionId: string;
  pedidoId: string;
  nota: string;
  puntoEntrega: string | null;
}): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("marcar_devolucion_recibida", {
      p_devolucion_id: e.devolucionId,
      p_nota: e.nota.trim(),
      p_punto_entrega: e.puntoEntrega ?? undefined,
    }),
  );
  if (r.ok) {
    // La revocación reingresa la pieza al inventario.
    updateTag("productos");
    avisarDespues(e.pedidoId);
  }
  return r;
}

/**
 * B4 T6 (C/H3): la RPC valida el motivo contra el tipo (revocación: incompleta o sin empaque;
 * reclamación: no procede, con la explicación que lee la clienta) y encola el correo con el motivo.
 */
export async function rechazarDevolucionAction(e: {
  devolucionId: string;
  pedidoId: string;
  motivo: MotivoRechazoDevolucion;
  nota: string;
}): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("rechazar_devolucion", {
      p_devolucion_id: e.devolucionId,
      p_motivo: e.motivo,
      p_nota: e.nota.trim(),
    }),
  );
  if (r.ok) avisarDespues(e.pedidoId);
  return r;
}

// ── B4 T5 · Recibir con descuento por daño (C/H3; T&C 8.4 y 8.5; D1, D4, D6) ────────────────

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const ES_UUID = new RegExp(`^${UUID}$`);
/** D4: PNG, JPG o WEBP de 4 MB como máximo, igual que el bucket `devoluciones` (0048 §1). */
const MIME_FOTO = new Set(["image/png", "image/jpeg", "image/webp"]);
const TAMANO_FOTO = 4 * 1024 * 1024;

/**
 * Lo que `recibir_devolucion_con_descuento` rechaza antes de su primera escritura. Sin
 * DEVOLUCION_NO_RECIBIBLE: también responde eso a una devolución ya recibida, que pudo quedarse
 * con estas mismas fotos.
 */
const RECHAZOS_SIN_ESCRITURA = new Set([
  "ROL_INSUFICIENTE",
  "PUNTO_INVALIDO",
  "DESCUENTO_INVALIDO",
  "FOTOS_REQUERIDAS",
  "MOTIVO_DANO_INVALIDO",
  "DESCUENTO_EXCEDE_TOPE",
]);

type Bucket = ReturnType<NonNullable<ReturnType<typeof crearClienteAdmin>>["storage"]["from"]>;

/** Borra las fotos que no quedaron en una devolución; si Storage falla, queda en Sentry. */
async function borrarFotos(bucket: Bucket, rutas: string[], devolucionId: string): Promise<void> {
  const { error } = await bucket.remove(rutas);
  if (error) capturarError("panel.devolucion.fotos.borrar", error, { devolucionId });
}

/**
 * Paso 1 de cada foto del daño: URL firmada de subida al bucket privado `devoluciones` (nadie
 * sube directo; patrón de prepararComprobanteReembolsoAction). Ruta `<devolución>/<uuid>.<ext>`,
 * la que acepta `_recibir_devolucion`.
 */
export async function prepararFotoDevolucionAction(e: {
  devolucionId: string;
  mime: string;
  tamano: number;
}): Promise<ResultadoPanel<{ ruta: string; token: string }>> {
  await exigirMismoOrigen();
  if (!MIME_FOTO.has(e.mime) || !(e.tamano > 0) || e.tamano > TAMANO_FOTO) return fallo("FOTOS_REQUERIDAS");
  if (!ES_UUID.test(e.devolucionId)) return fallo("RUTA_INVALIDA");
  const supabase = await createClient();
  if (!(await esPersonal(supabase, ["administradora"]))) return fallo("ROL_INSUFICIENTE");
  const servicio = crearClienteAdmin();
  if (!servicio) return fallo("SOLO_SERVIDOR");
  const extension = EXTENSION_POR_MIME[e.mime as keyof typeof EXTENSION_POR_MIME];
  const ruta = `${e.devolucionId}/${randomUUID()}.${extension}`;
  const { data, error } = await servicio.storage.from("devoluciones").createSignedUploadUrl(ruta);
  if (error || !data) {
    capturarError("panel.devolucion.fotos.firmar", error ?? new Error("sin URL firmada"), {
      devolucionId: e.devolucionId,
    });
    return fallo("ERROR_DESCONOCIDO");
  }
  return { ok: true, datos: { ruta, token: data.token } };
}

/**
 * Paso 2: «Recibir con descuento por daño». Solo la administradora (el descuento es dinero).
 * Revisa los bytes de cada foto antes de la RPC; si algo no se acepta, borra las fotos para que
 * no queden huérfanas. La RPC valida el tope (D1), el motivo y que las fotos existan.
 */
export async function recibirConDescuentoAction(e: {
  devolucionId: string;
  pedidoId: string;
  descuento: number;
  motivo: string;
  fotos: string[];
  nota?: string;
  puntoEntrega: string | null;
  /** D6: «La pieza se puede volver a vender»; por omisión no vuelve al inventario. */
  reingresar: boolean;
}): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  if (e.fotos.length < 1 || e.fotos.length > 4 || new Set(e.fotos).size !== e.fotos.length) {
    return fallo("FOTOS_REQUERIDAS");
  }
  const forma = ES_UUID.test(e.devolucionId)
    ? new RegExp(`^${e.devolucionId}/${UUID}\\.(png|jpg|jpeg|webp)$`)
    : null;
  if (!forma || !e.fotos.every((r) => forma.test(r))) return fallo("RUTA_INVALIDA");
  const supabase = await createClient();
  // Antes de tocar Storage con service role: una Server Action no pasa por el layout del panel.
  if (!(await esPersonal(supabase, ["administradora"]))) return fallo("ROL_INSUFICIENTE");
  const servicio = crearClienteAdmin();
  if (!servicio) return fallo("SOLO_SERVIDOR");
  const bucket = servicio.storage.from("devoluciones");
  for (const ruta of e.fotos) {
    const { data: archivo, error } = await bucket.download(ruta);
    if (error || !archivo) {
      capturarError("panel.devolucion.fotos.descargar", error ?? new Error("sin archivo"), {
        devolucionId: e.devolucionId,
      });
      return fallo("FOTOS_REQUERIDAS");
    }
    const bytes = new Uint8Array(await archivo.arrayBuffer());
    const extension = ruta.slice(ruta.lastIndexOf(".") + 1);
    const mime = MIME_POR_EXTENSION[extension === "jpeg" ? "jpg" : extension];
    if (bytes.length > TAMANO_FOTO || !firmaCoincide(bytes, mime)) {
      await borrarFotos(bucket, e.fotos, e.devolucionId);
      return fallo("FOTOS_REQUERIDAS");
    }
  }
  const r = resolverRpc(
    await supabase.rpc("recibir_devolucion_con_descuento", {
      p_devolucion_id: e.devolucionId,
      p_descuento: e.descuento,
      p_motivo: e.motivo.trim(),
      p_fotos: e.fotos,
      p_nota: (e.nota ?? "").trim(),
      p_punto_entrega: e.puntoEntrega ?? undefined,
      p_reingresar: e.reingresar,
    }),
  );
  if (!r.ok) {
    // Solo los rechazos de la RPC, que no escriben nada: con un error de red la devolución pudo
    // quedar recibida con ESTAS fotos, y borrarlas dejaría el correo sin su evidencia.
    if (RECHAZOS_SIN_ESCRITURA.has(r.codigo)) await borrarFotos(bucket, e.fotos, e.devolucionId);
    return r;
  }
  // D6: solo si la pieza vuelve a la venta cambia lo que ofrece el catálogo (R10).
  if (e.reingresar) updateTag("productos");
  avisarDespues(e.pedidoId);
  return r;
}

// ── B4-bis T18 · Reponer la pieza de una reclamación (T&C 7.3, Política 5.1 y la Ayuda) ──────

/**
 * «Reponer la pieza»: la tienda manda otra pieza por la reclamación (0048 §13). La RPC revisa los
 * roles (los del envío), saca la pieza del inventario con un movimiento ligado al pedido, deja la
 * reclamación «repuesta» y encola «Te enviamos otra pieza»; no mueve dinero. Repetirla no saca otra
 * pieza; con la reclamación ya repuesta, solo agrega la guía que faltaba. Sin pieza disponible,
 * el panel lo dice como tal: «no hay pieza para reponer: ofrece el reembolso».
 */
export async function reponerPiezaAction(e: {
  devolucionId: string;
  pedidoId: string;
  /** Vacío al agregar solo la guía de una reposición ya registrada. */
  piezas: { itemId: string; cantidad: number }[];
  guia: string;
  paqueteria: string | null;
}): Promise<ResultadoPanel<{ ya_repuesta: boolean; guia_agregada: boolean }>> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc<{ ya_repuesta: boolean; guia_agregada: boolean }>(
    await supabase.rpc("reponer_pieza", {
      p_devolucion_id: e.devolucionId,
      p_piezas: e.piezas.length
        ? e.piezas.map((p) => ({ item_id: p.itemId, cantidad: p.cantidad }))
        : NULO,
      p_guia: e.guia.trim() || NULO,
      p_paqueteria: e.paqueteria || NULO,
    }),
  );
  if (!r.ok) return r.codigo === "STOCK_INSUFICIENTE" ? fallo("SIN_PIEZA_PARA_REPONER") : r;
  // La pieza sale del inventario: la tienda web deja de ofrecer lo que ya no hay.
  if (!r.datos.ya_repuesta) updateTag("productos");
  avisarDespues(e.pedidoId);
  return r;
}
