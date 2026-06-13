/**
 * Logger estructurado JSON minimalista (SRE-03).
 *
 * Emite una sola línea de JSON por evento, lo que permite que cualquier
 * agregador de logs (Vercel, Logtail, etc.) lo parsee sin esfuerzo y se pueda
 * filtrar/alertar por `evento` o `nivel`. Sin dependencias externas.
 *
 * Uso:
 *   log("error", "mp.webhook.excepcion", { error: e.message });
 *   log("info", "mp.webhook.recibido", { paymentId, tipo });
 *
 * Cada nivel usa el canal de `console` correspondiente para que la severidad se
 * refleje en la plataforma de logs:
 *   - "error" -> console.error
 *   - "warn"  -> console.warn
 *   - "info"  -> console.log
 */

export type Nivel = "info" | "warn" | "error";

export function log(
  nivel: Nivel,
  evento: string,
  datos: Record<string, unknown> = {},
): void {
  // `ts` (ISO) y `nivel`/`evento` van primero; `...datos` aporta el contexto
  // específico del evento. Una sola línea por log para facilitar el parseo.
  const linea = JSON.stringify({
    ts: new Date().toISOString(),
    nivel,
    evento,
    ...datos,
  });

  if (nivel === "error") console.error(linea);
  else if (nivel === "warn") console.warn(linea);
  // eslint-disable-next-line no-console -- canal informativo intencional del logger
  else console.log(linea);
}
