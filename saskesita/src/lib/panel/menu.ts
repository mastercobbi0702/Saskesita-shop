import { PERMISOS_POR_SECCION, type Rol, type Seccion } from "@/lib/auth/permisos";

/**
 * Menú del panel (spec panel-hoy §2): 5 grupos en la computadora y, en el
 * celular, una barra de hasta 5 botones por rol con «Más» para el resto.
 * Módulo puro: lo arma el layout en el servidor y lo pinta el cliente.
 */

export type TituloGrupo = "Hoy" | "Ventas" | "Catálogo" | "Tienda" | "Ajustes";

export interface EnlacePanel {
  etiqueta: string;
  href: string;
  icono: string;
  grupo: TituloGrupo;
  contador?: number;
  leyenda?: string;
}

export interface GrupoMenu {
  titulo: TituloGrupo;
  enlaces: EnlacePanel[];
}

interface DefEnlace {
  seccion: Seccion;
  etiqueta: string;
  href: string;
  icono: string;
  grupo: TituloGrupo;
  contador?: "porRevisar" | "porTransferir" | "sinLeer";
}

const GRUPOS: TituloGrupo[] = ["Hoy", "Ventas", "Catálogo", "Tienda", "Ajustes"];

export const ENLACES_PANEL: DefEnlace[] = [
  { seccion: "dashboard", etiqueta: "Hoy", href: "/panel", icono: "☀", grupo: "Hoy" },
  { seccion: "pedidos", etiqueta: "Pedidos", href: "/panel/pedidos", icono: "📦", grupo: "Ventas" },
  {
    seccion: "validacion_pagos",
    etiqueta: "Comprobantes",
    href: "/panel/validacion-pagos",
    icono: "🧾",
    grupo: "Ventas",
    contador: "porRevisar",
  },
  { seccion: "mensajes", etiqueta: "Mensajes", href: "/panel/mensajes", icono: "💬", grupo: "Ventas", contador: "sinLeer" },
  { seccion: "envios", etiqueta: "Envíos", href: "/panel/envios", icono: "🚚", grupo: "Ventas" },
  {
    seccion: "reembolsos",
    etiqueta: "Reembolsos y créditos",
    href: "/panel/reembolsos",
    icono: "💸",
    grupo: "Ventas",
    contador: "porTransferir",
  },
  { seccion: "clientes", etiqueta: "Clientes", href: "/panel/clientes", icono: "👥", grupo: "Ventas" },
  { seccion: "productos", etiqueta: "Productos", href: "/panel/productos", icono: "🧸", grupo: "Catálogo" },
  { seccion: "preventas", etiqueta: "Preventas", href: "/panel/preventas", icono: "⏳", grupo: "Catálogo" },
  { seccion: "inventario", etiqueta: "Inventario", href: "/panel/inventario", icono: "📋", grupo: "Catálogo" },
  { seccion: "categorias", etiqueta: "Categorías", href: "/panel/categorias", icono: "🏷", grupo: "Catálogo" },
  // Sección 6 §2.9 (7a): mismo permiso que Categorías.
  { seccion: "categorias", etiqueta: "Series", href: "/panel/series", icono: "✨", grupo: "Catálogo" },
  { seccion: "categorias", etiqueta: "Fabricantes", href: "/panel/fabricantes", icono: "🏭", grupo: "Catálogo" },
  { seccion: "portada", etiqueta: "Portada", href: "/panel/portada", icono: "🖼", grupo: "Tienda" },
  { seccion: "cupones", etiqueta: "Cupones", href: "/panel/cupones", icono: "🎟", grupo: "Tienda" },
  { seccion: "boletin", etiqueta: "Boletín", href: "/panel/boletin", icono: "💌", grupo: "Tienda" },
  { seccion: "configuracion", etiqueta: "Configuración", href: "/panel/configuracion", icono: "⚙", grupo: "Ajustes" },
  { seccion: "legales", etiqueta: "Textos legales", href: "/panel/legales", icono: "📜", grupo: "Ajustes" },
  { seccion: "seguridad", etiqueta: "Seguridad", href: "/panel/seguridad/2fa", icono: "🔐", grupo: "Ajustes" },
  { seccion: "reportes", etiqueta: "Reportes", href: "/panel/reportes", icono: "📊", grupo: "Ajustes" },
];

/**
 * Los botones de la barra del celular, en orden (spec §2, «Roles»). La barra solo muestra lo que
 * PERMISOS_POR_SECCION deja ver: la fase 5 dejó «Preventas» a administradora y auxiliar (las RPC
 * `panel_preventas` y `panel_fila_preventa` responden ROL_INSUFICIENTE al almacén). El spec pone
 * Preventas en la barra del almacén: si el usuario lo decide (ver «Decisiones abiertas»), se suma
 * `"/panel/preventas"` aquí y `almacen` a `permisos.ts`, a esas RPC y a la tabla `permisos` de tareas_hoy().
 */
const BARRA: Record<Rol, string[]> = {
  administradora: ["/panel", "/panel/validacion-pagos", "/panel/pedidos", "/panel/preventas"],
  auxiliar: ["/panel", "/panel/validacion-pagos", "/panel/pedidos", "/panel/envios"],
  almacen: ["/panel", "/panel/inventario"],
};

const LEYENDA = { porRevisar: "por revisar", porTransferir: "por transferir", sinLeer: "sin leer" } as const;

function agrupar(enlaces: EnlacePanel[]): GrupoMenu[] {
  return GRUPOS.map((titulo) => ({ titulo, enlaces: enlaces.filter((e) => e.grupo === titulo) })).filter(
    (g) => g.enlaces.length > 0,
  );
}

export function menuPara(
  rol: Rol,
  contadores: { porRevisar: number; porTransferir: number; sinLeer: number },
): { grupos: GrupoMenu[]; barra: EnlacePanel[]; mas: GrupoMenu[] } {
  const enlaces: EnlacePanel[] = ENLACES_PANEL.filter((e) => PERMISOS_POR_SECCION[e.seccion].includes(rol)).map(
    (e) => ({
      etiqueta: e.etiqueta,
      href: e.href,
      icono: e.icono,
      grupo: e.grupo,
      ...(e.contador ? { contador: contadores[e.contador], leyenda: LEYENDA[e.contador] } : {}),
    }),
  );
  const enBarra = BARRA[rol];
  return {
    grupos: agrupar(enlaces),
    barra: enBarra.map((h) => enlaces.find((e) => e.href === h)).filter((e): e is EnlacePanel => !!e),
    mas: agrupar(enlaces.filter((e) => !enBarra.includes(e.href))),
  };
}

export function esActivo(href: string, pathname: string): boolean {
  return href === "/panel" ? pathname === "/panel" : pathname === href || pathname.startsWith(`${href}/`);
}
