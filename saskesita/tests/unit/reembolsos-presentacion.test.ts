/**
 * 3j · Reglas de presentación de «Reembolsos y créditos» (spec §8.2, §8.3; A.2,
 * A.5 COH-14 y COH-15). Lunes 14 de septiembre de 2026; el 16 es oficial.
 */
import { describe, expect, it } from "vitest";
import { indiceInhabiles } from "@/lib/plazos/dias-habiles";
import {
  baseBonificacion,
  bpDe,
  devolucionSinGuia,
  ETIQUETA_CAUSA,
  minimoBonificacion,
  inicioPlazoReembolso,
  normalizarNumeroPedido,
  opcionesDevolucion,
  piezasAReponer,
  puedeCambiarASaldo,
  puedeRechazarDevolucion,
  puedeTransferirYa,
  recibirCancelaElPedido,
  saleSolaEl,
  semaforoPropuesta,
  semaforoReclamacion,
  semaforoReembolso,
  SUPUESTOS_BONIFICACION,
  supuestoDeCausa,
  titularCoincide,
  topeDescuentoDano,
  valorPiezasDevueltas,
} from "@/lib/reembolsos/presentacion";

const INH = indiceInhabiles([{ fecha: "2026-09-16", fijo: true }]);
const LUNES = "2026-09-14T16:00:00Z";
const DIA = 86_400_000;

describe("semaforoReembolso (A.5: 3 días hábiles; rojo pasado el plazo)", () => {
  const c = { elegido_en: LUNES, disponible_desde: null, transferir_antes_de: "2026-09-22T05:59:59Z" };

  it("normal con 2 hábiles (15 y 17), ámbar al tercero (18)", () => {
    expect(semaforoReembolso(c, INH, new Date("2026-09-17T16:00:00Z"))).toBe("normal");
    expect(semaforoReembolso(c, INH, new Date("2026-09-18T16:00:00Z"))).toBe("ambar");
  });

  it("rojo pasado transferir_antes_de", () => {
    expect(semaforoReembolso(c, INH, new Date("2026-09-22T06:00:00Z"))).toBe("rojo");
  });

  it("por WhatsApp cuenta desde disponible_desde (24 h después)", () => {
    const w = { ...c, disponible_desde: "2026-09-15T16:00:00Z" };
    expect(inicioPlazoReembolso(w)).toBe("2026-09-15T16:00:00Z");
    expect(semaforoReembolso(w, INH, new Date("2026-09-18T16:00:00Z"))).toBe("normal");
    expect(puedeTransferirYa(w, new Date("2026-09-15T15:59:00Z"))).toBe(false);
    expect(puedeTransferirYa(w, new Date("2026-09-15T16:00:00Z"))).toBe(true);
    expect(puedeTransferirYa({ disponible_desde: null })).toBe(true);
  });
});

describe("propuestas de retraso (COH-15: salen solas a los 3 hábiles oficiales)", () => {
  it("sale sola al terminar el 18 (15, 17 y 18) y es ámbar el último día", () => {
    expect(saleSolaEl(LUNES, 3, INH).toISOString()).toBe("2026-09-19T05:59:59.000Z");
    expect(semaforoPropuesta(LUNES, 3, INH, new Date("2026-09-17T05:00:00Z"))).toBe("normal");
    expect(semaforoPropuesta(LUNES, 3, INH, new Date("2026-09-18T07:00:00Z"))).toBe("ambar");
  });
});

describe("semaforoReclamacion (LFPC 93: alerta a los 10 días, plazo de 15)", () => {
  const desde = "2026-11-01T12:00:00Z";
  it("normal antes de 10 días, ámbar a los 10 y rojo pasado el plazo", () => {
    const en = (dias: number) => new Date(Date.parse(desde) + dias * DIA);
    expect(semaforoReclamacion({ desde, responderAntesDe: null }, en(9))).toBe("normal");
    expect(semaforoReclamacion({ desde, responderAntesDe: null }, en(10))).toBe("ambar");
    expect(semaforoReclamacion({ desde, responderAntesDe: null }, en(16))).toBe("rojo");
    expect(semaforoReclamacion({ desde, responderAntesDe: en(12).toISOString() }, en(13))).toBe("rojo");
  });
});

