import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  cobroContraEntregaPendiente,
  ESTADOS_CON_FORMULARIO,
  estadosSiguientes,
  notaGuiaExistencia,
  PAQUETERIAS,
  requiereSaldoLiquidado,
  transicionPermitida,
  TRANSICIONES,
} from "@/lib/envios";
import type { EstadoPedido } from "@/types/database";

/**
 * Matriz de logística de la 0036 (spec pedido confiable §1.1): los únicos
 * cambios de estado que el panel hace con un UPDATE directo. Cobrar, cancelar y
 * la preventa van por RPC.
 */
describe("TRANSICIONES (matriz de logística)", () => {
  it("permite el flujo de logística", () => {
    expect(transicionPermitida("pagado", "en_preparacion")).toBe(true);
    expect(transicionPermitida("pagado", "enviado")).toBe(true);
    expect(transicionPermitida("en_preparacion", "enviado")).toBe(true);
    expect(transicionPermitida("enviado", "en_reparto")).toBe(true);
    expect(transicionPermitida("enviado", "entregado")).toBe(true);
    expect(transicionPermitida("en_reparto", "entregado")).toBe(true);
  });

  it("los estados de cobro no avanzan con un UPDATE directo", () => {
    expect(TRANSICIONES.pendiente_pago).toEqual([]);
    expect(TRANSICIONES.por_validar).toEqual([]);
    expect(TRANSICIONES.preventa_anticipo).toEqual([]);
  });

  it("ya no existe preventa_anticipo → en_preparacion, ni cancelar, ni regresar a enviado", () => {
    expect(transicionPermitida("preventa_anticipo", "en_preparacion")).toBe(false);
    expect(transicionPermitida("pagado", "cancelado")).toBe(false);
    expect(transicionPermitida("en_reparto", "enviado")).toBe(false);
  });

  it("no resucita un pedido entregado ni cancelado", () => {
    expect(TRANSICIONES.entregado).toEqual([]);
    expect(TRANSICIONES.cancelado).toEqual([]);
  });

  it("solo la contra entrega pasa de pagado o en preparación a entregado", () => {
    expect(transicionPermitida("pagado", "entregado", "contra_entrega")).toBe(true);
    expect(transicionPermitida("en_preparacion", "entregado", "contra_entrega")).toBe(true);
    expect(transicionPermitida("pagado", "entregado", "transferencia_manual")).toBe(false);
    expect(transicionPermitida("pagado", "entregado")).toBe(false);
  });

  it("«→ Enviado» es el único que exige formulario (la guía)", () => {
    expect(ESTADOS_CON_FORMULARIO).toEqual(["enviado"]);
  });
});

describe("estadosSiguientes", () => {
  it("devuelve los destinos del estado y del método", () => {
    expect(estadosSiguientes("en_reparto")).toEqual(["entregado"]);
    expect(estadosSiguientes("pagado", "contra_entrega")).toEqual(["en_preparacion", "enviado", "entregado"]);
  });

  it("devuelve un arreglo vacío para estados terminales", () => {
    expect(estadosSiguientes("entregado")).toEqual([]);
    expect(estadosSiguientes("cancelado", "contra_entrega")).toEqual([]);
  });
});

describe("requiereSaldoLiquidado", () => {
  it("exige saldo liquidado al preparar o enviar mercancía", () => {
    expect(requiereSaldoLiquidado("en_preparacion")).toBe(true);
    expect(requiereSaldoLiquidado("enviado")).toBe(true);
  });

  it("no exige saldo liquidado en otros estados", () => {
    expect(requiereSaldoLiquidado("cancelado")).toBe(false);
    expect(requiereSaldoLiquidado("entregado")).toBe(false);
    expect(requiereSaldoLiquidado("en_reparto")).toBe(false);
  });
});

describe("PAQUETERIAS", () => {
  it("expone las paqueterías válidas", () => {
    expect(PAQUETERIAS).toEqual(["estafeta", "fedex", "correos"]);
  });
});

describe("cobroContraEntregaPendiente", () => {
  const AHORA = Date.parse("2026-11-28T18:00:00Z");
  const base = {
    metodo_pago: "contra_entrega" as const,
    estado: "pendiente_pago" as const,
    cancelado_origen: null,
    cancelado_en: null,
    credito_devuelto: false,
    pagos: [{ estado: "pendiente" as const, cerrado_en: null }],
  };

  it("una contra entrega con su pago pendiente se cobra", () => {
    expect(cobroContraEntregaPendiente(base, AHORA)).toBe(true);
    expect(cobroContraEntregaPendiente({ ...base, estado: "en_reparto" }, AHORA)).toBe(true);
  });

  it("no aplica a transferencias, entregados ni pagos ya cobrados o cerrados", () => {
    expect(cobroContraEntregaPendiente({ ...base, metodo_pago: "transferencia_manual" }, AHORA)).toBe(false);
    expect(cobroContraEntregaPendiente({ ...base, estado: "entregado" }, AHORA)).toBe(false);
    expect(cobroContraEntregaPendiente({ ...base, pagos: [{ estado: "aprobado", cerrado_en: null }] }, AHORA)).toBe(false);
    expect(
      cobroContraEntregaPendiente({ ...base, pagos: [{ estado: "pendiente", cerrado_en: "2026-11-27T00:00:00Z" }] }, AHORA),
    ).toBe(false);
  });

  it("el tardío (T17) solo si se canceló por plazo hace 7 días o menos y sin crédito devuelto", () => {
    const cancelado = { ...base, estado: "cancelado" as const, cancelado_origen: "plazo" };
    expect(cobroContraEntregaPendiente({ ...cancelado, cancelado_en: "2026-11-25T18:00:00Z" }, AHORA)).toBe(true);
    expect(cobroContraEntregaPendiente({ ...cancelado, cancelado_en: "2026-11-20T18:00:00Z" }, AHORA)).toBe(false);
    expect(
      cobroContraEntregaPendiente({ ...cancelado, cancelado_origen: "panel", cancelado_en: "2026-11-27T18:00:00Z" }, AHORA),
    ).toBe(false);
    expect(
      cobroContraEntregaPendiente({ ...cancelado, cancelado_en: "2026-11-27T18:00:00Z", credito_devuelto: true }, AHORA),
    ).toBe(false);
  });
});

