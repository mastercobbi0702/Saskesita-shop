/**
 * Fase 5 · funciones puras de las preventas (spec preventas §1, §2, §6, §7;
 * docs/legal §3.1). Horas en el Centro (UTC−6, sin horario de verano).
 */
import { describe, expect, it } from "vitest";
import {
  ajustarCarrito,
  avisoCierreTardio,
  cierreACampo,
  cierreDesdeCampo,
  errorDePreventa,
  estadoPreventa,
  faltaPara,
  pasoEnFila,
  puedeCerrarAhora,
  textoCierre,
  textoCupo,
  textoLimite,
  validarCamposPreventa,
} from "@/lib/preventas/estado";

const AHORA = new Date("2026-12-10T18:00:00Z"); // 12:00 en el Centro

describe("estado de la ficha", () => {
  it("cerrada desde el instante exacto del cierre y gana a cupo lleno", () => {
    expect(estadoPreventa({ cierreEn: "2026-12-10T18:00:00Z", lugaresRestantes: 0 }, AHORA)).toBe("cerrada");
    expect(estadoPreventa({ cierreEn: "2026-12-10T18:00:01Z", lugaresRestantes: 0 }, AHORA)).toBe("cupo_lleno");
    expect(estadoPreventa({ cierreEn: null, lugaresRestantes: 3 }, AHORA)).toBe("abierta");
    expect(estadoPreventa({ cierreEn: null, lugaresRestantes: null }, AHORA)).toBe("abierta");
  });

  it("textos de cierre, cupo y límite (docs/legal §3.1)", () => {
    expect(textoCierre("2026-12-15T23:30:00Z")).toMatch(/^Cierra el 15 de diciembre a las 5:30\s?p\.\s?m\. \(hora del Centro\)$/u);
    expect(textoCupo(1)).toBe("Queda 1 lugar");
    expect(textoCupo(10)).toBe("Quedan 10 lugares");
    expect(textoCupo(11)).toBe("Cupo limitado");
    expect(textoCupo(0)).toBeNull();
    expect(textoCupo(null)).toBeNull();
    expect(textoLimite(2)).toBe("Hasta 2 por persona");
    expect(textoLimite(null)).toBeNull();
  });

  it("faltaPara: por minuto, sin segundos; null si ya pasó", () => {
    expect(faltaPara("2026-12-12T21:30:00Z", AHORA)).toBe("2 d 3 h");
    expect(faltaPara("2026-12-10T19:30:59Z", AHORA)).toBe("1 h 30 min");
    expect(faltaPara("2026-12-10T18:05:00Z", AHORA)).toBe("5 min");
    expect(faltaPara("2026-12-10T17:59:00Z", AHORA)).toBeNull();
  });
});

describe("editor", () => {
  it("aviso si el cierre queda después de la fecha estimada (día del Centro)", () => {
    expect(avisoCierreTardio("2027-03-01T05:00:00Z", "2027-02-28")).toBeNull(); // 23:00 del 28 en el Centro
    expect(avisoCierreTardio("2027-03-02T18:00:00Z", "2027-02-28")).toMatch(/después de la fecha estimada/);
    expect(avisoCierreTardio(null, "2027-02-28")).toBeNull();
  });

  it("el campo datetime-local se lee y se escribe en hora del Centro", () => {
    expect(cierreDesdeCampo("2026-12-15T17:30")).toBe("2026-12-15T23:30:00.000Z");
    expect(cierreDesdeCampo("")).toBeNull();
    expect(cierreACampo("2026-12-15T23:30:00Z")).toBe("2026-12-15T17:30");
  });

  it("un campo con texto que no es fecha y hora da null (no lanza ni inventa un instante)", () => {
    // año de 5 dígitos (el datetime-local lo admite al teclear), con segundos, mes u hora fuera de rango, texto libre
    for (const malo of ["20261-12-15T17:30", "2026-12-15T17:30:15", "2026-13-01T10:00", "2026-12-15T25:00", "mañana"]) {
      expect(() => cierreDesdeCampo(malo), malo).not.toThrow();
      expect(cierreDesdeCampo(malo), malo).toBeNull();
    }
  });
});

