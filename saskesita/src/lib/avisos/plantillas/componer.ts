/**
 * Correos de la bandeja de avisos (§7). Cada plantilla convierte el `render`
 * congelado por la BD en un `Contenido` (texto plano, sin HTML) y `componer`
 * lo vuelve HTML con la marca + versión de texto + pie legal. Todo valor se
 * escapa aquí, una sola vez. La copia sale de docs/legal/ (A.7).
 */
import { ETIQUETA_CANCELACION_PANEL } from "@/lib/avisos/cancelacion-panel";
import { enlaceWhatsApp } from "@/lib/contacto";
import { boton, envolver, escaparHtml, fila } from "@/lib/correo/plantillas";
import { formatearInstante } from "@/lib/fechas";
import { pesos } from "@/lib/formato";

export interface Proveedor {
  nombre_comercial?: string;
  tipo_persona?: string;
  titular_o_razon_social?: string;
  rfc?: string;
  domicilio?: { calle?: string; numero?: string; colonia?: string; cp?: string; municipio?: string; estado?: string };
  telefono?: string;
  correo?: string;
}
export interface Renglon {
  producto_nombre: string;
  variante_desc: string | null;
  cantidad: number;
  precio_unitario: number;
  es_preventa: boolean;
  anticipo_monto: number;
  saldo_monto: number;
  anticipo_minimo: number | null;
  detalles_empaque: string | null;
  llegada_prometida: string | null;
  cancelado_en: string | null;
  cancelacion_causa: string | null;
}
export interface Compensacion {
  causa: string;
  monto_base: number;
  monto_de_pago: number;
  monto_de_saldo: number;
  bono_pct: number | null;
  opciones: string[];
  estado: string;
  opcion_elegida: string | null;
  monto_transferir: number | null;
  monto_credito: number | null;
  referencia: string | null;
  transferir_antes_de: string | null;
  medio_devolucion: string | null;
  clabe_ultimos4: string | null;
  motivo_devolucion: string | null;
  saldo_expira_en: string | null;
  /** B4-bis T15: concepto del pago del que salió (lo recibido de un envío aparte: «envio_extra»). */
  pago_concepto?: string | null;
  /**
   * B4-bis T15: por qué se cerró ese pago (pagos.cerrado_motivo). Con «envio_extra_vencido» el cargo
   * anterior del envío aparte venció y, al pedirlo otra vez, nació uno nuevo.
   */
  pago_cerrado_motivo?: string | null;
  /**
   * B4-bis T17: el supuesto de una bonificación (0048 §5.3). Lo trae el render de la 0048 §9 para el
   * recordatorio de los 7 y 21 días, que solo lleva `compensacion_id`. Opcional en los renders viejos.
   */
  bonificacion_supuesto?: string | null;
}
export interface PedidoRender {
  id: string;
  numero: string;
  estado: string;
  metodo_pago: string | null;
  paqueteria: string | null;
  guia: string | null;
  guia_existencia: string | null;
  subtotal: number;
  descuento: number;
  envio: number;
  total: number;
  saldo_aplicado: number;
  creado_en: string;
  motivo_cancelacion: string | null;
  cancelado_origen: string | null;
  punto_entrega: string | null;
  version_terminos: string | null;
  terminos_publicado_en: string | null;
  regla: "retener" | "saldo_a_favor" | null;
  pena_tope: string | null;
  legado: boolean;
  es_mixto: boolean;
  /**
   * B4-bis T15: si un pago tardío todavía reactiva el pedido (`_pedido_reactivable` de la 0048, al
   * armar el render: ya incluye el plazo y la ventana del tardío). Opcional en los renders viejos.
   */
  reactivable?: boolean;
}
/** Forma de `avisos.render` (la arma `_render_aviso` en la 0036 §F). */
export interface Render {
  v: 1;
  tipo: string;
  para: string[];
  tienda: { nombre: string; horario: string | null; whatsapp: string | null; correo: string | null };
  proveedor: Proveedor;
  datos: Record<string, unknown>;
  pedido: PedidoRender | null;
  /** 0053: el pedido es de una cuenta; los renders de antes no lo traen. */
  con_cuenta?: boolean;
  terminos_vigentes: { version: string; publicado_en: string } | null;
  renglones: Renglon[];
  pago: null | {
    concepto: string;
    tipo: string;
    monto: number;
    estado: string;
    vence_en: string | null;
    gracia_hasta: string | null;
    cerrado: boolean;
  };
  datos_bancarios: { banco: string; clabe: string; titular: string } | null;
  preventa: { adelantado: number; saldo: number; minimo: number; a_devolver: number } | null;
  compensaciones: Compensacion[];
  devolucion: null | {
    tipo: string;
    estado: string;
    avisado_en: string;
    enviar_antes_de: string | null;
    recibida_en: string | null;
    medio_regreso: string | null;
    punto_entrega: string | null;
  };
  saldo: { monto: number; expira_en: string } | null;
  tiempos_entrega: { paqueteria?: Record<string, { min: number; max: number }>; acapulco?: string } | null;
  /**
   * B3-bis T23: lo que falta del pago del aviso si un comprobante se rechazó por «monto incompleto»
   * (regla única de `src/lib/mi-pedido/reglas.ts`). No lo congela la BD: lo agrega el trabajador al
   * enviar (`src/lib/avisos/faltante.ts`), solo en los correos que piden pagar. Sin él, no falta nada.
   */
  faltante_vigente?: number;
  /**
   * B4 T13 (0048 §9, C/H9): el saldo a favor que volvió por este pedido y hasta cuándo vale (null =
   * no caduca). Solo en «Cancelaste tu compra», «Cancelamos tu pedido» y «Recibimos tu devolución».
   */
  saldos_devueltos?: SaldoDevuelto[];
  /**
   * Parte 2 (0052): los datos de entrega corregidos del aviso `envio_corregido`. No los congela la BD
   * (el render no lleva la dirección): los agrega el trabajador al enviar, desde la fila CORREGIR_ENVIO
   * de la bitácora (`src/lib/avisos/entrega-corregida.ts`). Del teléfono, solo los últimos 4 dígitos.
   */
  entrega_corregida?: EntregaCorregida;
}
export interface EntregaCorregida {
  nombre_destinatario: string;
  calle: string;
  ciudad: string;
  estado: string | null;
  cp: string;
  punto_entrega: string | null;
  /** Los últimos 4 dígitos; el teléfono completo nunca llega a la plantilla. */
  telefono_final: string | null;
}
export interface SaldoDevuelto {
  monto: number;
  expira_en: string | null;
}

