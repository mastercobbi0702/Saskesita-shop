/**
 * 3h · Copia legal «versión fase 3» (borrador de docs/legal, sin revisar por
 * el abogado; solo se ve con pedido_confiable.activo). Vigila que ninguna
 * combinación de variantes deje corchetes, marcas para el abogado ni palabras
 * que la dueña decidió no usar.
 */
import { describe, expect, it } from "vitest";
import {
  avisoMixto,
  casillaPena,
  importantePreventa,
  listaTarifas,
  politicaFase3,
  preguntasAyuda,
  type DatosLegales,
  type PenaTope,
  type ReglaNoLiquidada,
} from "@/lib/legales/textos-fase3";
import { domicilioEnUnaLinea } from "@/lib/legales/datos-legales";

const D: DatosLegales = {
  correo: "hola@saskesitashop.com.mx",
  telefono: "744 000 0000",
  domicilio: "Av. Costera 1, Centro, C.P. 39300, Acapulco de Juárez, Guerrero",
  fechaPublicacion: "1 de diciembre de 2026",
  horario: "lunes a viernes de 11:00 a 17:00 (hora del Centro)",
  regla: "retener",
  penaTope: "todo_lo_adelantado",
  legado: "saldo_a_favor",
  tarifas13: "Estafeta $200.00, FedEx $250.00 y Correos de México $100.00",
  tarifas4: "Estafeta $260.00, FedEx $320.00 y Correos de México $150.00",
  recuperacion: "saskesitashop.com.mx/pedido/recuperar",
  liquidarDias: 7,
  graciaDias: 3,
};

const COMBINACIONES: [ReglaNoLiquidada, PenaTope, ReglaNoLiquidada][] = [
  ["retener", "todo_lo_adelantado", "saldo_a_favor"],
  ["retener", "todo_lo_adelantado", "retener"],
  ["retener", "anticipo_minimo", "saldo_a_favor"],
  ["saldo_a_favor", "todo_lo_adelantado", "saldo_a_favor"],
];

function todo(d: DatosLegales): string {
  return [
    politicaFase3(d),
    ...preguntasAyuda(d).flatMap((q) => [q.pregunta, q.respuesta]),
    casillaPena({ regla: d.regla, penaTope: d.penaTope, anticipo: 300, saldo: 700, minimo: 300, liquidarDias: 7, graciaDias: 3 }),
    importantePreventa({ regla: d.regla, penaTope: d.penaTope, minimo: 300 }),
    avisoMixto("marzo de 2027"),
  ].join("\n");
}

describe("3h · textos fase 3", () => {
  it.each(COMBINACIONES)("regla %s, tope %s, legado %s: sin corchetes ni marcas", (regla, penaTope, legado) => {
    const t = todo({ ...D, regla, penaTope, legado });
    expect(t).not.toMatch(/[[\]]/);
    expect(t).not.toMatch(/VALIDAR|NOTA PARA|VARIANTE/);
  });

  it.each(COMBINACIONES)("regla %s, tope %s, legado %s: sin palabras prohibidas", (regla, penaTope, legado) => {
    const t = todo({ ...D, regla, penaTope, legado });
    expect(t).not.toMatch(/garant[ií]a|dep[oó]sito|\bapp\b|cr[eé]dito/i);
    // «Factura» solo en la frase de la dueña y en el título de la pregunta 14 de Ayuda (docs/legal §5).
    expect(t.replace(/no emite factura \(CFDI\)|¿Emiten factura\?/g, "")).not.toMatch(/factura/i);
  });

  it("inserta los datos de la dueña", () => {
    const p = politicaFase3(D);
    for (const dato of [D.correo, D.telefono, D.domicilio, D.fechaPublicacion, D.horario]) expect(p).toContain(dato);
    const ayuda = preguntasAyuda(D).map((q) => q.respuesta).join("\n");
    for (const dato of [D.tarifas13, D.tarifas4, D.recuperacion, D.fechaPublicacion]) expect(ayuda).toContain(dato);
  });

  it("retener con todo lo adelantado: pena por todo, el envío no", () => {
    expect(politicaFase3(D)).toContain("todo lo que pagaste por ella; el envío no forma parte de la pena");
    expect(casillaPena({ regla: "retener", penaTope: "todo_lo_adelantado", anticipo: 300, saldo: 700, minimo: 300, liquidarDias: 7, graciaDias: 3 }))
      .toBe("Acepto las condiciones de mi preventa: hoy pago $300.00; cuando llegue tendré 7 días desde el aviso, más 3 de gracia, para pagar el saldo de $700.00 o cancelar y recuperar lo que pagué. Si no pago ni cancelo en ese plazo, la preventa se cancela y pierdo, como pena, todo lo que haya pagado por ella; el envío no forma parte de la pena (cláusula 6.9).");
  });

  it("anticipo mínimo: la pena es solo el mínimo", () => {
    expect(casillaPena({ regla: "retener", penaTope: "anticipo_minimo", anticipo: 450, saldo: 550, minimo: 300, liquidarDias: 7, graciaDias: 3 }))
      .toContain("pierdo, como pena, el anticipo mínimo de $300.00; lo demás que haya pagado me lo devuelven");
    expect(importantePreventa({ regla: "retener", penaTope: "anticipo_minimo", minimo: 300 })).toContain("pierdes el anticipo mínimo de $300.00");
  });

  it("saldo a favor: nunca habla de pena", () => {
    const d = { ...D, regla: "saldo_a_favor" as const };
    expect(politicaFase3(d)).not.toMatch(/pena convencional|pierdes/);
    expect(politicaFase3(d)).toContain("queda como saldo a favor, que no caduca");
    expect(casillaPena({ regla: "saldo_a_favor", penaTope: "todo_lo_adelantado", anticipo: 300, saldo: 700, minimo: 300, liquidarDias: 7, graciaDias: 3 }))
      .toContain("lo que pagué queda como saldo a favor, que no caduca (cláusula 6.9).");
  });

  it("legado: la frase sigue a preventa_no_liquidada_legado", () => {
    expect(politicaFase3({ ...D, legado: "retener" })).toContain("También aplica a las preventas compradas antes de estos términos");
    expect(politicaFase3({ ...D, legado: "saldo_a_favor" })).toContain("Tampoco aplicamos la pena a las preventas compradas antes de estos términos");
  });

  it("listaTarifas y domicilio en una línea", () => {
    expect(listaTarifas({ estafeta: 200, fedex: 250, correos: 100 })).toBe("Estafeta $200.00, FedEx $250.00 y Correos de México $100.00");
    expect(listaTarifas({ fedex: 320 })).toBe("FedEx $320.00");
    expect(listaTarifas({})).toBe("");
    expect(domicilioEnUnaLinea({ calle: "Av. Costera", numero: "1", colonia: "Centro", cp: "39300", municipio: "Acapulco de Juárez", estado: "Guerrero" }))
      .toBe("Av. Costera 1, Centro, C.P. 39300, Acapulco de Juárez, Guerrero");
  });

  it("aviso de carrito mixto con el mes de la preventa", () => {
    expect(avisoMixto("marzo de 2027")).toMatch(/^Tu pedido trae piezas en existencia y en preventa\. Te lo enviamos completo cuando llegue la preventa \(aprox\. marzo de 2027\)/);
  });
});
