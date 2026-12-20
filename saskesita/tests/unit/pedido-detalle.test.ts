import { describe, expect, it } from "vitest";
import { fechaHoraPanel } from "@/lib/comprobantes/revision";
import { pesos } from "@/lib/formato";
import {
  casoPlazoNuevo,
  estadoAviso,
  hoyCentro,
  recibidoSinRegistrar,
  resumenBitacora,
  resumirAccesos,
  resumirPreventa,
  type AvisoDetalle,
  type RenglonDetalle,
} from "@/lib/datos/pedido-detalle-admin";

const aviso = (cambios: Partial<AvisoDetalle> = {}): AvisoDetalle => ({
  id: 1,
  tipo: "pedido_recibido",
  para: "clienta",
  creado_en: "2026-11-28T10:00:00Z",
  enviado_en: null,
  descartado_en: null,
  ultimo_error: null,
  rebotado_en: null,
  intentos: 0,
  ...cambios,
});

describe("estadoAviso", () => {
  it("distingue enviado, rebotado, descartado con su motivo y pendiente", () => {
    expect(estadoAviso(aviso({ enviado_en: "x" }))).toBe("Enviado");
    expect(estadoAviso(aviso({ enviado_en: "x", rebotado_en: "y" }))).toBe("Rebotó");
    expect(estadoAviso(aviso({ descartado_en: "x", ultimo_error: "inactivo" }))).toBe("Descartado · inactivo");
    expect(estadoAviso(aviso())).toBe("Pendiente");
    expect(estadoAviso(aviso({ intentos: 2 }))).toBe("Pendiente · 2 intento(s)");
  });
});

