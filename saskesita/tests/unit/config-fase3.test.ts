/**
 * 3j · Validación de Configuración de la fase 3 (spec §8.7; mapa §3.4; A.3, A.5).
 */
import { describe, expect, it } from "vitest";
import {
  compuertasMercadoPago,
  faltantesProveedor,
  faltantesTiempos,
  incluyeMercadoPago,
  leerProveedor,
  leerTiempos,
  normalizarCorreosTienda,
  normalizarProveedor,
  pendientesDelBorrador,
  siguienteVersion,
  CLAVES_FASE3,
  leerTopeDescuento,
  validarClaveFase3,
} from "@/lib/config/fase3";

const PROVEEDOR = {
  nombre_comercial: "Saskesita",
  tipo_persona: "fisica",
  titular_o_razon_social: "Ana María Pérez López",
  rfc: " pela800101ab1 ",
  domicilio: {
    calle: "Av. Costera",
    numero: "100",
    colonia: "Centro",
    cp: "39300",
    municipio: "Acapulco de Juárez",
    estado: "Guerrero",
  },
  telefono: "(744) 123-4567",
  correo: "Hola@Saskesita.com.mx",
};

describe("proveedor (A.5)", () => {
  it("completo: sin faltantes, y se guarda normalizado", () => {
    expect(faltantesProveedor(leerProveedor(PROVEEDOR))).toEqual([]);
    const r = validarClaveFase3("proveedor", PROVEEDOR);
    expect(r).toEqual({
      ok: true,
      valor: { ...PROVEEDOR, rfc: "PELA800101AB1", telefono: "7441234567", correo: "hola@saskesita.com.mx" },
    });
  });

  it("incompleto: dice qué falta", () => {
    const malo = {
      ...PROVEEDOR,
      nombre_comercial: "A",
      tipo_persona: "otra",
      rfc: "XYZ",
      telefono: "744",
      correo: "sin-arroba",
      domicilio: { ...PROVEEDOR.domicilio, cp: "3930", estado: " " },
    };
    expect(faltantesProveedor(normalizarProveedor(leerProveedor(malo)))).toEqual([
      "nombre comercial",
      "tipo de persona",
      "RFC de 12 o 13 caracteres",
      "código postal de 5 dígitos",
      "estado",
      "teléfono de 10 dígitos",
      "correo",
    ]);
    const r = validarClaveFase3("proveedor", malo);
    expect(r?.ok).toBe(false);
    expect(r && !r.ok && r.error).toContain("RFC de 12 o 13 caracteres");
  });
});

describe("tiempos y tarifas desde 4 piezas (A.5, decisión 8)", () => {
  const TIEMPOS = {
    paqueteria: { estafeta: { min: 3, max: 5 }, fedex: { min: 2, max: 4 }, correos: { min: 5, max: 10 } },
    acapulco: "Entrega personal en 1 a 2 días hábiles",
  };

  it("tiempos completos se aceptan; mínimo > máximo o sin texto de Acapulco, no", () => {
    expect(faltantesTiempos(leerTiempos(TIEMPOS))).toEqual([]);
    expect(validarClaveFase3("tiempos_entrega", TIEMPOS)).toEqual({ ok: true, valor: TIEMPOS });
    const malo = { ...TIEMPOS, paqueteria: { ...TIEMPOS.paqueteria, fedex: { min: 6, max: 4 } }, acapulco: "" };
    expect(faltantesTiempos(leerTiempos(malo))).toHaveLength(2);
  });

  it("tarifas desde 4 piezas: las tres mayores que 0", () => {
    expect(validarClaveFase3("tarifas_envio_desde_4", { estafeta: 250, fedex: 300, correos: 120 })).toEqual({
      ok: true,
      valor: { estafeta: 250, fedex: 300, correos: 120 },
    });
    expect(validarClaveFase3("tarifas_envio_desde_4", { estafeta: 250, fedex: 0, correos: 120 })?.ok).toBe(false);
  });
});

describe("correos de la tienda (D5)", () => {
  it("quita repetidos y espacios, en minúsculas", () => {
    expect(normalizarCorreosTienda([" Tienda@Saskesita.com.mx", "tienda@saskesita.com.mx", ""])).toEqual({
      ok: true,
      correos: ["tienda@saskesita.com.mx"],
    });
  });

  it("rechaza un correo inválido, más de 5 y la pausa sin indicar", () => {
    expect(normalizarCorreosTienda(["no-es-correo"]).ok).toBe(false);
    expect(normalizarCorreosTienda(["a@x.mx", "b@x.mx", "c@x.mx", "d@x.mx", "e@x.mx", "f@x.mx"]).ok).toBe(false);
    expect(validarClaveFase3("avisos", { correos_tienda: [] })?.ok).toBe(false);
    expect(validarClaveFase3("avisos", { pausado: false, correos_tienda: [] })).toEqual({
      ok: true,
      valor: { pausado: false, correos_tienda: [] },
    });
  });
});

describe("claves parciales y reglas legales (A.3, A.1.1)", () => {
  it("de plazos solo pasan las dos sub-claves legales", () => {
    expect(
      validarClaveFase3("plazos", {
        pena_preventa_tope: "anticipo_minimo",
        envio_extra_lo_paga_clienta: false,
        transferencia_horas: 1,
      }),
    ).toEqual({ ok: true, valor: { pena_preventa_tope: "anticipo_minimo", envio_extra_lo_paga_clienta: false } });
    expect(validarClaveFase3("plazos", { pena_preventa_tope: "todo", envio_extra_lo_paga_clienta: true })?.ok).toBe(false);
  });

  it("de compensaciones_preventa solo pasan el bono y el detector (bono_pct no)", () => {
    expect(
      validarClaveFase3("compensaciones_preventa", { bono_activo: true, detector_retraso_activo: false, bono_pct: 50 }),
    ).toEqual({ ok: true, valor: { bono_activo: true, detector_retraso_activo: false } });
  });

  it("las reglas L2 solo aceptan retener o saldo a favor", () => {
    expect(validarClaveFase3("preventa_no_liquidada", "retener")).toEqual({ ok: true, valor: "retener" });
    expect(validarClaveFase3("preventa_no_liquidada_legado", "saldo_a_favor")).toEqual({ ok: true, valor: "saldo_a_favor" });
    expect(validarClaveFase3("preventa_no_liquidada", "pena")?.ok).toBe(false);
    expect(validarClaveFase3("pedido_confiable", { activo: true })).toBeNull();
  });
});

