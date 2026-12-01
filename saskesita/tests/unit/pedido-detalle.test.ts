import { describe, expect, it } from "vitest";
import { estadoAviso, resumenBitacora, type AvisoDetalle } from "@/lib/datos/pedido-detalle-admin";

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