describe("resumenBitacora", () => {
  const e = { id: 1, creado_en: "2026-11-28T10:00:00Z", datos_antes: null, datos_despues: null };
  it("resume la creación, los cambios de estado y la corrección del correo", () => {
    expect(resumenBitacora({ ...e, tabla: "pedidos", accion: "INSERT" })).toBe("Pedido creado");
    expect(
      resumenBitacora({ ...e, tabla: "pedidos", accion: "UPDATE", datos_antes: { estado: "pagado" }, datos_despues: { estado: "enviado" } }),
    ).toBe("Pedido: pagado → enviado");
    expect(
      resumenBitacora({ ...e, tabla: "pagos", accion: "UPDATE", datos_antes: { estado: "pendiente" }, datos_despues: { estado: "aprobado" } }),
    ).toBe("Pago: pendiente → aprobado");
    expect(resumenBitacora({ ...e, tabla: "pedidos", accion: "CORREGIR_CORREO" })).toBe("Se corrigió el correo");
    expect(resumenBitacora({ ...e, tabla: "pagos", accion: "UPDATE" })).toBe("pagos · UPDATE");
  });

  it("B4 T3: la cancelación desde el panel muestra la causa y la nota interna (que no le llega a la clienta)", () => {
    const cancelar = (datos_despues: Record<string, unknown>) =>
      resumenBitacora({ ...e, tabla: "pedidos", accion: "CANCELAR_PANEL", datos_antes: { estado: "pagado" }, datos_despues });
    expect(cancelar({ causa: "error_inventario", nota_interna: "Se vendió en el bazar" })).toBe(
      "Se canceló desde el panel: error de inventario · Nota interna: Se vendió en el bazar",
    );
    expect(cancelar({ causa: "paquete_regreso", nota_interna: null })).toBe(
      "Se canceló desde el panel: el paquete regresó y la clienta eligió cancelar",
    );
    expect(cancelar({ causa: "otra" })).toBe("Se canceló desde el panel: otra");
  });

  it("B4 T3: también muestra lo que eligió la clienta y lo que ya había transferido sin registrar", () => {
    const cancelar = (datos_despues: Record<string, unknown>) =>
      resumenBitacora({ ...e, tabla: "pedidos", accion: "CANCELAR_PANEL", datos_antes: { estado: "enviado" }, datos_despues });
    expect(
      cancelar({
        causa: "paquete_regreso",
        nota_interna: null,
        constancia: { medio: "whatsapp", fecha: "2026-12-17", telefono_coincide: true, nota: "Que se cancele" },
      }),
    ).toBe(
      "Se canceló desde el panel: el paquete regresó y la clienta eligió cancelar · Lo eligió por WhatsApp el 2026-12-17: «Que se cancele»",
    );
    // B4 T14: lo recibido ya va en la compensación que se le ofrece en la tienda web.
    expect(cancelar({ causa: "error_inventario", nota_interna: null, recibido_sin_registrar: 250 })).toBe(
      "Se canceló desde el panel: error de inventario · Ya había transferido $250.00 de un pago incompleto (se le ofreció devolverlo en la tienda web)",
    );
  });

  it("B4 T13: la cancelación de preventa desde el panel muestra la causa, cuántos renglones y la nota interna", () => {
    const cancelar = (datos_despues: Record<string, unknown>) =>
      resumenBitacora({ ...e, tabla: "pedidos", accion: "CANCELAR_PREVENTA_PANEL", datos_antes: { estado: "preventa_anticipo" }, datos_despues });
    expect(cancelar({ causa: "proveedor", nota_interna: "Lo dijo el distribuidor", renglones: ["a", "b"], total: true })).toBe(
      "Se canceló la preventa desde el panel: el proveedor la canceló · 2 renglón(es) · se cayó el pedido entero · Nota interna: Lo dijo el distribuidor",
    );
    expect(cancelar({ causa: "retraso", nota_interna: null, renglones: ["a"], total: false })).toBe(
      "Se canceló la preventa desde el panel: retraso de más de 90 días · 1 renglón(es)",
    );
  });

  // B4-bis T15: al reactivar (o aprobar tras revertir la pena), lo recibido que ya se ofrecía se anula.
  it("B4-bis T15: la anulación de lo recibido dice cuánto, en qué estado estaba y si se reactivó", () => {
    const anular = (datos_antes: Record<string, unknown>, datos_despues: Record<string, unknown>) =>
      resumenBitacora({ ...e, tabla: "pedidos", accion: "ANULAR_RECIBIDO", datos_antes, datos_despues });
    expect(
      anular(
        { compensaciones: [{ compensacion_id: "k1", estado: "por_transferir", monto: 300 }] },
        { pago_id: "p1", reactivado: true },
      ),
    ).toBe(
      "Se reactivó y se anuló la devolución de $300.00 de lo que ya había llegado: el pago se completó · Estaba por transferir: no se transfiere",
    );
    expect(
      anular({ compensaciones: [{ compensacion_id: "k1", estado: "esperando_eleccion", monto: 120.5 }] }, { reactivado: false }),
    ).toBe("Se anuló la devolución de $120.50 de lo que ya había llegado: el pago se completó");
  });

  // B5-bis T16 (3): al revertir la pena (_revertir_pena_preventa, 0049) no es que el pago se completara:
  // lo que llegó del saldo vuelve a contar para el saldo de la preventa.
  it("B5-bis T16: la anulación al revertir la pena dice que ese dinero vuelve a contar para el saldo", () => {
    const anular = (datos_antes: Record<string, unknown>, datos_despues: Record<string, unknown>) =>
      resumenBitacora({ ...e, tabla: "pedidos", accion: "ANULAR_RECIBIDO", datos_antes, datos_despues });
    expect(
      anular(
        { compensaciones: [{ compensacion_id: "k1", estado: "por_transferir", monto: 300 }] },
        { pago_id: "p1", revertida: true, plazo_nuevo: false },
      ),
    ).toBe(
      "Se anuló la devolución de $300.00 de lo que ya había llegado: se revirtió la pena y ese dinero vuelve a contar para el saldo · Estaba por transferir: no se transfiere",
    );
    expect(
      anular(
        { compensaciones: [{ compensacion_id: "k1", estado: "esperando_eleccion", monto: 80 }] },
        { pago_id: "p1", revertida: true, plazo_nuevo: true },
      ),
    ).toBe(
      "Se anuló la devolución de $80.00 de lo que ya había llegado: se revirtió la pena (plazo nuevo) y ese dinero vuelve a contar para el saldo",
    );
  });

  // B5-bis T14 (T&C 8.2, 8.3 y 7.4): «Cancelar solo la preventa (la clienta lo pidió)», con la constancia.
  it("B5-bis T14: cancelar solo la preventa dice en qué momento, cuántos renglones y la constancia", () => {
    const solo = (datos_despues: Record<string, unknown>) =>
      resumenBitacora({ ...e, tabla: "pedidos", accion: "CANCELAR_SOLO_PREVENTA", datos_antes: { estado: "por_validar" }, datos_despues });
    const constancia = { medio: "correo", fecha: "2026-12-17T16:30:00+00:00", telefono_coincide: true, nota: "Ya no la quiero" };
    expect(solo({ momento: "comprobante_en_revision", renglones: ["a"], constancia })).toBe(
      `La clienta pidió cancelar solo la preventa (con el comprobante del saldo en revisión: se registró lo que llegó) · 1 renglón(es) · Avisó por correo el ${fechaHoraPanel("2026-12-17T16:30:00+00:00")}: «Ya no la quiero»`,
    );
    expect(solo({ momento: "paquete_regreso", renglones: ["a", "b"], constancia: { ...constancia, medio: "whatsapp" } })).toBe(
      `La clienta pidió cancelar solo la preventa (su paquete en camino o de vuelta) · 2 renglón(es) · Avisó por WhatsApp el ${fechaHoraPanel("2026-12-17T16:30:00+00:00")}: «Ya no la quiero»`,
    );
    expect(solo({ momento: "saldo_aprobado", renglones: ["a"] })).toBe(
      "La clienta pidió cancelar solo la preventa (con el saldo ya aprobado) · 1 renglón(es)",
    );
    expect(solo({ momento: "antes_del_saldo", renglones: [] })).toBe(
      "La clienta pidió cancelar solo la preventa (antes del saldo) · 0 renglón(es)",
    );
    // Revisión de T14 (7.4): la guía del paquete que regresa (la del pedido pasa a ser la de lo de existencia).
    expect(solo({ momento: "paquete_regreso", renglones: ["a"], guia_regreso: "GUIA-PV" })).toBe(
      "La clienta pidió cancelar solo la preventa (su paquete en camino o de vuelta) · 1 renglón(es) · Regresa con la guía GUIA-PV",
    );
  });

  it("B4 T2: el regreso del paquete dice si volvió, cuántas piezas se repusieron y la nota", () => {
    const regreso = (datos_despues: Record<string, unknown>) =>
      resumenBitacora({ ...e, tabla: "pedidos", accion: "REGRESO_PAQUETE", datos_despues });
    expect(regreso({ volvio: true, nota: "Volvió por Estafeta", piezas: 2 })).toBe(
      "El paquete volvió a la tienda: 2 pieza(s) regresaron al inventario · «Volvió por Estafeta»",
    );
    expect(regreso({ volvio: false, nota: "La paquetería lo dio por perdido", piezas: 0 })).toBe(
      "El paquete no volvió: el inventario no cambió · «La paquetería lo dio por perdido»",
    );
  });
});