export interface Contenido {
  asunto: string;
  titulo: string;
  parrafos: string[];
  filas?: [string, string][];
  /** Ruta del botón cuando no hay enlace privado (panel o cuenta). */
  ruta?: string;
  /** Texto del botón de `ruta` cuando no hay enlace privado (por omisión, «Abrir mi cuenta»). */
  boton?: string;
  /** 0053: con enlace privado, el botón dice esto y abre la conversación del pedido. */
  botonChat?: string;
  /** Líneas extra del pie (constancia de la compra). */
  pie?: string[];
}
export type Plantilla = (r: Render, sitio: string) => Contenido;
export interface Correo {
  asunto: string;
  html: string;
  texto: string;
}
export interface Contexto {
  enlace: string | null;
  sitio: string;
  paraTienda: boolean;
}

export class PlantillaIncompleta extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "PlantillaIncompleta";
  }
}

export { pesos };

export function fechaHora(iso: string): string {
  return `${formatearInstante(iso, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })} (hora del Centro)`;
}
export function fecha(iso: string): string {
  return formatearInstante(iso, { day: "numeric", month: "long", year: "numeric" });
}
// Columnas `date` (sin hora): se formatean en UTC para no recorrerlas un día (src/lib/fechas.ts).
function formatoDia(d: string, o: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat("es-MX", { ...o, timeZone: "UTC" }).format(new Date(`${d.slice(0, 10)}T00:00:00Z`));
}
export const dia = (d: string) => formatoDia(d, { day: "numeric", month: "long", year: "numeric" });
export const mesAnio = (d: string) => formatoDia(d, { month: "long", year: "numeric" });

export function sinVacios(xs: (string | null | undefined | false | 0)[]): string[] {
  return xs.filter((x): x is string => typeof x === "string" && x.length > 0);
}

export const num = (r: Render) => r.pedido?.numero ?? "";

