/**
 * Sección 3 §6 · la tarjeta trae fotos reales (y la segunda para el hover),
 * la fecha de la preventa y por qué no se puede comprar. Ya no trae emoji.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));

import { aTarjeta } from "@/lib/datos/catalogo";

type Fila = Parameters<typeof aTarjeta>[0];
const fila = (cambios: Partial<Fila> = {}): Fila => ({
  id: "p1",
  nombre: "Figura Rosa",
  slug: "figura-rosa",
  marca: null,
  precio_base: 500,
  es_preventa: false,
  anticipo_pct: null,
  fecha_estimada_llegada: null,
  imagenes: ["https://x.test/a.webp", "https://x.test/b.webp"],
  categorias: { nombre: "Figuras", slug: "figuras", icono: "x" },
  variantes: [{ precio_override: null, activo: true, inventario: { stock_actual: 3, stock_reservado: 1 } }],
  ...cambios,
});

describe("aTarjeta (Sección 3 §6)", () => {
  it("trae las dos primeras fotos y ya no trae emoji", () => {
    const t = aTarjeta(fila());
    expect(t.imagen).toBe("https://x.test/a.webp");
    expect(t.imagen2).toBe("https://x.test/b.webp");
    expect("emoji" in t).toBe(false);
    expect(t.motivoNoComprable).toBeNull();
    expect(t.stockTotal).toBe(2);
  });

  it("contado sin disponible: agotado y con motivo", () => {
    const t = aTarjeta(
      fila({ variantes: [{ precio_override: null, activo: true, inventario: { stock_actual: 1, stock_reservado: 1 } }] }),
    );
    expect(t.agotado).toBe(true);
    expect(t.motivoNoComprable).toBe("agotado");
  });

  it("preventa: lleva su fecha estimada y no cuenta como agotada", () => {
    const t = aTarjeta(fila({ es_preventa: true, fecha_estimada_llegada: "2027-03-15", variantes: [] }));
    expect(t.fechaEstimada).toBe("2027-03-15");
    expect(t.motivoNoComprable).toBeNull();
  });

  it("sin fotos: imagen e imagen2 en null", () => {
    const t = aTarjeta(fila({ imagenes: [] }));
    expect(t.imagen).toBeNull();
    expect(t.imagen2).toBeNull();
  });
});
