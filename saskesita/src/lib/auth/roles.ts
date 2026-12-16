import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { obtenerUsuario } from "@/lib/auth/session";
import type { UsuarioAdminRow } from "@/types/database";

/**
 * Roles del personal administrativo de Saskesita.
 * Coincide con la columna `rol` de la tabla `usuarios_admin` (creada por otro
 * agente; aquí solo la consumimos).
 */
export type Rol = "administradora" | "auxiliar" | "almacen";

/**
 * Secciones del panel de administración sobre las que se controla el acceso.
 */
export type Seccion =
  | "dashboard"
  | "inventario"
  | "pedidos"
  | "validacion_pagos"
  | "envios"
  | "productos"
  | "categorias"
  | "clientes"
  | "boletin"
  | "cupones"
  | "reportes"
  | "configuracion"
  | "legales"
  | "reembolsos"
  | "preventas";

/**
 * Datos del usuario administrativo (subconjunto de `usuarios_admin`).
 */
export interface UsuarioAdmin {
  nombre: string;
  rol: Rol;
  activo: boolean;
}

/**
 * Matriz de permisos: qué roles pueden ver/usar cada sección del panel.
 *
 * - administradora → todo
 * - auxiliar → pedidos, envíos y validación de pagos
 * - almacén → inventario
 *
 * El dashboard es visible para todos los roles (es la pantalla de inicio).
 */
export const PERMISOS_POR_SECCION: Record<Seccion, Rol[]> = {
  dashboard: ["administradora", "auxiliar", "almacen"],
  inventario: ["administradora", "almacen"],
  pedidos: ["administradora", "auxiliar"],
  validacion_pagos: ["administradora", "auxiliar"],
  envios: ["administradora", "auxiliar"],
  productos: ["administradora"],
  categorias: ["administradora"],
  clientes: ["administradora"],
  boletin: ["administradora"],
  cupones: ["administradora"],
  reportes: ["administradora"],
  configuracion: ["administradora"],
  legales: ["administradora"],
  // Dinero de las clientas (CLABE incluida): solo la administradora (spec §8.2).
  reembolsos: ["administradora"],
  // Fase 5 (spec preventas §6): la llegada la registran administradora y auxiliar;
  // saltar, fecha, cierre, cancelación y existencia los revisa la BD (solo administradora).
  preventas: ["administradora", "auxiliar"],
};

/**
 * Indica si un rol tiene acceso a una sección concreta del panel.
 */
export function puedeAcceder(rol: Rol, seccion: Seccion): boolean {
  return PERMISOS_POR_SECCION[seccion].includes(rol);
}

/**
 * Devuelve las secciones a las que un rol tiene acceso (útil para construir
 * el menú lateral según el rol).
 */
export function seccionesPermitidas(rol: Rol): Seccion[] {
  return (Object.keys(PERMISOS_POR_SECCION) as Seccion[]).filter((seccion) =>
    puedeAcceder(rol, seccion),
  );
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
