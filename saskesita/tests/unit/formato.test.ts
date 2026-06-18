import { describe, expect, it } from "vitest";
import { formatearPrecio, pesos } from "@/lib/formato";

/**
 * Pruebas unitarias puras de `@/lib/formato` (CQ-02). El formateo usa
 * `Intl.NumberFormat("es-MX")`, disponible en el runtime de Node de Vitest.
 */
describe("formatearPrecio", () => {
  it("formatea enteros con dos decimales", () => {
    expect(formatearPrecio(1234)).toBe("1,234.00");
  });

  it("conserva los dos decimales de un valor con centavos", () => {
    expect(formatearPrecio(1234.5)).toBe("1,234.50");
  });

  it("redondea a dos decimales", () => {
    expect(formatearPrecio(0.005)).toBe("0.01");
  });

  it("formatea el cero", () => {
    expect(formatearPrecio(0)).toBe("0.00");
  });

  it("agrupa los miles con coma", () => {
    expect(formatearPrecio(1000000)).toBe("1,000,000.00");
  });
});

describe("pesos", () => {
  it("antepone el símbolo $ al precio formateado", () => {
    expect(pesos(1234)).toBe("$1,234.00");
  });

  it("funciona con valores con centavos", () => {
    expect(pesos(99.9)).toBe("$99.90");
  });
});