describe("términos y Mercado Pago (A.3; mapa §6)", () => {
  it("encuentra los marcadores del borrador y deja pasar un texto limpio", () => {
    const borrador =
      "## 1. Quién te vende\n[NOMBRE COMERCIAL], RFC [RFC].\n[VARIANTE B: lo que pagaste…]\n[SOLO CUANDO SE ACTIVE MERCADO PAGO: …]";
    expect(pendientesDelBorrador(borrador)).toEqual([
      "[NOMBRE COMERCIAL]",
      "[RFC]",
      "[VARIANTE B: lo que pagaste…]",
      "[SOLO CUANDO SE ACTIVE MERCADO PAGO: …]",
    ]);
    expect(pendientesDelBorrador("## 1. Quién te vende\nSaskesita, RFC PELA800101AB1 [1].")).toEqual([]);
    // Notas del borrador que no empiezan con MAYÚSCULAS (Términos 8.x y el checkout).
    expect(
      pendientesDelBorrador(
        "[Con la VARIANTE B de la cláusula 6.9, se agrega…]\n[El abogado decide si hace falta una casilla.]\n[se quita si el abogado lo rechaza]",
      ),
    ).toHaveLength(3);
    expect(pendientesDelBorrador("Consulta el [Aviso de privacidad](/legal/privacidad).")).toEqual([]);
  });

  it("Mercado Pago pide token, secreto, la tienda encendida y Términos con su cláusula", () => {
    const todas = compuertasMercadoPago({
      token: true,
      secreto: true,
      tiendaActiva: true,
      terminos: "4.1 También puedes pagar con Mercado Pago.",
    });
    expect(todas.every((c) => c.ok)).toBe(true);
    const ninguna = compuertasMercadoPago({ token: false, secreto: false, tiendaActiva: false, terminos: null });
    expect(ninguna.map((c) => [c.clave, c.ok])).toEqual([
      ["token", false],
      ["secreto", false],
      ["tienda", false],
      ["terminos", false],
    ]);
    expect(incluyeMercadoPago("[SOLO CUANDO SE ACTIVE MERCADO PAGO: con Mercado Pago]")).toBe(false);
  });

  it("la versión siguiente sube el número menor", () => {
    expect(siguienteVersion(null)).toBe("1.0");
    expect(siguienteVersion("1.3")).toBe("1.4");
    expect(siguienteVersion("2.9")).toBe("2.10");
  });
});

// B4 T5 (D1; T&C 8.5 «A DEFINIR CON EL ABOGADO»): el tope del descuento por daño se cambia en el
// panel, de 1 a 50 %, en su propia clave (banderas_legales la reescribe completa).
describe("tope del descuento por daño (B4 T5, D1)", () => {
  it("se guarda en la clave «devoluciones», entero de 1 a 50", () => {
    expect(CLAVES_FASE3).toContain("devoluciones");
    for (const pct of [1, 20, 50]) {
      expect(validarClaveFase3("devoluciones", { descuento_dano_tope_pct: pct, otra: 1 })).toEqual({
        ok: true,
        valor: { descuento_dano_tope_pct: pct },
      });
    }
    for (const malo of [0, 51, 12.5, "20", null, undefined]) {
      expect(validarClaveFase3("devoluciones", { descuento_dano_tope_pct: malo }), String(malo)).toEqual({
        ok: false,
        error: "El tope del descuento por daño debe ser un entero de 1 a 50 %.",
      });
    }
  });

  it("se lee como la BD: 20 si falta o no es número; acotado a 1–50", () => {
    expect(leerTopeDescuento({ descuento_dano_tope_pct: 35 })).toBe(35);
    expect(leerTopeDescuento({ descuento_dano_tope_pct: 80 })).toBe(50);
    expect(leerTopeDescuento({ descuento_dano_tope_pct: 0 })).toBe(1);
    for (const v of [null, {}, { descuento_dano_tope_pct: "x" }, "20", []]) {
      expect(leerTopeDescuento(v), JSON.stringify(v)).toBe(20);
    }
  });

  // B4 T6 (revisión de T5): la misma regla que _recibir_devolucion (0048 §4.1), también con negativos
  // y con texto: vale el número escrito como 1 a 3 enteros y hasta 4 decimales (JSON número o texto),
  // acotado a 1–50; cualquier otra cosa (negativo, texto, desmesurado) es el 20 % de omisión.
  it("se lee igual que la BD con negativos, texto y valores desmesurados", () => {
    const casos: [unknown, number][] = [
      [-5, 20],
      ["-5", 20],
      ["30", 30],
      ["12.5", 12.5],
      ["0", 1],
      ["veinte", 20],
      [" 30", 20],
      ["", 20],
      [1000, 20],
      ["1000", 20],
      [999, 50],
      [12.1234, 12.1234],
      [12.12345, 20],
      [true, 20],
    ];
    for (const [pct, esperado] of casos) {
      expect(leerTopeDescuento({ descuento_dano_tope_pct: pct }), JSON.stringify(pct)).toBe(esperado);
    }
  });
});