describe("checkout", () => {
  const det = (o: object) => JSON.stringify({ producto: "Figura Kuromi", variantes: ["v1", "v2"], ...o });

  it("mensajes con números y el ajuste del carrito", () => {
    expect(errorDePreventa("PREVENTA_SIN_CUPO", det({ lugares: 2 }))).toEqual({
      mensaje: "Solo quedan 2 lugares en esta preventa (Figura Kuromi).",
      ajuste: { varianteIds: ["v1", "v2"], maximo: 2 },
    });
    expect(errorDePreventa("PREVENTA_SIN_CUPO", det({ lugares: 1 }))?.mensaje).toBe(
      "Solo queda 1 lugar en esta preventa (Figura Kuromi).",
    );
    expect(errorDePreventa("PREVENTA_SIN_CUPO", det({ lugares: 0 }))?.mensaje).toBe(
      "Ya no quedan lugares en esta preventa (Figura Kuromi).",
    );
    expect(errorDePreventa("PREVENTA_LIMITE_PERSONA", det({ limite: 3, ya: 1 }))).toEqual({
      mensaje: "Puedes apartar hasta 3 piezas de este producto (Figura Kuromi); ya tienes 1.",
      ajuste: { varianteIds: ["v1", "v2"], maximo: 2 },
    });
    expect(errorDePreventa("PREVENTA_CERRADA", det({}))).toEqual({
      mensaje: "Esta preventa ya cerró (Figura Kuromi).",
      ajuste: { varianteIds: ["v1", "v2"], maximo: 0 },
    });
    expect(errorDePreventa("SIN_STOCK", det({}))).toBeNull();
    expect(errorDePreventa("PREVENTA_CERRADA", "no es json")).toEqual({
      mensaje: "Esta preventa ya cerró.",
      ajuste: { varianteIds: [], maximo: 0 },
    });
  });

  it("ajustarCarrito reparte el máximo en el orden del carrito; 0 = quitar", () => {
    const arts = [
      { varianteId: "v1", cantidad: 2 },
      { varianteId: "otra", cantidad: 5 },
      { varianteId: "v2", cantidad: 3 },
    ];
    expect(ajustarCarrito(arts, { varianteIds: ["v1", "v2"], maximo: 3 })).toEqual([
      { varianteId: "v1", cantidad: 2 },
      { varianteId: "v2", cantidad: 1 },
    ]);
    expect(ajustarCarrito(arts, { varianteIds: ["v1", "v2"], maximo: 0 })).toEqual([
      { varianteId: "v1", cantidad: 0 },
      { varianteId: "v2", cantidad: 0 },
    ]);
  });
});

describe("panel: paso de cada pedido en la fila", () => {
  const base = {
    verificado: true,
    en_revision: false,
    saltado_en: null,
    llegada_registrada_en: null,
    piezas_apartadas: 0,
    cantidad: 2,
    saldo: 500,
    saldo_vence: null,
  };
  it("de «Revísalo primero» a «Pagada»", () => {
    expect(pasoEnFila({ ...base, verificado: false, en_revision: true }, AHORA)).toBe("Revísalo primero");
    expect(pasoEnFila({ ...base, verificado: false }, AHORA)).toBe("Esperando anticipo");
    expect(pasoEnFila({ ...base, saltado_en: "2026-12-01T00:00:00Z" }, AHORA)).toMatch(/^Saltada/);
    expect(pasoEnFila({ ...base, piezas_apartadas: 1 }, AHORA)).toBe("Guardadas 1 de 2");
    expect(pasoEnFila(base, AHORA)).toBe("En fila");
    const llego = { ...base, llegada_registrada_en: "2026-12-09T00:00:00Z" };
    expect(pasoEnFila(llego, AHORA)).toBe("Llegó · esperando el aviso");
    expect(pasoEnFila({ ...llego, saldo_vence: "2026-12-11T05:59:59Z" }, AHORA)).toBe("Por liquidar");
    expect(pasoEnFila({ ...llego, saldo_vence: "2026-12-09T05:59:59Z" }, AHORA)).toBe("En gracia");
    expect(pasoEnFila({ ...llego, saldo: 0 }, AHORA)).toBe("Pagada");
  });
});

