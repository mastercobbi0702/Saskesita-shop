/**
 * Lo que falta para el cierre de una preventa (Sección 3 §3, pieza 7):
 * «2 d 05 h 12 min 09 s»; sin segundos con «reducir movimiento» (cambia por
 * minuto). null si ya cerró o la fecha no es válida.
 */
export function restante(cierreEn: string, ahora: number, conSegundos: boolean): string | null {
  const ms = Date.parse(cierreEn) - ahora;
  if (!(ms > 0)) return null;
  const s = Math.floor(ms / 1000);
  const dos = (n: number) => String(n).padStart(2, "0");
  const dias = Math.floor(s / 86_400);
  return [
    dias > 0 ? `${dias} d` : null,
    `${dos(Math.floor((s % 86_400) / 3600))} h`,
    `${dos(Math.floor((s % 3600) / 60))} min`,
    conSegundos ? `${dos(s % 60)} s` : null,
  ]
    .filter(Boolean)
    .join(" ");
}
