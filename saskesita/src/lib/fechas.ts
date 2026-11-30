/**
 * Fechas en la HORA DE LA TIENDA.
 *
 * Saskesita opera en Acapulco (hora del Centro de México, sin horario de verano
 * desde 2022). El servidor de Vercel corre en UTC: formatear un instante sin
 * `timeZone` lo adelantaba 6 h, y un pedido de las 7 p. m. aparecía con la fecha
 * del día siguiente en el panel, en Mi cuenta, en la confirmación y en el ticket.
 *
 * OJO: esto es para INSTANTES (columnas timestamptz: `creado_en`, etc.). Una
 * fecha sin hora (`date`, p. ej. la llegada estimada de una preventa) NO debe
 * pasar por aquí: convertirla a hora de México la retrocedería un día.
 */
export const ZONA_TIENDA = "America/Mexico_City";

/** Formatea un instante ISO en la hora de la tienda, con las opciones dadas. */
export function formatearInstante(
  iso: string,
  opciones: Intl.DateTimeFormatOptions,
): string {
  return new Intl.DateTimeFormat("es-MX", {
    ...opciones,
    timeZone: ZONA_TIENDA,
  }).format(new Date(iso));
}
