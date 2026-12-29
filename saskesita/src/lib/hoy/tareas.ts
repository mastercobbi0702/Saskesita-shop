import { PERMISOS_POR_SECCION, type Rol, type Seccion } from "@/lib/auth/permisos";
import { fechaHoraPanel, whatsappDe, type Semaforo } from "@/lib/comprobantes/revision";
import { formatearInstante } from "@/lib/fechas";

/**
 * «Hoy» (spec panel-hoy §1 y Anexo A). `tareas_hoy()` devuelve una fila por cola
 * (conteo, rojos, ámbar y el caso más viejo), ya filtradas por rol. Aquí se
 * juntan en las tarjetas de la maqueta, en orden fijo; las de 0 no se muestran.
 */

export type ClaveCola =
  | "comprobantes"
  | "mensajes_sin_contestar"
  | "pagos_tardios"
  | "cancelaciones_clienta"
  | "contra_entrega"
  | "por_preparar"
  | "sin_guia"
  | "pagos_de_mas"
  | "reembolsos"
  | "reclamaciones"
  | "devoluciones"
  | "retrasos"
  | "esperando_eleccion"
  | "cierres_hoy"
  | "liquidaciones"
  | "preventas_atrasadas"
  | "avisos_sin_entregar"
  | "preventas_sin_pieza"
  | "esperando_hoy"
  | "enviados_sin_entregar"
  | "sin_foto"
  | "sin_pais"
  | "preventas_sin_fecha"
  | "stock_bajo"
  | "avisame";

export interface CasoCola {
  id: string | null;
  etiqueta: string | null;
  desde: string | null;
  vence: string | null;
  telefono: string | null;
}

export interface Cola {
  clave: ClaveCola;
  total: number;
  rojos: number;
  ambar: number;
  caso: CasoCola | null;
}

export interface ResumenHoy {
  pedidos_nuevos: number;
  comprobantes_aprobados: number;
  envios: number;
}

export interface TareasHoy {
  colas: Cola[];
  resumen: ResumenHoy | null;
}

interface DefCola {
  seccion: Seccion;
  /** Su pedazo del detalle de la tarjeta: «3 sin foto». */
  parte: (n: number) => string;
  href: string;
  /** A qué apunta el caso más viejo. */
  caso: "pedido" | "producto" | "conversacion";
  /** Cómo se lee `caso.vence`; sin esto el caso dice su antigüedad. */
  vence?: string;
}

const pl = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/**
 * «Enviados sin entregar»: más de estos días hábiles desde que el pedido salió. Lo cuenta la regla de la base
 * `_enviados_sin_entregar()` (0051 §4), que leen la cola de «Hoy» y el filtro de Envíos; aquí solo va en los
 * textos. Si cambia, cambia también la regla: enviados-sin-entregar.test.ts exige el mismo número.
 */
export const DIAS_HABILES_SIN_ENTREGAR = 20;

