/**
 * Reglas puras del chat (diseño 7.4 y 15.1; contrato 5.8). P1·T2 crea este archivo con la
 * normalización, `largoChat` y `revisarMensaje`; P3·T1 y P6·T6 agregan su `describe` al final.
 */
import { describe, expect, it } from "vitest";
import {
  INTERVALO_MS,
  largoChat,
  MAX_FOTOS_CONVERSACION,
  MAX_FOTOS_MENSAJE,
  MAX_TEXTO,
  normalizarTextoChat,
  revisarMensaje,
  RUTA_FOTO,
  UUID,
} from "@/lib/chat/reglas";

describe("reglas del chat: texto, largo y revisión (P1·T2)", () => {
  it("las constantes del diseño", () => {
    expect([MAX_TEXTO, MAX_FOTOS_MENSAJE, MAX_FOTOS_CONVERSACION, INTERVALO_MS]).toEqual([2000, 3, 50, 10_000]);
  });

  it("CRLF pasa a LF y el \\r suelto se quita", () => {
    expect(normalizarTextoChat("a\r\nb")).toBe("a\nb");
    expect(normalizarTextoChat("a\rb")).toBe("ab");
    expect(normalizarTextoChat("línea 1\r\n\r\nlínea 2")).toBe("línea 1\n\nlínea 2");
  });

  it("quita los controles C0 y C1, también \\u0000, y deja \\t y \\n", () => {
    expect(normalizarTextoChat("a\u0000b\u0007c\u001fd\u007fe\u0085f\u009fg")).toBe("abcdefg");
    expect(normalizarTextoChat("a\tb\nc")).toBe("a\tb\nc");
  });

  it("recorta las orillas: espacios, saltos, NBSP, U+3000, ZWSP, BOM y los separadores de línea", () => {
    expect(normalizarTextoChat("\u00A0\u3000\u200B\uFEFF hola \n\t\u2028\u2029\u202F\u205F")).toBe("hola");
    expect(normalizarTextoChat("\u2000\u2001\u200Ahola")).toBe("hola");
    expect(normalizarTextoChat(" \r\n a \r\n ")).toBe("a");
    expect(normalizarTextoChat("  \n\u00A0 ")).toBe("");
    // Por dentro no se toca nada.
    expect(normalizarTextoChat("hola\u00A0\u3000mundo")).toBe("hola\u00A0\u3000mundo");
  });

  it("la ZWJ (U+200D) se queda: arma las familias de emoji", () => {
    expect(normalizarTextoChat("👩‍👩‍👧")).toBe("👩‍👩‍👧");
    expect(normalizarTextoChat("‍hola")).toBe("‍hola");
  });

  it("es idempotente", () => {
    for (const t of [" \r\nhola\r\n ", "a\u0085\u00A0", "\uFEFF\u200B x \u3000", "😀 ", "\t\n"]) {
      expect(normalizarTextoChat(normalizarTextoChat(t))).toBe(normalizarTextoChat(t));
    }
  });

  it("largoChat cuenta puntos de código, como char_length", () => {
    expect("\u{1F600}".length).toBe(2);
    expect(largoChat("\u{1F600}")).toBe(1);
    expect(largoChat("😀".repeat(2000))).toBe(2000);
    expect(largoChat("👩‍👩‍👧")).toBe(5);
    expect(largoChat("")).toBe(0);
  });

  it("revisarMensaje sigue el orden de la base: largo, fotos y vacío", () => {
    expect(revisarMensaje("x".repeat(2001), 4)).toBe("CHAT_TEXTO_LARGO");
    expect(revisarMensaje("", 4)).toBe("CHAT_FOTOS_MAXIMO");
    expect(revisarMensaje("  \n\u00A0 ", 0)).toBe("CHAT_MENSAJE_VACIO");
    expect(revisarMensaje("", 0)).toBe("CHAT_MENSAJE_VACIO");
    expect(revisarMensaje("", 1)).toBeNull();
    expect(revisarMensaje("😀".repeat(2000), 3)).toBeNull();
    // Se mide después de normalizar: las orillas no cuentan.
    expect(revisarMensaje(` ${"x".repeat(2000)} `, 0)).toBeNull();
  });

  it("RUTA_FOTO es la forma del CHECK de mensajes_fotos.ruta; UUID, la de un id", () => {
    const u = "0f8fad5b-d9cb-469f-a165-70867728950e";
    expect(RUTA_FOTO.test(`${u}/${u}.jpg`)).toBe(true);
    expect(RUTA_FOTO.test(`${u}/${u}.webp`)).toBe(true);
    expect(RUTA_FOTO.test(`${u}/${u}.gif`)).toBe(false);
    expect(RUTA_FOTO.test(`../${u}.jpg`)).toBe(false);
    expect(RUTA_FOTO.test(`pedidos/${u}/${u}.jpg`)).toBe(false);
    expect(UUID.test(u)).toBe(true);
    expect(UUID.test(u.toUpperCase())).toBe(true);
    expect(UUID.test("no-es-un-uuid")).toBe(false);
  });
});