/**
 * Una opción de compensación como renglón del correo. Vive aquí, no en dinero.ts ni en pago.ts,
 * porque index.ts reparte como plantilla todo lo que exportan esos archivos (B4 T14 la usa en
 * `cancelado_plazo`).
 */
export function opcion(o: string, c: Compensacion): string {
  switch (o) {
    case "reembolso":
      // La bonificación no es un reembolso: es un pago aparte (B4 T9).
      if (c.causa === "bonificacion") return `Transferencia de ${pesos(c.monto_de_pago)} a tu cuenta bancaria`;
      return `Reembolso por transferencia de ${pesos(c.monto_de_pago)}${c.monto_de_saldo > 0 ? ` (y ${pesos(c.monto_de_saldo)} vuelven a tu saldo a favor)` : ""}`;
    case "credito":
      return `Saldo a favor de ${pesos(c.monto_base)}${c.bono_pct ? `, más ${c.bono_pct} % extra sobre lo que pagaste por la pieza` : ""}`;
    case "esperar":
      return "Seguir esperando tu pieza";
    case "efectivo":
      // B4 T13 (C/H10; Política 6.4): contra entrega pagada en efectivo se devuelve en efectivo.
      if (c.causa === "bonificacion") return `Efectivo de ${pesos(c.monto_de_pago)}`;
      return `Reembolso en efectivo de ${pesos(c.monto_de_pago)}${c.monto_de_saldo > 0 ? ` (y ${pesos(c.monto_de_saldo)} vuelven a tu saldo a favor)` : ""}`;
    case "abonar_saldo":
      return `Abonar ${pesos(c.monto_base)} a tu saldo pendiente`;
    default:
      return o;
  }
}

/**
 * B4 T13 (C/H9; T&C 8.6 y 11.3): una línea por vigencia del saldo a favor que se le regresó
 * (`saldos_devueltos`, 0048 §9). Sin saldo devuelto, ninguna.
 */
export function lineasSaldoDevuelto(r: Render): string[] {
  const porVigencia = new Map<string | null, number>();
  for (const s of r.saldos_devueltos ?? []) {
    const monto = Number(s.monto);
    if (monto > 0) porVigencia.set(s.expira_en, (porVigencia.get(s.expira_en) ?? 0) + monto);
  }
  return [...porVigencia].map(
    ([vence, monto]) =>
      `Regresamos ${pesos(monto)} a tu saldo a favor; ${vence ? `vale hasta el ${dia(vence)}` : "no caduca"}.`,
  );
}

// De qué es cada cantidad que se devuelve (la causa de la compensación).
const DE_QUE: Record<string, string> = {
  envio_no_prestado: "del envío que ya no hace falta",
  pago_incompleto: "de lo que ya nos habías transferido de un pago que quedó incompleto",
  excedente: "de lo que pagaste de más",
};
// B4-bis T15: lo que llegó del cargo del envío aparte de un mixto, que se cerró sin cobrarse.
const ENVIO_APARTE = "de lo que ya nos habías transferido para el envío aparte de tus piezas en existencia";
const deQue = (c: Compensacion) =>
  c.causa === "pago_incompleto" && c.pago_concepto === "envio_extra"
    ? ENVIO_APARTE
    : (DE_QUE[c.causa] ?? "de lo que pagaste");