describe("recibidoSinRegistrar (B4 T3; T14: lo guardado al rechazar)", () => {
  const pago = (id: string, monto: number, estado = "pendiente") => ({ id, monto, estado });
  const ronda = (
    pago_id: string,
    ronda: number,
    estado_revision: string,
    faltante: number | null,
    recibido: number | null = null,
  ) => ({ pago_id, ronda, estado_revision, faltante, recibido });

  it("suma lo recibido de la ronda de «monto incompleto» más reciente de cada pago sin aprobar", () => {
    expect(
      recibidoSinRegistrar(
        [pago("a", 500), pago("b", 200, "aprobado"), pago("c", 300)],
        [
          ronda("a", 1, "rechazado", 200, 300),
          ronda("a", 2, "rechazado", 50, 450), // pagó 150 más: ya llegaron 450
          ronda("a", 3, "rechazado", null), // otro motivo: no cambia lo que llegó
          ronda("b", 1, "rechazado", 100, 100), // ya aprobado: está en lo pagado
          ronda("c", 1, "en_revision", null),
        ],
      ),
    ).toBe(450);
  });

  it("no depende del monto vigente: si el saldo bajó después del rechazo, lo que llegó es lo mismo", () => {
    // Corrección de la revisión de T14: con monto − faltante salía 300 − 400 = −100.
    expect(recibidoSinRegistrar([pago("s", 300)], [ronda("s", 1, "rechazado", 400, 600)])).toBe(600);
  });

  it("sin rondas de «monto incompleto» es 0", () => {
    expect(recibidoSinRegistrar([pago("a", 500)], [ronda("a", 1, "rechazado", null)])).toBe(0);
    expect(recibidoSinRegistrar([], [])).toBe(0);
  });
});