describe("devolucionSinGuia (COH-09: 10 hábiles; la solicitud sigue viva)", () => {
  const d = { estado: "solicitada", enviado_en: null, recibida_en: null, avisado_en: LUNES };
  it("con 10 hábiles todavía no; con 11 sí", () => {
    expect(devolucionSinGuia(d, 10, INH, new Date("2026-09-29T16:00:00Z"))).toBe(false);
    expect(devolucionSinGuia(d, 10, INH, new Date("2026-09-30T16:00:00Z"))).toBe(true);
  });
  it("con guía o ya recibida, nunca", () => {
    const tarde = new Date("2026-10-30T16:00:00Z");
    expect(devolucionSinGuia({ ...d, enviado_en: "2026-09-20T10:00:00Z" }, 10, INH, tarde)).toBe(false);
    expect(devolucionSinGuia({ ...d, estado: "recibida", recibida_en: "2026-09-25T10:00:00Z" }, 10, INH, tarde)).toBe(false);
  });
});

describe("bpDe (§9.6: lo pagado que falta compensar)", () => {
  it("suma lo aprobado (lo recibido si lo hay) y resta las compensaciones vivas", () => {
    const pagos = [
      { estado: "aprobado", monto: "500.00", monto_recibido: "520.00" },
      { estado: "pendiente", monto: 300, monto_recibido: null },
    ];
    expect(bpDe(pagos, [])).toBe(520);
    expect(bpDe(pagos, [{ estado: "transferido", monto_de_pago: "200.50" }])).toBe(319.5);
    expect(
      bpDe(pagos, [
        { estado: "cancelada", monto_de_pago: 500 },
        { estado: "sin_efecto", monto_de_pago: 500 },
        { estado: "propuesta", monto_de_pago: 500 },
      ]),
    ).toBe(520);
  });

  it("resta lo que retuvo un descuento por daño de las devoluciones recibidas (0048, C/H3)", () => {
    const pagos = [{ estado: "aprobado", monto: 700, monto_recibido: null }];
    const comps = [{ estado: "transferido", monto_de_pago: 200 }];
    expect(
      bpDe(pagos, comps, [
        { estado: "compensada", descuento_retenido_pago: "50.00" },
        { estado: "recibida", descuento_retenido_pago: 10 },
        { estado: "solicitada", descuento_retenido_pago: null },
        { estado: "rechazada", descuento_retenido_pago: 99 },
      ]),
    ).toBe(440);
  });
});

// B4 T14 (0048 §10.1; corrección de la revisión): R de _bolsa también cuenta lo que llegó en rondas de
// «monto incompleto» de pagos sin aprobar (comprobantes.recibido de la ronda vigente). Sin esto,
// «Por atender» no veía los cancelados con ese dinero y con una «pago_incompleto» viva daba negativo.
describe("bpDe con lo recibido de un pago incompleto (B4 T14)", () => {
  const ronda = (n: number, estado_revision: string, faltante: number | null, recibido: number | null) => ({
    ronda: n,
    estado_revision,
    faltante,
    recibido,
  });
  const pagos = [
    { estado: "aprobado", monto: 500, monto_recibido: null, comprobantes: [ronda(1, "rechazado", 100, 400)] },
    // El saldo bajó a 300 después del rechazo: lo que llegó (200) no depende del monto vigente.
    {
      estado: "pendiente",
      monto: 300,
      monto_recibido: null,
      comprobantes: [ronda(1, "rechazado", 600, 200), ronda(2, "rechazado", null, null)],
    },
    { estado: "pendiente", monto: 150, monto_recibido: null, comprobantes: [ronda(1, "en_revision", null, null)] },
  ];

  it("suma lo recibido de la ronda vigente de cada pago sin aprobar (no el monto − faltante)", () => {
    expect(bpDe(pagos, [])).toBe(700);
  });

  it("con la compensación «pago_incompleto» ya transferida no queda negativo", () => {
    expect(bpDe(pagos, [{ estado: "transferido", monto_de_pago: 200, causa: "pago_incompleto" }])).toBe(500);
  });

  it("sin comprobantes en el pago se porta como antes", () => {
    expect(bpDe([{ estado: "pendiente", monto: 300, monto_recibido: null }], [])).toBe(0);
  });
});

