/**
 * Saldo a favor vigente (FX-02; Política 8.1 / T&C 11.3: «al pagar solo se usa
 * el saldo vigente»). Mismo criterio que `crear_pedido` (0046): 'disponible',
 * con monto y sin vencer. Vale hasta el final del día de `expira_en`, hora del
 * Centro (D11); `expira_en` null no caduca. `hoy` es `hoyEnTienda()`.
 */
export interface FilaSaldo {
  monto: number | string;
  estado: string;
  expira_en: string | null;
}

export function esSaldoVigente(s: FilaSaldo, hoy: string): boolean {
  return s.estado === "disponible" && Number(s.monto) > 0 && (!s.expira_en || s.expira_en >= hoy);
}

/** Suma del saldo vigente, redondeada a centavos. */
export function sumarSaldoVigente(filas: FilaSaldo[], hoy: string): number {
  const centavos = filas
    .filter((s) => esSaldoVigente(s, hoy))
    .reduce((acc, s) => acc + Math.round(Number(s.monto) * 100), 0);
  return centavos / 100;
}
