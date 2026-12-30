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
  notaDeMensaje,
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

import {
  BORRADORES,
  esClaveBorrador,
  hrefConBorrador,
  puedeEnviar,
  textoBorrador,
} from "@/lib/chat/reglas";

describe("reglas de la caja de la clienta (P3·T1)", () => {
  const base = { texto: "", fotosListas: 0, fotosPendientes: 0, enviando: false };

  it("puedeEnviar: con texto sí; vacío y sin fotos no", () => {
    expect(puedeEnviar({ ...base, texto: "Hola" })).toBe(true);
    expect(puedeEnviar(base)).toBe(false);
  });

  it("puedeEnviar: lo que se quita al normalizar no cuenta como texto", () => {
    expect(puedeEnviar({ ...base, texto: "  ​\n\t " })).toBe(false);
    expect(puedeEnviar({ ...base, texto: "\r\n" })).toBe(false);
  });

  it("puedeEnviar: con solo fotos listas sí", () => {
    expect(puedeEnviar({ ...base, fotosListas: 1 })).toBe(true);
    expect(puedeEnviar({ ...base, fotosListas: 3 })).toBe(true);
  });

  it("puedeEnviar: no mientras envía ni con una foto pendiente", () => {
    expect(puedeEnviar({ ...base, texto: "Hola", enviando: true })).toBe(false);
    expect(puedeEnviar({ ...base, texto: "Hola", fotosListas: 1, fotosPendientes: 1 })).toBe(false);
  });

  it("puedeEnviar: 2,000 puntos de código sí, 2,001 no; un emoji cuenta 1", () => {
    expect(puedeEnviar({ ...base, texto: "a".repeat(2000) })).toBe(true);
    expect(puedeEnviar({ ...base, texto: "a".repeat(2001) })).toBe(false);
    expect(puedeEnviar({ ...base, texto: "\u{1F600}".repeat(2000) })).toBe(true);
    expect(puedeEnviar({ ...base, texto: "\u{1F600}".repeat(2001) })).toBe(false);
  });

  it("BORRADORES: los dos textos del diseño 7.4", () => {
    expect(BORRADORES).toEqual({
      comprobante: "Ya subí mi comprobante.",
      cancelar: "Quiero cancelar mi pedido {numero}.",
    });
  });

  it("esClaveBorrador: solo las dos claves", () => {
    expect(esClaveBorrador("comprobante")).toBe(true);
    expect(esClaveBorrador("cancelar")).toBe(true);
    for (const v of ["", "Cancelar", "toString", "constructor", "__proto__", "hola", 1, null, undefined, ["cancelar"]]) {
      expect(esClaveBorrador(v)).toBe(false);
    }
  });

  it("textoBorrador: con número lo pone; sin número, la frase sin hueco", () => {
    expect(textoBorrador("cancelar", "SK-01023")).toBe("Quiero cancelar mi pedido SK-01023.");
    expect(textoBorrador("cancelar", null)).toBe("Quiero cancelar mi pedido.");
    expect(textoBorrador("comprobante", "SK-01023")).toBe("Ya subí mi comprobante.");
    expect(textoBorrador("comprobante", null)).toBe("Ya subí mi comprobante.");
  });

  it("hrefConBorrador: antes del #, con ? o con &", () => {
    expect(hrefConBorrador("/pedido/SK-01023#mensajes", "cancelar")).toBe("/pedido/SK-01023?escribir=cancelar#mensajes");
    expect(hrefConBorrador("/cuenta/mensajes?pedido=SK-01023", "cancelar")).toBe(
      "/cuenta/mensajes?pedido=SK-01023&escribir=cancelar",
    );
    expect(hrefConBorrador("/pedido/SK-01023", "comprobante")).toBe("/pedido/SK-01023?escribir=comprobante");
    expect(hrefConBorrador("/cuenta/mensajes?pedido=SK-01023#mensajes", "comprobante")).toBe(
      "/cuenta/mensajes?pedido=SK-01023&escribir=comprobante#mensajes",
    );
  });
});

describe("notaDeMensaje (P6·T6; diseño 7.4 y 17.4)", () => {
  const PREFIJO = "Mensaje en la tienda web n.º 123: «";

  it("el texto del mensaje con su número, o «(solo fotos)» si no trae texto", () => {
    expect(notaDeMensaje(123, "Quiero cancelar mi pedido")).toBe(
      "Mensaje en la tienda web n.º 123: «Quiero cancelar mi pedido»",
    );
    expect(notaDeMensaje(7, "")).toBe("Mensaje en la tienda web n.º 7 (solo fotos)");
    expect(notaDeMensaje(7, " \n ")).toBe("Mensaje en la tienda web n.º 7 (solo fotos)");
  });

  it("recorta todo, con el prefijo, a 500 puntos de código (un mensaje llega a 2,000)", () => {
    const nota = notaDeMensaje(123, "a".repeat(2000));
    expect(Array.from(nota)).toHaveLength(500);
    expect(nota.startsWith(`${PREFIJO}aaa`)).toBe(true);
    expect(notaDeMensaje(123, "corto")).toBe(`${PREFIJO}corto»`);
  });

  it("no parte un emoji en el corte (Postgres rechaza medio par suelto)", () => {
    const nota = notaDeMensaje(123, "\u{1F600}".repeat(1000));
    const puntos = Array.from(nota);
    expect(puntos).toHaveLength(500);
    expect(puntos.at(-1)).toBe("\u{1F600}");
    expect(nota.length).toBe(PREFIJO.length + (500 - Array.from(PREFIJO).length) * 2);
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(nota)).toBe(false);
  });
});
