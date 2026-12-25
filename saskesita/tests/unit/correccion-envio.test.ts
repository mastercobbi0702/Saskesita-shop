/**
 * Parte 2 (0052) · Lo que revisa el panel antes de llamar a corregir_envio_pedido: lo
 * mismo que la BD y en el mismo orden (dirección, teléfono, zona, punto, motivo). Con
 * `contraEntrega = null` (la Server Action no conoce el método) lo de contra entrega
 * queda para la BD.
 */
import { describe, expect, it } from "vitest";
import {
  entregaEditable,
  FUERA_DE_ZONA_PANEL,
  INCOMPLETA_PANEL,
  mensajeEntregaPanel,
  revisarEntrega,
  type DatosEntrega,
} from "@/lib/panel/correccion-envio";
import { esCpAcapulco } from "@/lib/validacion";

const BASE: DatosEntrega = {
  nombre_destinatario: " Ana Corregida ",
  calle: "Av. Nueva 22",
  ciudad: "Chilpancingo",
  estado: "Guerrero",
  cp: " 39000 ",
  telefono: "+52 1 744 555 1234",
  punto_entrega: "",
};
const MOTIVO = "La clienta escribió mal su dirección";

describe("Parte 2 · revisarEntrega", () => {
  it("recorta todo y deja el teléfono en 10 dígitos", () => {
    expect(revisarEntrega(BASE, `  ${MOTIVO} `, false)).toEqual({
      ok: true,
      motivo: MOTIVO,
      datos: {
        nombre_destinatario: "Ana Corregida",
        calle: "Av. Nueva 22",
        ciudad: "Chilpancingo",
        estado: "Guerrero",
        cp: "39000",
        telefono: "7445551234",
        punto_entrega: "",
      },
    });
  });

  it("quién recibe, calle, ciudad y CP son obligatorios; el estado no", () => {
    for (const clave of ["nombre_destinatario", "calle", "ciudad", "cp"] as const)
      expect(revisarEntrega({ ...BASE, [clave]: "  " }, MOTIVO, false), clave).toEqual({
        ok: false,
        codigo: "DIRECCION_REQUERIDA",
      });
    expect(revisarEntrega({ ...BASE, estado: "" }, MOTIVO, false).ok).toBe(true);
  });

  it("teléfono: vacío vale fuera de contra entrega; mal escrito nunca", () => {
    expect(revisarEntrega({ ...BASE, telefono: "" }, MOTIVO, false)).toMatchObject({
      ok: true,
      datos: { telefono: "" },
    });
    for (const t of ["12345", "1744555123", "sin teléfono"])
      expect(revisarEntrega({ ...BASE, telefono: t }, MOTIVO, false), t).toEqual({
        ok: false,
        codigo: "TELEFONO_INVALIDO",
      });
  });

  it("contra entrega: teléfono obligatorio, CP de Acapulco y uno de los 4 puntos", () => {
    const aca = { ...BASE, ciudad: "Acapulco", cp: "39350", punto_entrega: "Galerías Diana" };
    expect(revisarEntrega(aca, MOTIVO, true).ok).toBe(true);
    expect(revisarEntrega({ ...aca, telefono: "" }, MOTIVO, true)).toEqual({ ok: false, codigo: "TELEFONO_INVALIDO" });
    expect(revisarEntrega({ ...aca, cp: "39000" }, MOTIVO, true)).toEqual({
      ok: false,
      codigo: "CONTRA_ENTREGA_FUERA_ZONA",
    });
    expect(revisarEntrega({ ...aca, punto_entrega: "Mi casa" }, MOTIVO, true)).toEqual({
      ok: false,
      codigo: "PUNTO_INVALIDO",
    });
  });

  it("sin saber el método (la Server Action), lo de contra entrega queda para la BD", () => {
    expect(revisarEntrega({ ...BASE, cp: "39000", punto_entrega: "" }, MOTIVO, null).ok).toBe(true);
  });

  it("si los datos no son un objeto (la Server Action llamada a mano) responde DIRECCION_REQUERIDA, como la BD", () => {
    for (const datos of [null, undefined, "Av. Nueva 22", 39000])
      expect(revisarEntrega(datos as unknown as DatosEntrega, MOTIVO, null), String(datos)).toEqual({
        ok: false,
        codigo: "DIRECCION_REQUERIDA",
      });
  });

  it("el motivo va de 5 a 500 caracteres", () => {
    expect(revisarEntrega(BASE, "abcd", false)).toEqual({ ok: false, codigo: "MOTIVO_CORRECCION_INVALIDO" });
    expect(revisarEntrega(BASE, "x".repeat(501), false)).toEqual({ ok: false, codigo: "MOTIVO_CORRECCION_INVALIDO" });
    expect(revisarEntrega(BASE, "x".repeat(500), false).ok).toBe(true);
  });
});

describe("Parte 2 · entregaEditable, textos del panel y esCpAcapulco", () => {
  it("solo antes de salir y sin lo de existencia enviado", () => {
    for (const estado of ["pendiente_pago", "por_validar", "pagado", "preventa_anticipo", "en_preparacion"] as const)
      expect(entregaEditable({ estado, existencia_enviada_en: null }), estado).toBe(true);
    for (const estado of ["enviado", "en_reparto", "entregado", "cancelado"] as const)
      expect(entregaEditable({ estado, existencia_enviada_en: null }), estado).toBe(false);
    expect(entregaEditable({ estado: "preventa_anticipo", existencia_enviada_en: "2026-12-20T10:00:00Z" })).toBe(false);
  });

  it("los textos propios del panel y el resto con mensajeDeError", () => {
    expect(FUERA_DE_ZONA_PANEL).toBe(
      "La contra entrega solo es en Acapulco: para mandarlo a otra ciudad, cancela este pedido y que la clienta haga uno nuevo.",
    );
    expect(mensajeEntregaPanel("CONTRA_ENTREGA_FUERA_ZONA")).toBe(FUERA_DE_ZONA_PANEL);
    expect(mensajeEntregaPanel("DIRECCION_REQUERIDA")).toBe(INCOMPLETA_PANEL);
    expect(mensajeEntregaPanel("TELEFONO_INVALIDO")).toBe("El teléfono debe tener 10 dígitos.");
    expect(mensajeEntregaPanel("ENTREGA_YA_NO_EDITABLE")).toBe(
      "Este pedido ya salió o está cerrado: sus datos de entrega ya no se pueden cambiar.",
    );
  });

  it("esCpAcapulco: 393xx a 399xx", () => {
    expect(esCpAcapulco("39300")).toBe(true);
    expect(esCpAcapulco(" 39999 ")).toBe(true);
    expect(esCpAcapulco("39000")).toBe(false);
    expect(esCpAcapulco("3930")).toBe(false);
    expect(esCpAcapulco("abcde")).toBe(false);
  });
});
