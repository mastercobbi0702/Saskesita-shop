"use server";

import { revalidateTag } from "next/cache";
import { obtenerUsuarioAdmin } from "@/lib/auth/roles";
import { exigirMismoOrigen } from "@/lib/seguridad/origen";
import { createClient } from "@/lib/supabase/server";

export type ResultadoPortada = { ok: true } | { ok: false; error: string };

/**
 * Elige el producto del héroe de la portada (spec panel-hoy §5; columna
 * `productos.destacado_portada` de M1, a lo más uno por el índice único
 * `productos_un_destacado`). `null` lo quita: la portada usa el producto
 * comprable más nuevo con foto (fase 4 y 7b).
 */
export async function destacarProductoAction(productoId: string | null): Promise<ResultadoPortada> {
  await exigirMismoOrigen();
  const admin = await obtenerUsuarioAdmin();
  if (!admin || !admin.activo || admin.rol !== "administradora") {
    return { ok: false, error: "No tienes permiso para esta acción." };
  }

  const supabase = await createClient();
  if (productoId !== null) {
    const { data, error } = await supabase
      .from("productos")
      .select("estado, imagenes")
      .eq("id", productoId)
      .maybeSingle<{ estado: string; imagenes: string[] }>();
    if (error) return { ok: false, error: "No se pudo leer el producto." };
    if (!data || data.estado !== "activo" || data.imagenes.length === 0) {
      return { ok: false, error: "Solo se puede destacar un producto activo con foto." };
    }
  }

  // shortcut: dos UPDATE sin transacción; si falla el segundo, la portada queda sin destacado y usa el más nuevo con foto. Pasar a una RPC si llega a estorbar.
  const quitar = await supabase.from("productos").update({ destacado_portada: false }).eq("destacado_portada", true);
  if (quitar.error) return { ok: false, error: "No se pudo cambiar el destacado." };
  if (productoId !== null) {
    const poner = await supabase.from("productos").update({ destacado_portada: true }).eq("id", productoId);
    if (poner.error) return { ok: false, error: "No se pudo cambiar el destacado." };
  }

  revalidateTag("productos", "max");
  revalidateTag("catalogo", "max");
  revalidateTag("portada", "max");
  return { ok: true };
}