const renglon = (cambios: Partial<RenglonDetalle> = {}): RenglonDetalle => ({
  id: "r",
  producto_nombre: "Figura",
  variante_desc: null,
  cantidad: 1,
  es_preventa: true,
  saldo_monto: 500,
  llegada_prometida: "2026-11-20",
  llegada_registrada_en: null,
  cancelado_en: null,
  cancelacion_causa: null,
  ...cambios,
});

describe("resumirPreventa", () => {
  it("separa lo que falta por llegar (también con saldo 0) de lo que llegó o se canceló", () => {
    const r = resumirPreventa(
      [
        renglon({ id: "a" }),
        renglon({ id: "b", saldo_monto: 0 }),
        renglon({ id: "c", llegada_registrada_en: "2026-11-25T10:00:00Z" }),
        renglon({ id: "d", cancelado_en: "2026-11-26T10:00:00Z", cancelacion_causa: "proveedor" }),
        renglon({ id: "e", es_preventa: false, llegada_prometida: null }),
      ],
      "2026-11-28",
    );
    expect(r.preventa.map((x) => x.id)).toEqual(["a", "b", "c", "d"]);
    expect(r.porLlegar.map((x) => x.id)).toEqual(["a", "b"]);
    expect(r.mixto).toBe(true);
    expect(r.atrasado).toBe(true);
  });

  it("no está atrasado el mismo día de la llegada prometida, ni es mixto sin existencia activa", () => {
    const r = resumirPreventa(
      [
        renglon({ llegada_prometida: "2026-11-28" }),
        renglon({ id: "e", es_preventa: false, llegada_prometida: null, cancelado_en: "2026-11-27T10:00:00Z" }),
      ],
      "2026-11-28",
    );
    expect(r.atrasado).toBe(false);
    expect(r.mixto).toBe(false);
  });
});

describe("hoyCentro", () => {
  it("usa la fecha del Centro, no la de UTC", () => {
    // 03:00 UTC del 29 son las 21:00 del 28 en la Ciudad de México (UTC-6).
    expect(hoyCentro(new Date("2026-11-29T03:00:00Z"))).toBe("2026-11-28");
  });
});

describe("resumenBitacora · lo de existencia (residual 3d n.º 8)", () => {
  it("dice por qué paquetería y con qué guía salió, que no tiene columna propia", () => {
    expect(
      resumenBitacora({
        id: 2,
        creado_en: "2026-11-28T10:00:00Z",
        tabla: "pedidos",
        accion: "ENVIAR_EXISTENCIA",
        datos_antes: null,
        datos_despues: { paqueteria: "estafeta", guia: "EST123456" },
      }),
    ).toBe("Lo de existencia salió por Estafeta · guía EST123456");
  });
});