// B4 T9 (C/H5; 0048 §5.1): la bonificación es un pago aparte; no cuenta en Kp (espejo de _bolsa).
describe("bpDe sin la bonificación (B4 T9)", () => {
  it("una bonificación viva no baja lo que falta compensar", () => {
    const pagos = [{ estado: "aprobado", monto: 500, monto_recibido: null }];
    expect(
      bpDe(pagos, [
        { estado: "esperando_eleccion", monto_de_pago: 100, causa: "bonificacion" },
        { estado: "transferido", monto_de_pago: 200, causa: "defecto" },
      ]),
    ).toBe(300);
  });
});

// B4 T9 (C/H5; T&C 9.4, D8): espejo de registrar_bonificacion_pedido (0048 §5.3).
describe("bonificación: supuestos, base y mínimo (espejo de registrar_bonificacion_pedido)", () => {
  it("la etiqueta de la causa y los 4 supuestos cerrados", () => {
    expect(ETIQUETA_CAUSA.bonificacion).toBe("Bonificación");
    expect(SUPUESTOS_BONIFICACION.map((s) => s.valor)).toEqual([
      "entrega_tardia",
      "cancelacion_tienda",
      "paqueteria",
      "defecto",
    ]);
    expect(SUPUESTOS_BONIFICACION[0].etiqueta).toBe("Entrega tardía");
  });

  it("el supuesto que se preselecciona según la causa de la compensación", () => {
    expect(supuestoDeCausa("retraso")).toBe("entrega_tardia");
    expect(supuestoDeCausa("proveedor")).toBe("cancelacion_tienda");
    expect(supuestoDeCausa("cancelacion_con_pago")).toBe("cancelacion_tienda");
    expect(supuestoDeCausa("paqueteria")).toBe("paqueteria");
    expect(supuestoDeCausa("defecto")).toBe("defecto");
    for (const c of ["revocacion", "excedente", "no_liquidado", "pago_tardio", "envio_no_prestado", "bonificacion"]) {
      expect(supuestoDeCausa(c), c).toBeNull();
    }
  });

  const pedido = {
    pagos: [
      { estado: "aprobado", monto: 400, monto_recibido: "410.00" },
      { estado: "pendiente", monto: 300, monto_recibido: null },
    ],
    saldoAplicado: 50,
    recibidoParcial: 120,
    subtotal: 500,
    descuento: 100,
    renglones: [
      { id: "a", precio_unitario: 250, cantidad: 1 },
      { id: "b", precio_unitario: 125, cantidad: 2 },
    ],
  };

  it("base: lo aprobado (lo recibido si lo hay) + el saldo aplicado + lo que llegó en un pago incompleto", () => {
    expect(baseBonificacion(pedido, null)).toBe(580);
    expect(baseBonificacion(pedido, [])).toBe(580);
  });

  it("con piezas: a lo más su valor, con el descuento del pedido prorrateado", () => {
    // 250 × (1 − 100/500) = 200.
    expect(baseBonificacion(pedido, ["a"])).toBe(200);
    // B4-bis T16 (n.º 4): cada id es UNA pieza; «b» trae 2 (2 × 125 × 0.8 = 200).
    expect(baseBonificacion(pedido, ["a", "b", "b"])).toBe(400);
    // Nunca más que lo pagado.
    expect(baseBonificacion({ ...pedido, pagos: [], recibidoParcial: 0, saldoAplicado: 150 }, ["a", "b", "b"])).toBe(150);
    // Sin subtotal no hay descuento que prorratear.
    expect(baseBonificacion({ ...pedido, subtotal: 0 }, ["a"])).toBe(250);
  });

  // B4-bis T16 (n.º 4; T&C 9.4 «al menos el 20 % de lo que pagaste»): en un renglón de cantidad > 1 se
  // eligen cuántas piezas (el id repetido); más piezas de las que trae el renglón no suben la base.
  it("unidades: el id repetido es otra pieza del mismo renglón, hasta su cantidad", () => {
    expect(baseBonificacion(pedido, ["b"])).toBe(100);
    expect(baseBonificacion(pedido, ["b", "b"])).toBe(200);
    expect(baseBonificacion(pedido, ["b", "b", "b"])).toBe(200);
  });

  // B4-bis T16 (n.º 4): de una preventa sin liquidar se pagó el anticipo, no el precio completo.
  it("preventa sin liquidar: lo pagado es el anticipo (por pieza), con el mismo prorrateo", () => {
    const mixto = {
      pagos: [{ estado: "aprobado", monto: 1300, monto_recibido: null }],
      saldoAplicado: 0,
      recibidoParcial: 0,
      subtotal: 2300,
      descuento: 0,
      renglones: [
        { id: "ex", precio_unitario: 300, cantidad: 1, es_preventa: false, anticipo_monto: 0, saldo_monto: 0, cancelado_en: null },
        // 2 × 1,000 al 50 %: 1,000 de anticipo y 1,000 de saldo.
        { id: "pv", precio_unitario: 1000, cantidad: 2, es_preventa: true, anticipo_monto: 1000, saldo_monto: 1000, cancelado_en: null },
      ],
    };
    expect(baseBonificacion(mixto, ["pv", "pv"])).toBe(1000);
    expect(baseBonificacion(mixto, ["pv"])).toBe(500);
    expect(baseBonificacion(mixto, ["ex", "pv"])).toBe(800);
    // Liquidada (saldo 0): el precio completo.
    const liquidada = { ...mixto.renglones[1], saldo_monto: 0 };
    expect(baseBonificacion({ ...mixto, renglones: [mixto.renglones[0], liquidada] }, ["pv"])).toBe(1000);
    // Cancelada (vencida, del proveedor o revocada antes de liquidar: la cancelación pone el saldo en 0):
    // lo que se pagó fue el anticipo.
    const cancelada = { ...mixto.renglones[1], saldo_monto: 0, cancelado_en: "2026-12-01T00:00:00Z" };
    expect(baseBonificacion({ ...mixto, renglones: [mixto.renglones[0], cancelada] }, ["pv", "pv"])).toBe(1000);
    // Devuelta ya liquidada (devolución recibida): el precio completo.
    const devuelta = { ...cancelada, devuelta: true };
    expect(baseBonificacion({ ...mixto, renglones: [mixto.renglones[0], devuelta] }, ["pv", "pv"])).toBe(1300);
  });

  // B4-bis T16 (n.º 6): en centavos enteros y con una sola división, como round(…, 2) de la BD.
  // En coma flotante 1,500.50 × (1 − 79/100) daba 315.10; la BD da 315.11.
  it("la cuenta en centavos: subtotal 100, descuento 79 y piezas de $1,500.50 dan 315.11, como la BD", () => {
    const d = {
      pagos: [{ estado: "aprobado", monto: 2000, monto_recibido: null }],
      saldoAplicado: 0,
      recibidoParcial: 0,
      subtotal: 100,
      descuento: 79,
      renglones: [{ id: "x", precio_unitario: 1500.5, cantidad: 1 }],
    };
    expect(baseBonificacion(d, ["x"])).toBe(315.11);
    // Media pieza exacta (una de dos con el anticipo impar): se redondea como la BD, hacia arriba.
    const impar = {
      ...d,
      subtotal: 0,
      descuento: 0,
      renglones: [{ id: "y", precio_unitario: 100, cantidad: 2, es_preventa: true, anticipo_monto: 100.01, saldo_monto: 99.99, cancelado_en: null }],
    };
    expect(baseBonificacion(impar, ["y"])).toBe(50.01);
  });

  it("el mínimo es el 20 % redondeado a centavos, como la BD", () => {
    expect(minimoBonificacion(500)).toBe(100);
    expect(minimoBonificacion(123.47)).toBe(24.69);
    expect(minimoBonificacion(0.1)).toBe(0.02);
    expect(minimoBonificacion(0)).toBe(0);
  });
});