/** Mismo orden que la tabla `permisos` de `tareas_hoy()` (0042_panel_hoy.sql §1). */
export const COLAS: Record<ClaveCola, DefCola> = {
  comprobantes: {
    seccion: "validacion_pagos",
    parte: (n) => pl(n, "ronda por revisar", "rondas por revisar"),
    href: "/panel/validacion-pagos/rapida",
    caso: "pedido",
  },
  mensajes_sin_contestar: {
    seccion: "mensajes",
    parte: (n) => `${n} sin contestar`,
    href: "/panel/mensajes?filtro=sin_contestar",
    caso: "conversacion",
  },
  pagos_tardios: {
    seccion: "validacion_pagos",
    parte: (n) => pl(n, "pago tardío", "pagos tardíos"),
    href: "/panel/validacion-pagos?pestana=tardios",
    caso: "pedido",
  },
  cancelaciones_clienta: {
    seccion: "pedidos",
    parte: (n) => pl(n, "cancelado por la clienta hoy", "cancelados por la clienta hoy"),
    href: "/panel/pedidos?estado=cancelado",
    caso: "pedido",
  },
  // H5: siguen en «pendiente de pago» y la bandeja de Envíos sin filtro no las trae (solo pagados en adelante).
  contra_entrega: {
    seccion: "envios",
    parte: (n) => `${n} hoy o mañana`,
    href: "/panel/envios?estado=contra_entrega",
    caso: "pedido",
    vence: "apartado hasta el",
  },
  por_preparar: {
    seccion: "envios",
    parte: (n) => pl(n, "pagado sin preparar", "pagados sin preparar"),
    href: "/panel/envios",
    caso: "pedido",
  },
  sin_guia: { seccion: "envios", parte: (n) => `${n} sin guía`, href: "/panel/envios", caso: "pedido" },
  pagos_de_mas: {
    seccion: "reembolsos",
    parte: (n) => pl(n, "pago de más", "pagos de más"),
    href: "/panel/reembolsos?pestana=por-transferir",
    caso: "pedido",
    vence: "transferir antes del",
  },
  reembolsos: {
    seccion: "reembolsos",
    parte: (n) => pl(n, "reembolso", "reembolsos"),
    href: "/panel/reembolsos?pestana=por-transferir",
    caso: "pedido",
    vence: "transferir antes del",
  },
  reclamaciones: {
    seccion: "reembolsos",
    parte: (n) => pl(n, "reclamación", "reclamaciones"),
    href: "/panel/reembolsos?pestana=devoluciones",
    caso: "pedido",
    vence: "responder antes del",
  },
  devoluciones: {
    seccion: "reembolsos",
    parte: (n) => pl(n, "devolución por recibir", "devoluciones por recibir"),
    href: "/panel/reembolsos?pestana=devoluciones",
    caso: "pedido",
  },
  retrasos: {
    seccion: "reembolsos",
    parte: (n) => pl(n, "propuesta", "propuestas"),
    href: "/panel/reembolsos?pestana=propuestas",
    caso: "pedido",
    vence: "sale sola el",
  },
  esperando_eleccion: {
    seccion: "reembolsos",
    parte: (n) => `${n} con más de 7 días`,
    href: "/panel/reembolsos?pestana=esperando-eleccion",
    caso: "pedido",
  },
  cierres_hoy: {
    seccion: "preventas",
    parte: (n) => pl(n, "cierra hoy", "cierran hoy"),
    href: "/panel/preventas",
    caso: "producto",
    vence: "cierra el",
  },
  liquidaciones: {
    seccion: "pedidos",
    parte: (n) => pl(n, "liquidación hoy o en gracia", "liquidaciones hoy o en gracia"),
    href: "/panel/pedidos?estado=preventa_anticipo",
    caso: "pedido",
    vence: "vence",
  },
  preventas_atrasadas: {
    seccion: "preventas",
    parte: (n) => pl(n, "clienta espera piezas atrasadas", "clientas esperan piezas atrasadas"),
    href: "/panel/preventas",
    caso: "pedido",
  },
  // El aviso de liquidación de una preventa (AVISO_NO_ENTREGADO) o, desde la revisión 2 de B7-ter T1 (D-c),
  // el recordatorio de un pago por transferencia al que se le recorrió el plazo (RECORDATORIO_NO_ENTREGADO).
  avisos_sin_entregar: {
    seccion: "configuracion",
    parte: (n) => pl(n, "aviso de pago sin entregar", "avisos de pago sin entregar"),
    href: "/panel/configuracion#correos",
    caso: "pedido",
  },
  // B5 T12 (3): la preventa pagada que se quedó sin su pieza al vencer (PREVENTA_PAGADA_SIN_PIEZA, 0049).
  preventas_sin_pieza: {
    seccion: "pedidos",
    parte: (n) => pl(n, "pedido pagado sin su pieza de preventa", "pedidos pagados sin su pieza de preventa"),
    href: "/panel/pedidos?estado=pagado",
    caso: "pedido",
  },
  esperando_hoy: {
    seccion: "validacion_pagos",
    parte: (n) => pl(n, "pago vence hoy", "pagos vencen hoy"),
    href: "/panel/validacion-pagos?pestana=esperando",
    caso: "pedido",
    vence: "vence",
  },
  // D3: solo los atorados (la misma regla que la cola), no toda la bandeja.
  enviados_sin_entregar: {
    seccion: "envios",
    parte: (n) => `${n} con más de ${DIAS_HABILES_SIN_ENTREGAR} días hábiles`,
    href: "/panel/envios?estado=sin_entregar",
    caso: "pedido",
  },
  sin_foto: { seccion: "productos", parte: (n) => `${n} sin foto`, href: "/panel/productos", caso: "producto" },
  sin_pais: { seccion: "productos", parte: (n) => `${n} sin país de origen`, href: "/panel/productos", caso: "producto" },
  preventas_sin_fecha: {
    seccion: "productos",
    parte: (n) => pl(n, "preventa sin fecha estimada", "preventas sin fecha estimada"),
    href: "/panel/productos",
    caso: "producto",
  },
  stock_bajo: { seccion: "inventario", parte: (n) => `${n} con stock bajo`, href: "/panel/inventario", caso: "producto" },
  avisame: {
    seccion: "inventario",
    parte: (n) => pl(n, "«Avísame» por atender", "«Avísame» por atender"),
    href: "/panel/inventario",
    caso: "producto",
  },
};