describe("resumenBitacora · la clienta pidió lo de existencia (3i n.º 9)", () => {
  it("PEDIR_ENVIO_EXISTENCIA sale con su etiqueta, no en crudo", () => {
    const e = {
      id: 3, creado_en: "2026-11-28T10:00:00Z", tabla: "pedidos", accion: "PEDIR_ENVIO_EXISTENCIA",
      datos_antes: null, datos_despues: { origen: "whatsapp", nota: "Lo quiero ya" },
    };
    const texto = resumenBitacora(e);
    expect(texto).not.toMatch(/PEDIR_ENVIO_EXISTENCIA/);
    expect(texto).toMatch(/pidió el envío de lo de existencia/);
  });
});

/** 3k · Tarea 17 (3i n.º 6): resumirAccesos cuenta solo enlaces vigentes (no vencidos ni revocados). */
describe("resumirAccesos", () => {
  const AHORA = Date.parse("2026-11-28T18:00:00Z");
  const MAS = "2026-12-28T18:00:00Z";
  const MENOS = "2026-10-28T18:00:00Z";
  const falso = (data: unknown, error: unknown = null) =>
    ({ from: () => ({ select: () => ({ eq: async () => ({ data, error }) }) }) }) as never;
  const fila = (extra: Record<string, unknown> = {}) => ({ expira_en: MAS, ultimo_uso_en: null, revocado_en: null, ...extra });

  it("sin cliente de servicio o con error de lectura devuelve null (no un resumen vacío)", async () => {
    expect(await resumirAccesos(null, "p", AHORA)).toBeNull();
    expect(await resumirAccesos(falso(null, { message: "x" }), "p", AHORA)).toBeNull();
    expect(await resumirAccesos(falso(null), "p", AHORA)).toBeNull();
  });

  it("vigente: sin vencer ni revocar", async () => {
    expect(await resumirAccesos(falso([fila()]), "p", AHORA)).toEqual({ total: 1, vigentes: 1, ultimoUsoEn: null });
  });

  it("vencido: expira_en en el pasado no es vigente", async () => {
    expect(await resumirAccesos(falso([fila({ expira_en: MENOS })]), "p", AHORA)).toMatchObject({ total: 1, vigentes: 0 });
  });

  it("revocado: aunque no haya vencido, no es vigente", async () => {
    expect(await resumirAccesos(falso([fila({ revocado_en: MENOS })]), "p", AHORA)).toMatchObject({ total: 1, vigentes: 0 });
  });

  it("usado: el último uso es el más reciente de todos, y un enlace usado puede seguir vigente", async () => {
    const filas = [
      fila({ ultimo_uso_en: "2026-11-01T10:00:00Z" }),
      fila({ ultimo_uso_en: "2026-11-20T10:00:00Z", expira_en: MENOS }),
      fila(),
    ];
    expect(await resumirAccesos(falso(filas), "p", AHORA)).toEqual({
      total: 3,
      vigentes: 2,
      ultimoUsoEn: "2026-11-20T10:00:00Z",
    });
  });

  it("sin accesos: total 0", async () => {
    expect(await resumirAccesos(falso([]), "p", AHORA)).toEqual({ total: 0, vigentes: 0, ultimoUsoEn: null });
  });
});