describe("opcionesDevolucion, titularCoincide y normalizarNumeroPedido", () => {
  it("contra entrega agrega efectivo (COH-13)", () => {
    expect(opcionesDevolucion("contra_entrega")).toEqual(["efectivo", "reembolso", "credito"]);
    expect(opcionesDevolucion("transferencia_manual")).toEqual(["reembolso", "credito"]);
    expect(opcionesDevolucion(null)).toEqual(["reembolso", "credito"]);
  });

  it("el titular coincide si comparte un nombre o apellido, sin acentos", () => {
    expect(titularCoincide("María José Pérez", "Maria Perez")).toBe(true);
    expect(titularCoincide("Juan López", "Ana Ruiz")).toBe(false);
    expect(titularCoincide(null, "Ana Ruiz")).toBe(false);
  });

  it("acepta SK-01023, sk-1023, 1023 y #1023", () => {
    for (const n of ["SK-01023", "sk-1023", "1023", "#1023", " 01023 "]) {
      expect(normalizarNumeroPedido(n)).toBe("SK-01023");
    }
    expect(normalizarNumeroPedido("SK-123456")).toBe("SK-123456");
    expect(normalizarNumeroPedido("hola")).toBeNull();
  });
});

/**
 * 3k · Tarea 17 · «Marcar recibida»: el texto de confirmación sigue la regla de
 * `marcar_devolucion_recibida` (0036): el pedido se cancela solo si no queda un
 * renglón vivo fuera de las piezas y no hay espera de preventa (`v_espera`).
 */