/** «a», «a y b», «a, b y c». */
const unir = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} y ${xs.at(-1)}`);
/** Plazo del reembolso (T&C 8.6), con «reembolso» entre las opciones. */
const PLAZO_REEMBOLSO = "Hacemos el reembolso a más tardar 5 días hábiles después de que confirmes tu cuenta.";

/**
 * B4 T13 (C/H10): lo que se devuelve con una cancelación o una devolución, con las opciones REALES
 * de cada compensación (también «en efectivo», Política 6.4). Lo que ya está resuelto (la tienda
 * registró lo que eligió) no vuelve a ofrecerse. Sin compensaciones, ninguna línea.
 */
export function lineasDevolucion(r: Render): string[] {
  const cs = r.compensaciones;
  const abiertas = cs.filter((c) => c.estado === "esperando_eleccion");
  const lineas: string[] = [];
  if (abiertas.length) {
    lineas.push(`Te devolvemos ${unir(abiertas.map((c) => `${pesos(c.monto_base)} ${deQue(c)}`))}.`);
    for (const c of abiertas) {
      lineas.push(
        abiertas.length > 1
          ? `Por ${pesos(c.monto_base)} ${deQue(c)}, elige en «Mi pedido»:`
          : "Elige en «Mi pedido» una de estas opciones:",
        ...c.opciones.map((o) => `• ${opcion(o, c)}`),
      );
    }
    if (abiertas.some((c) => c.opciones.includes("reembolso"))) lineas.push(PLAZO_REEMBOLSO);
  }
  for (const c of cs) {
    // B4-bis T17 (n.º 3): lo que volvió al saldo y hasta cuándo vale el saldo a favor (T&C 11.3).
    // Lo que volvió al saldo es monto_credito: _aplicar_eleccion lo llena solo si de verdad volvió
    // (con cuenta); monto_de_saldo es lo que se pagó con saldo.
    if (c.estado === "transferido") {
      const volvio = c.monto_credito ?? 0;
      const saldo = volvio > 0 ? ` (y ${pesos(volvio)} volvieron a tu saldo a favor)` : "";
      lineas.push(`Ya te devolvimos ${pesos(c.monto_transferir ?? c.monto_de_pago)} ${deQue(c)}${saldo}.`);
    } else if (c.estado === "credito_emitido") {
      const vale = c.saldo_expira_en ? `vale hasta el ${dia(c.saldo_expira_en)}` : "no caduca";
      lineas.push(`Ya te devolvimos ${pesos(c.monto_credito ?? c.monto_base)} ${deQue(c)} como saldo a favor; ${vale}.`);
    } else if (c.estado === "credito_pendiente_cuenta") {
      // B7 T3: sin cuenta no le llega otro correo (la premisa descarta su compensacion_ofrecida, 0047
      // §6): aquí mismo le decimos cómo reclamarlo. «o inicia sesión» (M10): pudo comprar sin sesión
      // aunque ya tuviera cuenta, como dice «Mi pedido» (EleccionCompensacion).
      lineas.push(
        `Te devolvemos como saldo a favor ${pesos(c.monto_credito ?? c.monto_base)} ${deQue(c)}. Para usarlo, crea una cuenta o inicia sesión con el correo de este pedido y reclámalo en «Mi pedido».`,
      );
    } else if (c.estado === "por_transferir") {
      lineas.push(`Ya registramos cómo quieres recibir ${pesos(c.monto_base)} ${deQue(c)}; te escribimos aparte con los detalles.`);
    }
  }
  return lineas;
}

/**
 * B4 T3 (C/H17, D9): si la tienda canceló por una causa suya (T&C 9.1 a y b) o
 * la paquetería perdió el paquete (7.3), el correo dice cómo pedir la
 * bonificación. Con «paquete_regreso» (7.4) la clienta eligió cancelar: no aplica.
 * B7 T3: aquí (y no en dinero.ts) porque también la usa `cancelado` (estado.ts).
 */
const CON_BONIFICACION = new Set(["danada_antes_envio", "error_inventario", "paquete_perdido"]);
/** Cuando la clienta ya eligió (no hay «opciones anteriores»): Política de devoluciones 3.3, sin parafrasear (R12). */
export const BONIFICACION_33 =
  "Además puedes pedir una bonificación de al menos el 20 % de lo que pagaste, en dinero " +
  "(artículos 92 y 92 Ter de la Ley Federal de Protección al Consumidor). " +
  "Pídela por correo o por WhatsApp: te respondemos en 3 días hábiles y la resolvemos en un máximo de 15 días.";

/**
 * ¿La compensación de esta cancelación desde el panel da derecho a la bonificación (9.4)?
 * La causa viaja en `datos.causa_cancelacion`; el recordatorio de los 7 y 21 días
 * (`programar_recordatorios`) y el aviso «cancelado» no la llevan, así que ahí sale de la
 * etiqueta fija del pedido.
 */
export function conBonificacion(r: Render, c: Compensacion): boolean {
  if (c.causa !== "cancelacion_con_pago") return false;
  let causa = r.datos?.causa_cancelacion;
  if (typeof causa !== "string" && r.pedido?.cancelado_origen === "panel") {
    causa = Object.keys(ETIQUETA_CANCELACION_PANEL).find(
      (k) => ETIQUETA_CANCELACION_PANEL[k] === r.pedido?.motivo_cancelacion,
    );
  }
  return typeof causa === "string" && CON_BONIFICACION.has(causa);
}

/** Con «reembolso» entre las opciones: el código por correo y el plazo para transferir. */
export const CODIGO_REEMBOLSO =
  "Por seguridad, para un reembolso te enviamos un código a este correo. Te lo transferimos a más tardar 5 días hábiles después de que confirmes tu cuenta.";

/** Borrador legal §4.6, «Datos». */
export function datosParaPagar(r: Render, monto = r.pago?.monto ?? 0): string | null {
  const b = r.datos_bancarios;
  return b
    ? `Paga ${pesos(monto)} a: ${b.titular} · ${b.banco} · CLABE ${b.clabe}. Paga solo a esta cuenta: nunca te pediremos que pagues a otra.`
    : null;
}

export function domicilioTexto(p: Proveedor): string | null {
  const d = p.domicilio;
  if (!d?.calle) return null;
  return sinVacios([`${d.calle} ${d.numero ?? ""}`.trim(), d.colonia, d.cp && `C.P. ${d.cp}`, d.municipio, d.estado]).join(", ");
}

/** «Quién te vende» en el pie de cada correo a la clienta (A.5, LFPC). */
function quienTeVende(p: Proveedor): string[] {
  const dom = domicilioTexto(p);
  return sinVacios([
    p.titular_o_razon_social &&
      `Te vende ${p.titular_o_razon_social}${p.nombre_comercial ? ` (${p.nombre_comercial})` : ""}${p.rfc ? `, RFC ${p.rfc}` : ""}.`,
    dom && `Domicilio: ${dom}.`,
    sinVacios([p.telefono && `Teléfono: ${p.telefono}`, p.correo && `Correo: ${p.correo}`]).join(" · "),
  ]);
}

export function componer(c: Contenido, r: Render, ctx: Contexto): Correo {
  const numero = r.pedido?.numero ?? null;
  const chat = ctx.enlace && numero
    ? r.con_cuenta
      ? `${ctx.sitio}/cuenta/mensajes?pedido=${encodeURIComponent(numero)}`
      : `${ctx.enlace}#mensajes`
    : null;
  const destino = ctx.paraTienda
    ? c.ruta ? { texto: "Abrir en el panel", href: `${ctx.sitio}${c.ruta}` } : null
    : c.botonChat && chat ? { texto: c.botonChat, href: chat }
    : ctx.enlace ? { texto: "Ver mi pedido", href: ctx.enlace }
    : c.ruta ? { texto: c.boton ?? "Abrir mi cuenta", href: `${ctx.sitio}${c.ruta}` }
    : numero ? { texto: "Recuperar mi pedido", href: `${ctx.sitio}/pedido/recuperar` }
    : null;
  const wa = enlaceWhatsApp(r.tienda.whatsapp);
  const pie = ctx.paraTienda
    ? []
    : sinVacios([
        numero && `Pedido ${numero}`,
        r.tienda.horario && `Atendemos ${r.tienda.horario}.`,
        wa && `WhatsApp: ${wa}?text=${encodeURIComponent(`Hola, te escribo por ${numero ? `mi pedido ${numero}` : "mi saldo a favor"}`)}`,
        ...quienTeVende(r.proveedor),
        ...(c.pie ?? []),
      ]);
  const filas = c.filas ?? [];
  const html = envolver(
    `<h1 style="margin:0 0 10px;font-size:22px;">${escaparHtml(c.titulo)}</h1>` +
      c.parrafos.map((p) => `<p style="font-size:15px;line-height:1.5;margin:0 0 10px;">${escaparHtml(p)}</p>`).join("") +
      (filas.length
        ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:14px;">${filas
            .map(([a, b]) => fila(escaparHtml(a), escaparHtml(b)))
            .join("")}</table>`
        : "") +
      (destino ? boton(escaparHtml(destino.texto), destino.href) : "") +
      pie.map((p) => `<p style="font-size:12px;color:#8A7E83;margin:4px 0;">${escaparHtml(p)}</p>`).join(""),
  );
  const texto = sinVacios([
    c.titulo,
    c.parrafos.join("\n\n"),
    filas.map(([a, b]) => `${a}: ${b}`).join("\n"),
    destino && `${destino.texto}: ${destino.href}`,
    pie.join("\n"),
  ]).join("\n\n");
  return { asunto: c.asunto, html, texto };
}
