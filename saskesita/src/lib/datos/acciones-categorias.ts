"use server";

import { revalidateTag } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { obtenerUsuarioAdmin } from "@/lib/auth/roles";

/**
 * Server Actions del CRUD de categorías del catálogo.
 *
 * El admin autenticado escribe gracias a la política RLS `categorias_admin_all`
 * (0005). Aun así cada acción valida primero que quien la invoca sea la
 * administradora (defensa en profundidad) y traduce los errores de la BD.
 */

/** Código de violación de UNIQUE en Postgres (slug duplicado). */
const ERR_UNIQUE = "23505";

/** Datos de una categoría tal como llegan del formulario del panel. */
export interface CategoriaInput {
  nombre: string;
  /** Slug deseado; si va vacío se genera del nombre. */
  slug: string;
  icono: string | null;
  orden: number;
  activo: boolean;
}

export type ResultadoCategoria =
  | { ok: true; id?: string }
  | { ok: false; error: string };

/** Slug normalizado: minúsculas, sin acentos, separadores → guiones. */
function generarSlug(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Devuelve el texto recortado, o null si queda vacío. */
function textoOpcional(v: string | null, max: number): string | null {
  const t = (v ?? "").trim().slice(0, max);
  return t === "" ? null : t;
}

/** ¿Quien invoca es la administradora activa? */
async function esAdministradora(): Promise<boolean> {
  const admin = await obtenerUsuarioAdmin();
  return !!admin && admin.activo && admin.rol === "administradora";
}

/** Invalida las cachés del catálogo público (categorías y productos). */
function refrescarCatalogo(): void {
  revalidateTag("catalogo", "max");
  revalidateTag("categorias", "max");
  revalidateTag("productos", "max");
}

/** Valida y normaliza el payload del formulario. */
function prepararDatos(
  datos: CategoriaInput,
): { ok: true; valor: { nombre: string; slug: string; icono: string | null; orden: number; activo: boolean } } | { ok: false; error: string } {
  const nombre = datos.nombre.trim().slice(0, 80);
  if (!nombre) return { ok: false, error: "El nombre es obligatorio." };

  const slug = datos.slug.trim()
    ? generarSlug(datos.slug)
    : generarSlug(nombre);
  if (!slug) {
    return { ok: false, error: "No se pudo generar un slug válido del nombre." };
  }

  const orden = Number.isFinite(datos.orden) ? Math.trunc(datos.orden) : 0;

  return {
    ok: true,
    valor: {
      nombre,
      slug,
      icono: textoOpcional(datos.icono, 8),
      orden,
      activo: !!datos.activo,
    },
  };
}

export async function crearCategoriaAction(
  datos: CategoriaInput,
): Promise<ResultadoCategoria> {
  if (!(await esAdministradora())) return { ok: false, error: "No autorizado." };

  const prep = prepararDatos(datos);
  if (!prep.ok) return prep;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("categorias")
    .insert(prep.valor)
    .select("id")
    .single<{ id: string }>();

  if (error) {
    if (error.code === ERR_UNIQUE) {
      return {
        ok: false,
        error: `Ya existe una categoría con el slug "${prep.valor.slug}".`,
      };
    }
    return { ok: false, error: "No se pudo crear la categoría." };
  }

  refrescarCatalogo();
  return { ok: true, id: data?.id };
}

export async function actualizarCategoriaAction(
  id: string,
  datos: CategoriaInput,
): Promise<ResultadoCategoria> {
  if (!(await esAdministradora())) return { ok: false, error: "No autorizado." };

  const prep = prepararDatos(datos);
  if (!prep.ok) return prep;

  const supabase = await createClient();
  const { error } = await supabase
    .from("categorias")
    .update(prep.valor)
    .eq("id", id);

  if (error) {
    if (error.code === ERR_UNIQUE) {
      return {
        ok: false,
        error: `Ya existe una categoría con el slug "${prep.valor.slug}".`,
      };
    }
    return { ok: false, error: "No se pudo actualizar la categoría." };
  }

  refrescarCatalogo();
  return { ok: true, id };
}

export async function eliminarCategoriaAction(
  id: string,
): Promise<ResultadoCategoria> {
  if (!(await esAdministradora())) return { ok: false, error: "No autorizado." };

  const supabase = await createClient();
  // La FK `productos.categoria_id → categorias(id)` es ON DELETE SET NULL, así
  // que borrar una categoría NO borra sus productos: solo quedan sin categoría.
  const { error } = await supabase.from("categorias").delete().eq("id", id);

  if (error) return { ok: false, error: "No se pudo eliminar la categoría." };

  refrescarCatalogo();
  return { ok: true };
}