describe("recibirCancelaElPedido (regla de marcar_devolucion_recibida)", () => {
  const r = (id: string, extra: Record<string, unknown> = {}) => ({ id, cancelado_en: null, es_preventa: false, ...extra });
  const base = { pedido_item_ids: null as string[] | null, estado: "entregado", existencia_enviada_en: null as string | null };

  it("sin piezas elegidas y sin espera: cancela", () => {
    expect(recibirCancelaElPedido({ ...base, renglones: [r("a"), r("b")] })).toBe(true);
  });

  it("piezas elegidas que son todas las vivas (marcadas a mano): cancela aunque la devolución diga ids", () => {
    expect(recibirCancelaElPedido({ ...base, pedido_item_ids: ["a", "b"], renglones: [r("a"), r("b")] })).toBe(true);
  });

  it("un renglón ya cancelado fuera de la lista no cuenta como vivo", () => {
    const renglones = [r("a"), r("b", { cancelado_en: "2026-09-01T00:00:00Z" })];
    expect(recibirCancelaElPedido({ ...base, pedido_item_ids: ["a"], renglones })).toBe(true);
  });

  it("devolución parcial (queda un renglón vivo fuera): no cancela", () => {
    expect(recibirCancelaElPedido({ ...base, pedido_item_ids: ["a"], renglones: [r("a"), r("b")] })).toBe(false);
  });

  it("pedido_item_ids nulo con espera de preventa: no cancela (solo vuelven las piezas de existencia)", () => {
    const renglones = [r("a"), r("b", { es_preventa: true })];
    for (const estado of ["preventa_anticipo", "por_validar", "pagado", "en_preparacion"]) {
      expect(recibirCancelaElPedido({ ...base, estado, existencia_enviada_en: "2026-09-10T00:00:00Z", renglones })).toBe(false);
    }
  });

  it("con lo de existencia enviado pero el pedido ya entregado, no hay espera: cancela", () => {
    const renglones = [r("a"), r("b", { es_preventa: true })];
    expect(recibirCancelaElPedido({ ...base, estado: "entregado", existencia_enviada_en: "2026-09-10T00:00:00Z", renglones })).toBe(true);
  });

  it("nada que reingresar (todo cancelado o solo preventa en espera): queda recibida, no cancela", () => {
    const cancelado = { cancelado_en: "2026-09-01T00:00:00Z" };
    expect(recibirCancelaElPedido({ ...base, pedido_item_ids: ["a"], renglones: [r("a", cancelado), r("b")] })).toBe(false);
    const espera = { ...base, estado: "pagado", existencia_enviada_en: "2026-09-10T00:00:00Z" };
    expect(recibirCancelaElPedido({ ...espera, renglones: [r("p", { es_preventa: true })] })).toBe(false);
  });
});

