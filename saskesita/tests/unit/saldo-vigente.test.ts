/**
 * B2 T4 · FX-02 (Política 8.1 / T&C 11.3: «al pagar solo se usa el saldo
 * vigente»). `sumarSaldoVigente` es la suma que ven el checkout y «Mis
 * preventas y saldo»: la misma que aplicaría `crear_pedido`
 * (0046: `estado = 'disponible' and (expira_en is null or expira_en >= hoy)`).
 * El saldo vale hasta el final del día de `expira_en`, hora del Centro (D11).
 */
import { describe, expect, it } from "vitest";
import { esSaldoVigente, sumarSaldoVigente } from "@/lib/checkout/saldo";

const HOY = "2026-12-16";

describe("sumarSaldoVigente", () => {
  it("suma solo el disponible, con monto y sin vencer", () => {
    expect(
      sumarSaldoVigente(
        [
          { monto: 50, estado: "disponible", expira_en: "2027-01-01" },
          { monto: 100, estado: "disponible", expira_en: "2026-12-15" }, // venció ayer
          { monto: 30, estado: "usado", expira_en: null },
          { monto: 20, estado: "expirado", expira_en: "2026-12-01" },
          { monto: 0, estado: "disponible", expira_en: null },
          { monto: -5, estado: "disponible", expira_en: null },
        ],
        HOY,
      ),
    ).toBe(50);
  });

  it("incluye el que vence hoy (D11) y el que no caduca", () => {
    expect(
      sumarSaldoVigente(
        [
          { monto: 40, estado: "disponible", expira_en: HOY },
          { monto: 60, estado: "disponible", expira_en: null },
        ],
        HOY,
      ),
    ).toBe(100);
  });

  it("redondea a centavos y acepta el numeric como texto", () => {
    expect(
      sumarSaldoVigente(
        [
          { monto: 0.1, estado: "disponible", expira_en: null },
          { monto: 0.2, estado: "disponible", expira_en: null },
          { monto: "10.15", estado: "disponible", expira_en: null },
        ],
        HOY,
      ),
    ).toBe(10.45);
  });

  it("sin filas es 0", () => {
    expect(sumarSaldoVigente([], HOY)).toBe(0);
  });
});

describe("esSaldoVigente", () => {
  it("es el mismo criterio que la suma", () => {
    expect(esSaldoVigente({ monto: 1, estado: "disponible", expira_en: HOY }, HOY)).toBe(true);
    expect(esSaldoVigente({ monto: 1, estado: "disponible", expira_en: "2026-12-15" }, HOY)).toBe(false);
    expect(esSaldoVigente({ monto: 1, estado: "usado", expira_en: null }, HOY)).toBe(false);
    expect(esSaldoVigente({ monto: 0, estado: "disponible", expira_en: null }, HOY)).toBe(false);
  });
});