/**
 * Residual de 3d n.º 20 y 3e: T14 (vencimiento o cancelación de la preventa), T20
 * (devolución recibida) y T21 (reversa de la pena) mueven el pedido por RPC, no por
 * el UPDATE directo del panel. La matriz del panel debe ser EXACTAMENTE la que deja
 * pasar `trg_pedidos_escritura_directa`: ni una acción de más (la BD la rechazaría)
 * ni de menos.
 */
describe("matriz del panel contra trg_pedidos_escritura_directa (0036)", () => {
  const SQL = readFileSync("supabase/migrations/0036_pedido_confiable.sql", "utf8");
  const trigger = SQL.slice(SQL.indexOf("function public._pedidos_escritura_directa()"));
  const [general, contraEntrega] = [...trigger.matchAll(/v_paso\s*=\s*any\s*\(array\[([^\]]*)\]\)/g)].map((m) =>
    [...m[1].matchAll(/'([a-z_]+>[a-z_]+)'/g)].map((x) => x[1]).sort(),
  );
  const pasos = (metodo: "contra_entrega" | null) =>
    (Object.keys(TRANSICIONES) as EstadoPedido[])
      .flatMap((d) => estadosSiguientes(d, metodo).map((h) => `${d}>${h}`))
      .sort();

  it("encuentra los pasos del trigger (la regex no se quedó ciega)", () => {
    expect(general).toHaveLength(6);
    expect(contraEntrega).toEqual(["en_preparacion>entregado", "pagado>entregado"]);
  });

  it("TRANSICIONES es la matriz general del trigger", () => {
    expect(pasos(null)).toEqual(general);
  });

  it("con contra entrega suma solo los dos pasos a entregado", () => {
    expect(pasos("contra_entrega")).toEqual([...general, ...contraEntrega].sort());
  });

  it("T14, T20 y T21 no son botones: cancelado y los estados de cobro no tienen salida directa", () => {
    // enviado/en_reparto/entregado → cancelado (T20) y → preventa_anticipo (T21) van por RPC.
    for (const desde of ["enviado", "en_reparto", "entregado"] as EstadoPedido[]) {
      expect(estadosSiguientes(desde, "contra_entrega")).not.toContain("cancelado");
      expect(estadosSiguientes(desde, "contra_entrega")).not.toContain("preventa_anticipo");
    }
    // Tras T21 el pedido vuelve a la cola de preventa: Envíos no le ofrece avances.
    expect(estadosSiguientes("preventa_anticipo", "contra_entrega")).toEqual([]);
  });
});

/**
 * Residual de 3d n.º 8: la paquetería de lo de existencia no tiene columna. Con T14
 * la guía del pedido es la de lo de existencia y `pedidos.paqueteria` sigue siendo la
 * del checkout; tras T21 o con el mixto liquidado, el pedido sale con otra guía.
 */
describe("notaGuiaExistencia", () => {
  it("sin guía de lo de existencia no hay nota", () => {
    expect(notaGuiaExistencia("enviado", "G-1", null)).toBeNull();
    expect(notaGuiaExistencia("pagado", null, null)).toBeNull();
  });

  it("T14: la guía del pedido es la de lo de existencia, que confirme la paquetería", () => {
    expect(notaGuiaExistencia("enviado", "G-EXIST", "G-EXIST")).toMatch(/lo de existencia.*paquetería/);
    expect(notaGuiaExistencia("en_reparto", "G-EXIST", "G-EXIST")).not.toBeNull();
  });

  it("T14: avisa que cambiar el número impide revertir la penalización del saldo (T21)", () => {
    expect(notaGuiaExistencia("enviado", "G-EXIST", "G-EXIST")).toMatch(/cambias el número.*revertir/);
  });

  it("T21 o mixto liquidado: lo de existencia ya salió y la guía de aquí es la de la preventa", () => {
    for (const estado of ["pagado", "en_preparacion"] as const) {
      expect(notaGuiaExistencia(estado, null, "G-EXIST")).toMatch(/G-EXIST.*preventa/);
    }
  });

  it("con otra guía ya en camino no estorba", () => {
    expect(notaGuiaExistencia("enviado", "G-PREVENTA", "G-EXIST")).toBeNull();
    expect(notaGuiaExistencia("entregado", "G-PREVENTA", "G-EXIST")).toBeNull();
  });
});
