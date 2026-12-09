import { describe, expect, it } from "vitest";
import {
  estadoAviso,
  hoyCentro,
  resumenBitacora,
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
