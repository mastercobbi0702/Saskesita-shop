import { fechaHoraPanel } from "@/lib/comprobantes/revision";
import { antiguedad } from "@/lib/hoy/tareas";
import { formatearInstante } from "@/lib/fechas";
import type { ConversacionPanel, FilaBandeja, FiltroBandeja } from "./tipos";

/**
 * La bandeja de /panel/mensajes (diseño 5.3; contrato 5.9, «Del panel»): lo que no es componente. Puro: lo
 * usan la página y sus pruebas.
 */

/** Como /panel/pedidos. */
export const POR_PAGINA_BANDEJA = 25;

/** Las pestañas, en el orden del diseño. «Todas» es la de por omisión. */
export const FILTROS_BANDEJA: { filtro: FiltroBandeja; etiqueta: string }[] = [
  { filtro: "sin_contestar", etiqueta: "Sin contestar" },
  { filtro: "todas", etiqueta: "Todas" },
  { filtro: "resueltas", etiqueta: "Resueltas" },
];

/** `?filtro=`: «sin_contestar» o «resueltas»; cualquier otra cosa, «todas» (como la base, 5.3). */
export function filtroDe(v: unknown): FiltroBandeja {
  return v === "sin_contestar" || v === "resueltas" ? v : "todas";
}

/** `/panel/mensajes` con `filtro` (si no es «todas») y `q` (si trae algo). */
export function hrefBandeja(filtro: FiltroBandeja, q: string | null): string {
  const qs = new URLSearchParams();
  if (filtro !== "todas") qs.set("filtro", filtro);
  if (q) qs.set("q", q);
  const s = qs.toString();
  return s ? `/panel/mensajes?${s}` : "/panel/mensajes";
}

/** «Foto» o «3 fotos». */
export function textoFotos(n: number): string {
  return n === 1 ? "Foto" : `${n} fotos`;
}

/** Con cuenta, su nombre; de invitada, «Ana · invitada» o solo «Invitada» (diseño 5.3). */
export function nombreFila(f: Pick<FilaBandeja, "nombre" | "invitada">): string {
  if (f.invitada) return f.nombre ? `${f.nombre} · invitada` : "Invitada";
  return f.nombre ?? "Clienta";
}

/** El principio del último mensaje (80 caracteres, los corta la base); si es solo de fotos, «Foto» o «N fotos». */
export function textoUltimo(f: Pick<FilaBandeja, "extracto" | "fotos">): { texto: string; soloFotos: boolean } {
  return f.extracto === "" && f.fotos > 0
    ? { texto: textoFotos(f.fotos), soloFotos: true }
    : { texto: f.extracto, soloFotos: false };
}

/** «espera hace 3 h» si está sin contestar; si no, la fecha y hora del último mensaje. */
export function cuandoFila(
  f: Pick<FilaBandeja, "esperando_desde" | "ultimo_mensaje_en">,
  ahora: number = Date.now(),
): string {
  return f.esperando_desde ? `espera ${antiguedad(f.esperando_desde, ahora)}` : fechaHoraPanel(f.ultimo_mensaje_en);
}

/** Lo que dice la bandeja vacía: los dos textos del diseño 5.3, el de «Resueltas» y el de una búsqueda. */
export function textoVacio(filtro: FiltroBandeja, q: string | null): string {
  if (q) return "Ninguna conversación coincide con tu búsqueda.";
  if (filtro === "sin_contestar") return "No hay mensajes sin contestar.";
  if (filtro === "resueltas") return "No hay conversaciones resueltas.";
  return "Todavía no hay mensajes.";
}

/** «Resuelta el 24/12 a las 10:15 por Luz», en hora del Centro (diseño 5.4). Sin nombre, sin «por …». */
export function textoResuelta(
  c: Pick<ConversacionPanel["conversacion"], "resuelta_en" | "resuelta_por_nombre">,
): string {
  if (!c.resuelta_en) return "Resuelta";
  const dia = formatearInstante(c.resuelta_en, { day: "2-digit", month: "2-digit" });
  const hora = formatearInstante(c.resuelta_en, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return `Resuelta el ${dia} a las ${hora}${c.resuelta_por_nombre ? ` por ${c.resuelta_por_nombre}` : ""}`;
}
