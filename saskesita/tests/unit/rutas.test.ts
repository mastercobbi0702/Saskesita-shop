import { describe, expect, it } from "vitest";
import { rutaInternaSegura } from "@/lib/auth/rutas";

/**
 * Pruebas unitarias puras de `rutaInternaSegura` (anti Open Redirect).
 *
 * Contrato real: acepta SOLO cadenas que empiezan con "/" pero no con "//" ni
 * "/\" (protocolo-relativas); cualquier otro valor cae a `porDefecto`
 * ("/cuenta" salvo que se pase otro).
 */
describe("rutaInternaSegura · rutas internas aceptadas", () => {
  it("acepta una ruta interna simple como /cuenta", () => {
    expect(rutaInternaSegura("/cuenta")).toBe("/cuenta");
  });

  it("acepta una ruta interna con querystring como /checkout?x=1", () => {
    expect(rutaInternaSegura("/checkout?x=1")).toBe("/checkout?x=1");
  });

  it("acepta rutas anidadas con fragmento", () => {
    expect(rutaInternaSegura("/cuenta/pedidos#historial")).toBe(
      "/cuenta/pedidos#historial",
    );
  });

  it("acepta la raíz /", () => {
    expect(rutaInternaSegura("/")).toBe("/");
  });
});

describe("rutaInternaSegura · valores rechazados (caen al por defecto)", () => {
  it("rechaza una URL absoluta https externa", () => {
    expect(rutaInternaSegura("https://evil.com")).toBe("/cuenta");
  });

  it("rechaza una URL absoluta http externa", () => {
    expect(rutaInternaSegura("http://evil.com/cuenta")).toBe("/cuenta");
  });

  it("rechaza una URL protocolo-relativa //evil.com", () => {
    expect(rutaInternaSegura("//evil.com")).toBe("/cuenta");
  });

  it("rechaza la variante con barra invertida /\\evil.com", () => {
    expect(rutaInternaSegura("/\\evil.com")).toBe("/cuenta");
  });

  // El navegador borra el tabulador y los saltos de línea de una URL:
  // "/\t/evil.com" termina siendo "//evil.com" (B1 T3).
  it("rechaza caracteres de control, que el navegador quitaría (/\\t/evil.com)", () => {
    expect(rutaInternaSegura("/\t/evil.com")).toBe("/cuenta");
    expect(rutaInternaSegura("/\n/evil.com")).toBe("/cuenta");
    expect(rutaInternaSegura("/\r/evil.com")).toBe("/cuenta");
    expect(rutaInternaSegura("/cuenta\u0000")).toBe("/cuenta");
  });

  it("rechaza un esquema javascript:", () => {
    expect(rutaInternaSegura("javascript:alert(1)")).toBe("/cuenta");
  });

  it("rechaza la cadena vacía", () => {
    expect(rutaInternaSegura("")).toBe("/cuenta");
  });

  it("rechaza una ruta relativa sin barra inicial", () => {
    expect(rutaInternaSegura("cuenta")).toBe("/cuenta");
  });

  it("rechaza null y undefined", () => {
    expect(rutaInternaSegura(null)).toBe("/cuenta");
    expect(rutaInternaSegura(undefined)).toBe("/cuenta");
  });
});

describe("rutaInternaSegura · destino por defecto personalizado", () => {
  it("usa el porDefecto indicado cuando el valor es inseguro", () => {
    expect(rutaInternaSegura("https://evil.com", "/panel")).toBe("/panel");
  });

  it("ignora el porDefecto cuando el valor es una ruta interna válida", () => {
    expect(rutaInternaSegura("/favoritos", "/panel")).toBe("/favoritos");
  });
});
