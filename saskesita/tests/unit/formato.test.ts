import { describe, expect, it } from "vitest";
import { cerrarFrase, formatearPrecio, pesos } from "@/lib/formato";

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

// B4-bis T17 (n.º 4): un texto del panel que llega a la clienta termina en un solo signo.
describe("cerrarFrase", () => {
  it("agrega el punto a lo que no termina en signo y no duplica el que ya tiene", () => {
    expect(cerrarFrase("Rayón profundo")).toBe("Rayón profundo.");
    expect(cerrarFrase("  Rayón profundo.  ")).toBe("Rayón profundo.");
    expect(cerrarFrase("Rayón profundo..")).toBe("Rayón profundo.");
  });

  it("respeta «?», «!», «…» y «...» al final", () => {
    expect(cerrarFrase("¿Llegó así?")).toBe("¿Llegó así?");
    expect(cerrarFrase("¡Llegó rayada! ")).toBe("¡Llegó rayada!");
    expect(cerrarFrase("Así viene…")).toBe("Así viene…");
    expect(cerrarFrase("Así viene...")).toBe("Así viene...");
  });

  // B4-bis T18b (n.º 12): los puntos sueltos del final se quitan antes de mirar el signo de cierre.
  it("quita los puntos sueltos después de «?», «!» o «…»", () => {
    expect(cerrarFrase("¿Así llegó?.")).toBe("¿Así llegó?");
    expect(cerrarFrase("¡Llegó rota!. ")).toBe("¡Llegó rota!");
    expect(cerrarFrase("Así viene… .")).toBe("Así viene…");
    expect(cerrarFrase("¿Así llegó? . .")).toBe("¿Así llegó?");
  });

  it("vacío o solo espacios queda vacío", () => {
    expect(cerrarFrase("")).toBe("");
    expect(cerrarFrase("   ")).toBe("");
  });
});