export interface DefTarjeta {
  clave: string;
  titulo: string;
  accion: string;
  colas: ClaveCola[];
}

/** Orden fijo de la maqueta (spec §1; Anexo A agrega cancelaciones, devoluciones, reclamaciones y enviados). */
export const TARJETAS: DefTarjeta[] = [
  { clave: "comprobantes", titulo: "Comprobantes por revisar", accion: "Revisar", colas: ["comprobantes"] },
  { clave: "mensajes", titulo: "Mensajes sin contestar", accion: "Ver", colas: ["mensajes_sin_contestar"] },
  { clave: "pagos_tardios", titulo: "Pagos tardíos por decidir", accion: "Decidir", colas: ["pagos_tardios"] },
  { clave: "cancelaciones", titulo: "La clienta canceló: no enviar", accion: "Ver", colas: ["cancelaciones_clienta"] },
  { clave: "contra_entrega", titulo: "Contra entregas por coordinar", accion: "Ver", colas: ["contra_entrega"] },
  { clave: "envios", titulo: "Por preparar y por enviar", accion: "Ver", colas: ["por_preparar", "sin_guia"] },
  { clave: "dinero", titulo: "Reembolsos por transferir", accion: "Transferir", colas: ["pagos_de_mas", "reembolsos"] },
  { clave: "devoluciones", titulo: "Devoluciones y reclamaciones", accion: "Ver", colas: ["reclamaciones", "devoluciones"] },
  { clave: "retrasos", titulo: "Propuestas de retraso por confirmar", accion: "Confirmar", colas: ["retrasos"] },
  { clave: "esperando_eleccion", titulo: "Compensaciones esperando elección", accion: "Ver", colas: ["esperando_eleccion"] },
  {
    clave: "preventas",
    titulo: "Preventas",
    accion: "Ver",
    colas: ["cierres_hoy", "liquidaciones", "preventas_atrasadas", "avisos_sin_entregar", "preventas_sin_pieza"],
  },
  { clave: "esperando_hoy", titulo: "Esperando pago que vence hoy", accion: "Extender", colas: ["esperando_hoy"] },
  { clave: "enviados", titulo: "Enviados sin entregar", accion: "Ver", colas: ["enviados_sin_entregar"] },
  {
    clave: "catalogo",
    titulo: "Catálogo",
    accion: "Ver",
    colas: ["sin_foto", "sin_pais", "preventas_sin_fecha", "stock_bajo", "avisame"],
  },
];

export interface Tarjeta {
  clave: string;
  titulo: string;
  accion: string;
  href: string;
  total: number;
  semaforo: Semaforo;
  detalle: string;
  caso: { texto: string; href: string | null; whatsapp: string | null } | null;
}

/** Las colas que `tareas_hoy()` le devuelve a cada rol (la prueba de integración compara). */
export function colasVisibles(rol: Rol): ClaveCola[] {
  return (Object.keys(COLAS) as ClaveCola[]).filter((k) => PERMISOS_POR_SECCION[COLAS[k].seccion].includes(rol));
}

export function antiguedad(desdeIso: string, ahora: number = Date.now()): string {
  const min = Math.max(0, Math.floor((ahora - Date.parse(desdeIso)) / 60_000));
  if (min < 60) return `hace ${min} min`;
  const horas = Math.floor(min / 60);
  if (horas < 24) return `hace ${horas} h`;
  const dias = Math.floor(horas / 24);
  return dias === 1 ? "hace 1 día" : `hace ${dias} días`;
}