// Variante de la base de la Tarea 10 (para el rebase: en 3j estas reglas viven en
// `validarProducto` de src/lib/productos/validar.ts y esta función se retira).
describe("fase 5 · fecha, cierre, cupo y límite por persona (spec preventas §1 y §6)", () => {
  const PREVENTA = {
    esPreventa: true,
    fechaEstimadaLlegada: "2026-01-10",
    preventaCierreEn: null,
    preventaCupo: null,
    preventaLimitePorPersona: null,
  };

  it("toda preventa lleva fecha, también en borrador (chk_productos_preventa_fecha)", () => {
    expect(validarCamposPreventa({ ...PREVENTA, fechaEstimadaLlegada: null })).toMatch(/aunque esté en borrador/);
    expect(validarCamposPreventa(PREVENTA)).toBeNull();
  });

  it("cierre, cupo y límite son opcionales; si vienen, cupo y límite son enteros mayores que 0", () => {
    expect(validarCamposPreventa({ ...PREVENTA, preventaCupo: 20, preventaLimitePorPersona: 2 })).toBeNull();
    expect(validarCamposPreventa({ ...PREVENTA, preventaCupo: 0 })).toMatch(/cupo/);
    expect(validarCamposPreventa({ ...PREVENTA, preventaCupo: 2.5 })).toMatch(/cupo/);
    expect(validarCamposPreventa({ ...PREVENTA, preventaLimitePorPersona: 0 })).toMatch(/límite por persona/);
  });

  it("el cierre es un instante válido", () => {
    expect(validarCamposPreventa({ ...PREVENTA, preventaCierreEn: "2026-12-15T23:30:00.000Z" })).toBeNull();
    expect(validarCamposPreventa({ ...PREVENTA, preventaCierreEn: "mañana" })).toMatch(/cierre/);
  });

  it("en un producto de contado no se revisan", () => {
    expect(
      validarCamposPreventa({
        esPreventa: false,
        fechaEstimadaLlegada: null,
        preventaCupo: 0,
        preventaCierreEn: "x",
      }),
    ).toBeNull();
  });
});

describe("panel: «Cerrar ahora» (spec preventas §5 y §6)", () => {
  const FUTURO = "2026-12-20T18:00:00Z";
  it("sigue disponible con llegadas repartidas (estado «llegando») mientras la tienda sigue apartando", () => {
    expect(puedeCerrarAhora({ estado: "llegando", cierre_en: null }, AHORA)).toBe(true);
    expect(puedeCerrarAhora({ estado: "llegando", cierre_en: FUTURO }, AHORA)).toBe(true);
    expect(puedeCerrarAhora({ estado: "abierta", cierre_en: null }, AHORA)).toBe(true);
    expect(puedeCerrarAhora({ estado: "cupo_lleno", cierre_en: FUTURO }, AHORA)).toBe(true);
  });
  it("no con la preventa cancelada ni con el cierre ya pasado", () => {
    expect(puedeCerrarAhora({ estado: "cancelada", cierre_en: null }, AHORA)).toBe(false);
    expect(puedeCerrarAhora({ estado: "llegando", cierre_en: "2026-12-01T18:00:00Z" }, AHORA)).toBe(false);
    expect(puedeCerrarAhora({ estado: "cerrada", cierre_en: AHORA.toISOString() }, AHORA)).toBe(false);
    expect(puedeCerrarAhora({ estado: "terminada", cierre_en: "2026-12-01T18:00:00Z" }, AHORA)).toBe(false);
  });
});