// B4-bis T18b (n.º 10): «Reponer la pieza» arranca en 1 por renglón (no en todas las que compró: cada
// pieza sale del inventario), o en 0 si la reclamación nombra varias piezas (la dueña elige). En un mixto
// que espera la preventa con lo de existencia enviado, la preventa no se repone (reponer_pieza la rechaza:
// el mismo criterio que soloExistencia de acciones-devoluciones.ts).
describe("piezasAReponer («Reponer la pieza», espejo de reponer_pieza)", () => {
  const r = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    producto_nombre: `Figura ${id}`,
    variante_desc: null as string | null,
    cantidad: 3,
    cancelado_en: null as string | null,
    es_preventa: false,
    ...extra,
  });
  const base = { pedido_item_ids: null as string[] | null, estado: "entregado", existencia_enviada_en: null as string | null };

  it("una pieza nombrada: solo ese renglón, en 1 (no en las 3 que compró), con su descripción", () => {
    expect(
      piezasAReponer({ ...base, pedido_item_ids: ["a"], renglones: [r("a", { variante_desc: "Rosa" }), r("b")] }),
    ).toEqual([{ id: "a", descripcion: "Figura a · Rosa", cantidad: 3, inicial: 1 }]);
  });

  it("varias piezas nombradas: cada una en 0, para que la dueña elija", () => {
    expect(piezasAReponer({ ...base, pedido_item_ids: ["a", "b"], renglones: [r("a"), r("b"), r("c")] }).map((x) => [x.id, x.inicial])).toEqual([
      ["a", 0],
      ["b", 0],
    ]);
  });

  it("sin piezas nombradas (paquete perdido): todo lo vivo, en 1; lo cancelado no", () => {
    const renglones = [r("a"), r("b", { cantidad: 1 }), r("c", { cancelado_en: "2026-12-01T00:00:00Z" })];
    expect(piezasAReponer({ ...base, renglones }).map((x) => [x.id, x.inicial])).toEqual([
      ["a", 1],
      ["b", 1],
    ]);
  });

  it("mixto que espera la preventa con lo de existencia enviado: sin los renglones de preventa", () => {
    const renglones = [r("a"), r("p", { es_preventa: true })];
    for (const estado of ["preventa_anticipo", "por_validar", "pagado", "en_preparacion"]) {
      expect(
        piezasAReponer({ ...base, estado, existencia_enviada_en: "2026-12-01T00:00:00Z", renglones }).map((x) => x.id),
      ).toEqual(["a"]);
    }
    // Ya enviado el pedido entero (llegó la preventa), la preventa también se repone.
    expect(
      piezasAReponer({ ...base, estado: "enviado", existencia_enviada_en: "2026-12-01T00:00:00Z", renglones }).map((x) => x.id),
    ).toEqual(["a", "p"]);
  });
});

// B4 T5 (D1): el panel muestra el tope con la misma regla de _recibir_devolucion (0048 §4.1):
// valor pagado de las piezas (COH-06: sin envío, con el descuento del pedido prorrateado) × %.
describe("tope del descuento por daño (espejo de _recibir_devolucion)", () => {
  const r = (id: string, precio: number, o: { cantidad?: number; cancelado?: boolean; preventa?: boolean } = {}) => ({
    id,
    precio_unitario: precio,
    cantidad: o.cantidad ?? 1,
    cancelado_en: o.cancelado ? "2026-09-01T00:00:00Z" : null,
    es_preventa: o.preventa ?? false,
  });
  const pedido = {
    pedido_item_ids: null as string[] | null,
    estado: "entregado",
    existencia_enviada_en: null as string | null,
    subtotal: 500,
    descuento: 0,
    renglones: [r("a", 250), r("b", 250)],
  };

  it("todo el pedido: las piezas vivas, sin envío", () => {
    expect(valorPiezasDevueltas(pedido)).toBe(500);
    expect(valorPiezasDevueltas({ ...pedido, renglones: [...pedido.renglones, r("c", 99, { cancelado: true })] })).toBe(500);
  });

  it("solo las piezas devueltas, con el descuento del pedido prorrateado (y cantidades)", () => {
    expect(valorPiezasDevueltas({ ...pedido, pedido_item_ids: ["a"] })).toBe(250);
    expect(valorPiezasDevueltas({ ...pedido, descuento: 50, pedido_item_ids: ["a"] })).toBe(225);
    expect(valorPiezasDevueltas({ ...pedido, subtotal: 750, renglones: [r("a", 250, { cantidad: 3 })] })).toBe(750);
    expect(valorPiezasDevueltas({ ...pedido, subtotal: 0, renglones: [] })).toBe(0);
  });

  it("con lo de existencia ya enviado y la preventa por llegar, la preventa no cuenta", () => {
    const espera = {
      ...pedido,
      estado: "preventa_anticipo",
      existencia_enviada_en: "2026-09-01T00:00:00Z",
      subtotal: 650,
      renglones: [r("a", 250), r("p", 400, { preventa: true })],
    };
    expect(valorPiezasDevueltas(espera)).toBe(250);
    expect(valorPiezasDevueltas({ ...espera, estado: "entregado" })).toBe(650);
  });

  it("tope = % del valor, redondeado a centavos; el % se acota de 1 a 50 y vale 20 si no es número", () => {
    expect(topeDescuentoDano(250, 20)).toBe(50);
    expect(topeDescuentoDano(333.33, 20)).toBe(66.67);
    expect(topeDescuentoDano(250, 80)).toBe(125);
    expect(topeDescuentoDano(250, 0)).toBe(2.5);
    expect(topeDescuentoDano(250, Number.NaN)).toBe(50);
  });
});

