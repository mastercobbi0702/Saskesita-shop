import { describe, expect, it } from "vitest";
import {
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
