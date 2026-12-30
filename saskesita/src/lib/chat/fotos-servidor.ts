import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  MIME_POR_EXTENSION,
  TAMANO_MAXIMO,
  esMimeFotoChat,
  firmaCoincide,
  type MimeFotoChat,
} from "@/lib/archivos/firma-archivo";
import { RUTA_FOTO } from "@/lib/chat/reglas";

export type FotoRevisada = { ok: true; sha256: string; mime: MimeFotoChat; tamano: number } | { ok: false };

/**
 * Baja `ruta` del depósito `mensajes` con el service role y revisa el tamaño (1 a TAMANO_MAXIMO), el tipo
 * (el de la extensión, con MIME_POR_EXTENSION) y la firma de los bytes (firmaCoincide). Si no pasa, borra el
 * archivo y regresa { ok: false }. Si pasa, regresa su sha256 en hexadecimal.
 * Una ruta sin la forma de RUTA_FOTO no toca el depósito.
 */
export async function revisarFotoSubida(admin: SupabaseClient, ruta: string): Promise<FotoRevisada> {
  const m = RUTA_FOTO.exec(ruta);
  const mime = m ? MIME_POR_EXTENSION[m[1]] : undefined;
  if (!mime || !esMimeFotoChat(mime)) return { ok: false };
  const deposito = admin.storage.from("mensajes");
  const { data: blob, error } = await deposito.download(ruta);
  const bytes = blob && !error ? new Uint8Array(await blob.arrayBuffer()) : null;
  const tipoGuardado = blob ? blob.type.split(";")[0].trim() : "";
  if (
    !bytes ||
    bytes.length === 0 ||
    bytes.length > TAMANO_MAXIMO ||
    (tipoGuardado !== "" && tipoGuardado !== mime) ||
    !firmaCoincide(bytes, mime)
  ) {
    // Solo ese objeto: la ruta ya pasó RUTA_FOTO.
    await deposito.remove([ruta]);
    return { ok: false };
  }
  return { ok: true, sha256: createHash("sha256").update(bytes).digest("hex"), mime, tamano: bytes.length };
}
