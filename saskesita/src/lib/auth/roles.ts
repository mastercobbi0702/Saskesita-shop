import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { obtenerUsuario } from "@/lib/auth/session";
import type { UsuarioAdminRow } from "@/types/database";
import type { Rol } from "./permisos";

export {
  PERMISOS_POR_SECCION,
  puedeAcceder,
  seccionesPermitidas,
  type Rol,
  type Seccion,
} from "./permisos";

/**
 * Datos del usuario administrativo (subconjunto de `usuarios_admin`).
 */
export interface UsuarioAdmin {
  nombre: string;
  rol: Rol;
  activo: boolean;
}

/**
 * Consulta la tabla `usuarios_admin` por el `auth.uid()` del usuario actual y
 * devuelve `{ nombre, rol, activo }`, o `null` si no hay sesión o el usuario
 * no es parte del personal administrativo.
 *
 * Pensado para Server Components, Server Actions y Route Handlers. Va en `cache`
 * de React: el layout, `generateMetadata` y la página del panel lo piden en el
 * mismo render y la sesión se lee una sola vez.
 */
export const obtenerUsuarioAdmin = cache(async (): Promise<UsuarioAdmin | null> => {
  const usuario = await obtenerUsuario();
  if (!usuario) return null;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("usuarios_admin")
    .select("nombre, rol, activo")
    .eq("auth_user_id", usuario.id)
    .maybeSingle<Pick<UsuarioAdminRow, "nombre" | "rol" | "activo">>();

  if (error || !data) return null;

  return {
    nombre: data.nombre,
    rol: data.rol,
    activo: data.activo,
  };
});

/**
 * Asegura que el usuario actual sea personal administrativo activo y, además,
 * tenga uno de los roles permitidos. Si no cumple:
 *
 * - sin sesión / no es admin / inactivo → redirige a `/login`
 * - es admin activo pero su rol no está permitido → redirige a `/panel`
 *
 * Devuelve los datos del usuario administrativo cuando el acceso es válido,
 * para poder usarlos en la página que invoca el helper.
 */
export async function requiereRol(
  rolesPermitidos: Rol[],
): Promise<UsuarioAdmin> {
  const admin = await obtenerUsuarioAdmin();

  if (!admin || !admin.activo) {
    redirect("/login");
  }

  if (!rolesPermitidos.includes(admin.rol)) {
    // Tiene cuenta válida pero no permiso para esta sección.
    redirect("/panel");
  }

  return admin;
}