// B5 T8 (B/PV-06; T&C 6.9): cuándo el detalle ofrece «Dar plazo nuevo y avisarle». El mismo criterio
// que dar_plazo_nuevo_preventa (0049): antes de la pena (saldo abierto con su plazo) o después (la
// preventa se canceló por no liquidar, también si el panel ya lo adjuntó como tardío) solo si el
// vencimiento retuvo lo adelantado (regla «retener» en el aviso vencida:<pedido>, D9). Si sigue la
// pieza lo decide la BD.
describe("casoPlazoNuevo (B5 T8)", () => {
  const R = "retener";
  const saldo = (cambios: Record<string, unknown> = {}) => ({
    concepto: "saldo",
    estado: "pendiente",
    creado_en: "2026-12-01T10:00:00Z",
    vence_en: "2026-12-10T05:59:59Z",
    cerrado_en: null as string | null,
    cerrado_motivo: null as string | null,
    ...cambios,
  });
  const anticipo = { ...saldo(), concepto: "anticipo", estado: "aprobado", creado_en: "2026-11-01T10:00:00Z" };
  const pedido = (cambios: Record<string, unknown> = {}, pagos = [anticipo, saldo()], causa: string | null = null) => ({
    estado: "preventa_anticipo",
    cancelado_origen: null as string | null,
    pedido_items: [{ es_preventa: true, cancelacion_causa: causa }],
    pagos,
    ...cambios,
  });
  const vencido = (motivo = "preventa_vencida") => [
    anticipo,
    saldo({ cerrado_en: "2026-12-14T06:00:00Z", cerrado_motivo: motivo }),
  ];

  it("antes de la pena: saldo abierto con su plazo y el pedido en preventa_anticipo", () => {
    expect(casoPlazoNuevo(pedido())).toEqual({ conPena: false });
  });

  it("sin plazo todavía («Ya le avisé» pendiente), sin saldo o con el pedido en otro estado: no", () => {
    expect(casoPlazoNuevo(pedido({}, [anticipo, saldo({ vence_en: null })]))).toBeNull();
    expect(casoPlazoNuevo(pedido({}, [anticipo]))).toBeNull();
    expect(casoPlazoNuevo(pedido({ estado: "por_validar" }))).toBeNull();
    expect(casoPlazoNuevo(pedido({}, [anticipo, saldo({ estado: "aprobado" })]))).toBeNull();
  });

  it("después de la pena: saldo cerrado por la preventa vencida (o el mixto) y un renglón no liquidado", () => {
    expect(
      casoPlazoNuevo(pedido({ estado: "cancelado", cancelado_origen: "preventa_vencida" }, vencido(), "no_liquidado"), false, R),
    ).toEqual({ conPena: true });
    expect(casoPlazoNuevo(pedido({ estado: "pagado" }, vencido("mixto_vencido"), "no_liquidado"), false, R)).toEqual({
      conPena: true,
    });
    // Sin renglón no liquidado, o cerrado por otra causa: no.
    expect(casoPlazoNuevo(pedido({ estado: "cancelado" }, vencido(), "proveedor"), false, R)).toBeNull();
    expect(casoPlazoNuevo(pedido({ estado: "cancelado" }, vencido("plazo"), "no_liquidado"), false, R)).toBeNull();
  });

  it("con la regla «saldo a favor» (la de omisión) o sin el aviso del vencimiento no hubo pena: no (SIN_PENA, D9)", () => {
    const vencida = pedido({ estado: "cancelado", cancelado_origen: "preventa_vencida" }, vencido(), "no_liquidado");
    const tardia = pedido({ estado: "cancelado", cancelado_origen: "preventa_vencida" }, [anticipo, saldo()], "no_liquidado");
    const mixto = pedido({ estado: "pagado" }, vencido("mixto_vencido"), "no_liquidado");
    for (const p of [vencida, tardia, mixto]) {
      expect(casoPlazoNuevo(p, false, "saldo_a_favor")).toBeNull();
      expect(casoPlazoNuevo(p, false, null)).toBeNull();
      expect(casoPlazoNuevo(p)).toBeNull();
    }
    // Antes de la pena la regla no importa: todavía no se aplicó ninguna.
    expect(casoPlazoNuevo(pedido(), false, "saldo_a_favor")).toEqual({ conPena: false });
  });

  it("tardío: el panel reabrió el saldo (o lo registró y compensó) con el pedido cancelado por la preventa vencida", () => {
    const tardio = (s: ReturnType<typeof saldo>) =>
      casoPlazoNuevo(pedido({ estado: "cancelado", cancelado_origen: "preventa_vencida" }, [anticipo, s], "no_liquidado"), false, R);
    expect(tardio(saldo())).toEqual({ conPena: true });
    expect(tardio(saldo({ estado: "aprobado" }))).toEqual({ conPena: true });
    // Cancelado por otra causa no es la pena de la preventa.
    expect(
      casoPlazoNuevo(pedido({ estado: "cancelado", cancelado_origen: "plazo" }, [anticipo, saldo()], "no_liquidado"), false, R),
    ).toBeNull();
  });

  it("toma el saldo más reciente", () => {
    const viejo = saldo({ creado_en: "2026-11-20T10:00:00Z", cerrado_en: "2026-11-25T10:00:00Z", cerrado_motivo: "otro" });
    expect(casoPlazoNuevo(pedido({}, [saldo(), viejo, anticipo]))).toEqual({ conPena: false });
  });

  // B5-bis T16 (2): SIN_PENA_PREVENTA del saldo se lee aparte (cargarExtrasPedido.sinPenaPreventa), no
  // en las 50 entradas de la bitácora, donde podía quedar fuera.
  it("si ya se le ofreció devolver lo adelantado (SIN_PENA_PREVENTA del saldo, leído aparte), ya no", () => {
    const p = pedido({ estado: "cancelado", cancelado_origen: "preventa_vencida" }, vencido(), "no_liquidado");
    expect(casoPlazoNuevo(p, false, R)).toEqual({ conPena: true });
    expect(casoPlazoNuevo(p, true, R)).toBeNull();
  });
});

