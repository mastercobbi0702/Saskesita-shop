/**
 * Parte 1 (0051) · src/lib/panel/busqueda.ts: lo que decide la página /panel/buscar antes y después de
 * llamar a la base (las mismas reglas que buscar_pedidos_panel: el número de pedido como
 * _pedido_por_numero, «2 letras o números» como mínimo).
 */
import { describe, expect, it } from "vitest";
import {
  caracteresUtiles,
  comoSeRegistro,
  digitosDeNumero,
  esNumeroDePedido,
  limpiarBusqueda,
  pedidoDestino,
  TOPE_BUSQUEDA,
} from "@/lib/panel/busqueda";

describe("búsqueda del panel · módulo puro", () => {
  it("limpiarBusqueda: el primer valor, a lo más 200 caracteres y sin espacios en las orillas", () => {
    expect(limpiarBusqueda(undefined)).toBe("");
    expect(limpiarBusqueda("  sk42 ")).toBe("sk42");
    expect(limpiarBusqueda(["ana", "otra"])).toBe("ana");
    expect(limpiarBusqueda([])).toBe("");
    expect(limpiarBusqueda("x".repeat(250))).toHaveLength(200);
  });

  it("caracteresUtiles: solo letras y números, sin acentos", () => {
    expect(caracteresUtiles("")).toBe(0);
    expect(caracteresUtiles("¿?")).toBe(0);
    expect(caracteresUtiles("é")).toBe(1);
    expect(caracteresUtiles("#4")).toBe(1);
    expect(caracteresUtiles("ana")).toBe(3);
    expect(caracteresUtiles("Núñez")).toBe(5);
  });

  it("esNumeroDePedido: las formas de _pedido_por_numero, sin importar mayúsculas", () => {
    for (const q of ["SK-00042", "sk42", "Sk-42", "#42", "42", " sk-0042 "]) expect(esNumeroDePedido(q), q).toBe(true);
    for (const q of ["SK 42", "S42", "ana", "42a", "##42", "SK--42", ""]) expect(esNumeroDePedido(q), q).toBe(false);
  });

  it("digitosDeNumero: los dígitos sin ceros a la izquierda", () => {
    expect(digitosDeNumero("SK-00042")).toBe("42");
    expect(digitosDeNumero("#1001")).toBe("1001");
    expect(digitosDeNumero("SK-0000")).toBeNull();
  });

  it("pedidoDestino: el exacto gana; si no, uno solo con esos dígitos; si no, ninguno", () => {
    const a = { id: "a", numero: "SK-00042" };
    const b = { id: "b", numero: "#42" };
    const c = { id: "c", numero: "SK-00043" };
    expect(pedidoDestino("sk-00042", [a, b])).toBe("a");
    expect(pedidoDestino("#42", [a, b])).toBe("b");
    expect(pedidoDestino("42", [a, b])).toBeNull();
    expect(pedidoDestino("42", [a, c])).toBe("a");
    expect(pedidoDestino("sk42", [a])).toBe("a");
    expect(pedidoDestino("ana", [a])).toBeNull();
    expect(pedidoDestino("42", [])).toBeNull();
    expect(pedidoDestino("SK-0000", [a])).toBeNull();
  });

  it("comoSeRegistro y el tope de 30", () => {
    expect(comoSeRegistro("email")).toBe("Correo y contraseña");
    expect(comoSeRegistro("google")).toBe("Google");
    expect(comoSeRegistro(null)).toBe("—");
    expect(comoSeRegistro("")).toBe("—");
    expect(comoSeRegistro("facebook")).toBe("Facebook");
    expect(TOPE_BUSQUEDA).toBe(30);
  });
});
