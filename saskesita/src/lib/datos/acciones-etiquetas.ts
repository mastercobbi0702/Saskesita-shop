"use server";

import { revalidateTag } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { obtenerUsuarioAdmin } from "@/lib/auth/roles";
import {
  NOMBRE_TIPO,
  prepararEtiqueta,
  type EtiquetaInput,
  type TipoEtiqueta,
} from "@/lib/datos/etiquetas-catalogo";

/**
 * Server Actions de Series y Fabricantes (Sección 6 §2.9), con el patrón de
 * acciones-categorias.ts: la RLS `*_escribe_administradora` (0045) autoriza la escritura y
 * cada acción comprueba antes que sea la administradora activa.
 */

export type ResultadoEtiqueta = { ok: true } | { ok: false; error: string };

const TIPOS: readonly TipoEtiqueta[] = ["fabricantes", "franquicias"];

async function esAdministradora(): Promise<boolean> {
  const admin = await obtenerUsuarioAdmin();
  return !!admin && admin.activo && admin.rol === "administradora";
}

/**
 * Cliente sin tipos por tabla: las dos tablas comparten forma y la validación
 * vive en prepararEtiqueta; así una sola acción sirve para las dos.
 */
async function cliente(): Promise<SupabaseClient> {
  return (await createClient()) as unknown as SupabaseClient;
}

function refrescar(): void {
  revalidateTag("productos", "max");
  revalidateTag("franquicias", "max");
  revalidateTag("fabricantes", "max");
}

export async function guardarEtiquetaAction(
  tipo: TipoEtiqueta,
  id: string | null,
  datos: EtiquetaInput,
): Promise<ResultadoEtiqueta> {
  if (!TIPOS.includes(tipo) || !(await esAdministradora())) {
    return { ok: false, error: "No autorizado." };
  }
  const prep = prepararEtiqueta(tipo, datos);
  if (!prep.ok) return prep;

  const sb = await cliente();
  const { error } = id
    ? await sb.from(tipo).update(prep.valor).eq("id", id)
    : await sb.from(tipo).insert(prep.valor);
  if (error) {
    const textos = NOMBRE_TIPO[tipo];
    return {
      ok: false,
      error:
        error.code === "23505"
          ? `Ya existe ${textos.uno} con ese nombre o ese slug.`
          : `No se pudo guardar ${textos.el}.`,
    };
  }
  refrescar();
  return { ok: true };
}

export async function eliminarEtiquetaAction(
  tipo: TipoEtiqueta,
  id: string,
): Promise<ResultadoEtiqueta> {
  if (!TIPOS.includes(tipo) || !(await esAdministradora())) {
    return { ok: false, error: "No autorizado." };
  }
  const sb = await cliente();
  // La FK es ON DELETE SET NULL: los productos se quedan sin esa serie o ese
  // fabricante. En fabricantes, ANTES se limpia la marca espejo (§2.9) para
  // que no reaparezca como «Marca heredada».
  if (tipo === "fabricantes") {
    const { error } = await sb
      .from("productos")
      .update({ marca: null })
      .eq("fabricante_id", id);
    if (error) {
      return { ok: false, error: "No se pudo quitar la marca de sus productos." };
    }
  }
  const { error } = await sb.from(tipo).delete().eq("id", id);
  if (error) return { ok: false, error: `No se pudo borrar ${NOMBRE_TIPO[tipo].el}.` };
  refrescar();
  return { ok: true };
}