describe("resumenBitacora · plazo nuevo de una preventa (B5 T8)", () => {
  const e = { id: 9, creado_en: "2026-12-19T10:00:00Z", tabla: "pagos" };
  it("PLAZO_NUEVO_PREVENTA dice la causa, si se revirtió la pena y la nota", () => {
    expect(
      resumenBitacora({
        ...e,
        accion: "PLAZO_NUEVO_PREVENTA",
        datos_antes: { vence_en: "2026-12-10T05:59:59Z", cerrado_motivo: null },
        datos_despues: { causa: "falla_nuestra", nota: "No le dejó subir el comprobante", revertida: false },
      }),
    ).toBe("Plazo nuevo para pagar el saldo (falla nuestra) · Nota: No le dejó subir el comprobante");
    expect(
      resumenBitacora({
        ...e,
        accion: "PLAZO_NUEVO_PREVENTA",
        datos_antes: null,
        datos_despues: { causa: "fuerza_mayor", nota: "Huracán", revertida: true },
      }),
    ).toBe(
      "Plazo nuevo para pagar el saldo (caso fortuito o fuerza mayor) · se revirtió la pena y se le volvió a apartar la pieza · Nota: Huracán",
    );
  });

  // B5-bis T16 (3): con la fecha del plazo nuevo (datos_despues.vence_en, como la escribe la 0049).
  it("PLAZO_NUEVO_PREVENTA dice hasta qué fecha, y que se le volvió a apartar la pieza", () => {
    const vence = "2026-12-27T05:59:59.999Z";
    expect(
      resumenBitacora({
        ...e,
        accion: "PLAZO_NUEVO_PREVENTA",
        datos_antes: { vence_en: "2026-12-10T05:59:59Z", cerrado_motivo: "preventa_vencida", tardio: false },
        datos_despues: { vence_en: vence, causa: "falla_nuestra", nota: "No le dejó subir el comprobante", revertida: true },
      }),
    ).toBe(
      `Plazo nuevo para pagar el saldo hasta el ${fechaHoraPanel(vence)} (falla nuestra) · se revirtió la pena y se le volvió a apartar la pieza · Nota: No le dejó subir el comprobante`,
    );
  });

  it("SIN_PENA_PREVENTA dice que se ofreció devolver lo adelantado, con el monto y la nota", () => {
    expect(
      resumenBitacora({
        ...e,
        accion: "SIN_PENA_PREVENTA",
        datos_antes: { cerrado_motivo: "preventa_vencida" },
        datos_despues: { causa: "falla_nuestra", nota: "No le llegó el aviso", monto: 150 },
      }),
    ).toBe(
      `Sin pena (falla nuestra): se le ofreció devolver ${pesos(150)} de lo adelantado · Nota: No le llegó el aviso`,
    );
  });
});