// B4 T6 (C/H3): espejo de la guarda de rechazar_devolucion (0048 §4.4). Una revocación solo se
// rechaza mientras está solicitada (recibirla es aceptarla, T&C 8.5); una reclamación, también ya
// recibida (la tienda revisó la pieza y no procede).
describe("puedeRechazarDevolucion (espejo de rechazar_devolucion)", () => {
  it("revocación: solo solicitada", () => {
    expect(puedeRechazarDevolucion({ tipo: "revocacion", estado: "solicitada" })).toBe(true);
    expect(puedeRechazarDevolucion({ tipo: "revocacion", estado: "recibida" })).toBe(false);
  });

  it("reclamación: solicitada o ya recibida", () => {
    for (const tipo of ["defecto", "faltante", "distinto", "paquete_perdido"] as const) {
      expect(puedeRechazarDevolucion({ tipo, estado: "solicitada" }), tipo).toBe(true);
      expect(puedeRechazarDevolucion({ tipo, estado: "recibida" }), tipo).toBe(true);
    }
  });
});

// B4 T7 (C/H4; T&C 10.7 y 11.1, D7): espejo de `_validar_eleccion` (0036) para «Mi pedido» y el panel.
describe("puedeCambiarASaldo (espejo de _validar_eleccion en por_transferir)", () => {
  const c = (extra: Partial<Parameters<typeof puedeCambiarASaldo>[0]> = {}) => ({
    estado: "por_transferir", opciones: ["reembolso", "credito"], causa: "cancelacion_con_pago", ...extra,
  });

  it("por transferir (transferencia, efectivo o Mercado Pago) con saldo a favor entre las opciones", () => {
    expect(puedeCambiarASaldo(c())).toBe(true);
    expect(puedeCambiarASaldo(c({ opciones: ["efectivo", "reembolso", "credito"] }))).toBe(true);
  });

  it("no: sin saldo a favor entre las opciones, o en otro estado", () => {
    expect(puedeCambiarASaldo(c({ opciones: ["reembolso"] }))).toBe(false);
    for (const estado of ["esperando_eleccion", "transferido", "credito_emitido", "credito_pendiente_cuenta", "cancelada"]) {
      expect(puedeCambiarASaldo(c({ estado })), estado).toBe(false);
    }
  });

  // B4-bis T16 (n.º 3; T&C 10.7): la 0048 ya no vuelve a correr el bloque del retraso al cambiar.
  it("retraso: también si canceló el pedido entero (sin excepción)", () => {
    const retraso = c({ causa: "retraso", opciones: ["reembolso", "credito", "esperar"] });
    expect(puedeCambiarASaldo(retraso)).toBe(true);
    expect(puedeCambiarASaldo.length, "ya no depende del estado del pedido").toBe(1);
  });
});