/** Lo mismo que `antiguedad`, sin «hace»: «5 h», «1 día» (diseño 11: «el más viejo lleva 5 h»). */
export function cuantoLleva(desdeIso: string, ahora: number = Date.now()): string {
  return antiguedad(desdeIso, ahora).slice("hace ".length);
}

/** wa.me con el mensaje listo (spec §7: sin costo; no hay WhatsApp automático). */
export function enlaceWhatsAppPago(telefono: string | null, numero: string): string | null {
  const base = whatsappDe(telefono);
  if (!base) return null;
  const texto =
    `Hola, te escribo de Saskesita por tu pedido ${numero}: hoy vence el plazo para subir tu comprobante. ` +
    "Si necesitas más tiempo, dime y te lo amplío.";
  return `${base}?text=${encodeURIComponent(texto)}`;
}

/** A qué sección pertenece el caso más viejo de una cola y qué pantalla lo abre. */
function destinoCaso(tipo: DefCola["caso"], id: string): { seccion: Seccion; href: string } {
  switch (tipo) {
    case "pedido":
      return { seccion: "pedidos", href: `/panel/pedidos/${id}` };
    case "producto":
      return { seccion: "productos", href: `/panel/productos/${id}/editar` };
    case "conversacion":
      return { seccion: "mensajes", href: `/panel/mensajes/${id}` };
  }
}

function textoCaso(clave: ClaveCola, caso: CasoCola, rol: Rol, ahora: number): NonNullable<Tarjeta["caso"]> {
  const def = COLAS[clave];
  const quien = caso.etiqueta ?? "";
  // La conversación no trae nombre ni teléfono a «Hoy» (P2·T4): solo cuánto lleva esperando (diseño 11).
  const texto =
    def.caso === "conversacion"
      ? caso.desde
        ? `el más viejo lleva ${cuantoLleva(caso.desde, ahora)}`
        : quien
      : caso.vence && def.vence
        ? `${quien} · ${def.vence} ${fechaHoraPanel(caso.vence)}`
        : caso.desde
          ? `el más viejo: ${quien}, ${antiguedad(caso.desde, ahora)}`
          : quien;
  // Sin enlace si el rol no puede abrir esa pantalla (la auxiliar no edita productos; el almacén no abre pedidos
  // ni mensajes).
  const destino = caso.id ? destinoCaso(def.caso, caso.id) : null;
  const href = destino && PERMISOS_POR_SECCION[destino.seccion].includes(rol) ? destino.href : null;
  return { texto, href, whatsapp: clave === "esperando_hoy" ? enlaceWhatsAppPago(caso.telefono, quien) : null };
}

export function armarTarjetas(colas: Cola[], rol: Rol, ahora: number = Date.now()): Tarjeta[] {
  const porClave = new Map(colas.map((c) => [c.clave, c]));
  return TARJETAS.flatMap((t) => {
    const suyas = t.colas.map((k) => porClave.get(k)).filter((c): c is Cola => !!c && c.total > 0);
    if (suyas.length === 0) return [];
    const primera = suyas[0];
    const semaforo: Semaforo = suyas.some((c) => c.rojos > 0)
      ? "rojo"
      : suyas.some((c) => c.ambar > 0)
        ? "ambar"
        : "normal";
    return [
      {
        clave: t.clave,
        titulo: t.titulo,
        accion: t.accion,
        href: COLAS[primera.clave].href,
        total: suyas.reduce((s, c) => s + c.total, 0),
        semaforo,
        detalle: suyas.map((c) => COLAS[c.clave].parte(c.total)).join(" · "),
        caso: primera.caso ? textoCaso(primera.clave, primera.caso, rol, ahora) : null,
      },
    ];
  });
}

export function textoResumen(r: ResumenHoy | null): string {
  if (!r) return "No tienes pendientes.";
  return (
    `No tienes pendientes. Hoy: ${pl(r.pedidos_nuevos, "pedido nuevo", "pedidos nuevos")}, ` +
    `${pl(r.comprobantes_aprobados, "comprobante aprobado", "comprobantes aprobados")} y ` +
    `${pl(r.envios, "paquete enviado", "paquetes enviados")}.`
  );
}

/** «viernes, 28 de noviembre» en hora del Centro. */
export function fechaDeHoy(ahora: number = Date.now()): string {
  return formatearInstante(new Date(ahora).toISOString(), { weekday: "long", day: "numeric", month: "long" });
}
