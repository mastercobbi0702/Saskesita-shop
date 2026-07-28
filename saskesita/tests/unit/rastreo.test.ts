import { describe, expect, it } from "vitest";
import { RASTREADORES, rastreadorDe } from "@/lib/rastreo";
import { PAQUETERIAS } from "@/lib/envios";

/**
 * Enlaces de rastreo por paquetería.
 *
 * Lo que de verdad importa aquí es la bandera `directo`: promete que la URL
 * lleva al cliente a SU envío. Solo FedEx documenta ese enlace profundo; si
 * alguien marcara `directo: true` en otra paquetería sin verificar el
 * parámetro, el cliente aterrizaría en un buscador vacío creyendo que falló.
 */
describe("Unit · enlaces de rastreo", () => {
  it("cubre todas las paqueterías que el pedido puede usar", () => {
    for (const paqueteria of PAQUETERIAS) {
      expect(RASTREADORES[paqueteria]).toBeDefined();
      expect(RASTREADORES[paqueteria].nombre.length).toBeGreaterThan(0);
    }
  });

  it("todas las URLs son https y absolutas", () => {
    for (const paqueteria of PAQUETERIAS) {
      const url = RASTREADORES[paqueteria].url("1234567890");
      expect(url.startsWith("https://")).toBe(true);
      expect(() => new URL(url)).not.toThrow();
    }
  });

  it("FedEx es enlace directo y lleva la guía en la URL", () => {
    const fedex = RASTREADORES.fedex;
    expect(fedex.directo).toBe(true);
    expect(fedex.url("794657194123")).toContain("794657194123");
  });

  it("escapa la guía para no romper la URL con caracteres raros", () => {
    const url = RASTREADORES.fedex.url("12 34&56");
    expect(url).not.toContain(" ");
    expect(url).toContain(encodeURIComponent("12 34&56"));
  });

  it("las paqueterías sin enlace profundo NO se marcan como directas", () => {
    // Si algún día se confirma el parámetro de Estafeta o Correos, este test
    // falla a propósito: obliga a revisar la promesa de `directo`.
    for (const paqueteria of ["estafeta", "correos"] as const) {
      const r = RASTREADORES[paqueteria];
      expect(r.directo).toBe(false);
      // Y su URL NO debe fingir que lleva la guía.
      expect(r.url("1234567890")).not.toContain("1234567890");
    }
  });

  it("rastreadorDe devuelve null sin paquetería (pedido aún sin envío)", () => {
    expect(rastreadorDe(null)).toBeNull();
    expect(rastreadorDe(undefined)).toBeNull();
    expect(rastreadorDe("fedex")?.nombre).toBe("FedEx");
  });
});
