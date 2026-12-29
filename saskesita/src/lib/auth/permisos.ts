/**
 * Roles y permisos del panel, sin dependencias de servidor: los usan el layout,
 * el menú, «Hoy» y las pruebas unit. `roles.ts` los reexporta, así que quien ya
 * los importaba de ahí no cambia.
 */

/** Coincide con la columna `rol` de `usuarios_admin`. */
export type Rol = "administradora" | "auxiliar" | "almacen";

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
  | "preventas"
  | "portada"
  | "mensajes"
  | "seguridad";

/**
 * Qué roles ven cada sección. «Hoy» (`dashboard`) lo ven todos. La base de datos
 * vuelve a revisar el rol en cada RPC: esto solo decide qué se pinta.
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
  // Dinero de las clientas (CLABE incluida): solo la administradora (3j).
  reembolsos: ["administradora"],
  // Fase 5 (spec preventas §6): la llegada la registran administradora y auxiliar. El spec de
  // panel-hoy §2 pone Preventas en la barra del almacén: decisión abierta del usuario, no se toma aquí.
  preventas: ["administradora", "auxiliar"],
  portada: ["administradora"],
  mensajes: ["administradora", "auxiliar"],
  seguridad: ["administradora"],
};

export function puedeAcceder(rol: Rol, seccion: Seccion): boolean {
  return PERMISOS_POR_SECCION[seccion].includes(rol);
}

export function seccionesPermitidas(rol: Rol): Seccion[] {
  return (Object.keys(PERMISOS_POR_SECCION) as Seccion[]).filter((s) => puedeAcceder(rol, s));
}
