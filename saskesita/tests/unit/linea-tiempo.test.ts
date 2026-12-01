/** Fase 3g · `lineaDeTiempo` (spec §1.6): pasos, paso actual y fechas. */
import { describe, expect, it } from "vitest";
import { lineaDeTiempo } from "@/lib/mi-pedido/linea-tiempo";
import type { MiPedido, PagoMiPedido } from "@/lib/mi-pedido/tipos";

type Entrada = Pick<MiPedido, "tipo" | "paso" | "linea" | "pago">;
const pago = (cambios: Partial<PagoMiPedido> = {}): PagoMiPedido => ({
  concepto: "completo", tipo: "transferencia_manual", monto: 100, vence_en: null,
  puede_subir: true, motivo_no_subir: null, puede_reemplazar: false, intentos_restantes: 3,
  ronda: [], rondas_previas: [], ...cambios,
});
const resumen = (e: Entrada) => lineaDeTiempo(e).map((p) => `${p.estado}:${p.etiqueta}`);

describe("lineaDeTiempo", () => {
  it("contado con comprobante recibido: dos hechos, uno actual, el resto pendiente", () => {
    const pasos = lineaDeTiempo({
      tipo: "contado", paso: "comprobante_recibido", pago: pago(),
      linea: [
        { paso: "creado", fecha: "2026-11-28T18:00:00Z" },
        { paso: "por_validar", fecha: "2026-11-28T19:00:00Z" },
      ],
    });
    expect(pasos.map((p) => p.etiqueta)).toEqual([
      "Esperando tu pago", "Comprobante recibido", "Pago verificado", "Preparando", "Enviado", "Entregado",
    ]);
    expect(pasos.map((p) => p.estado)).toEqual(["hecho", "actual", "pendiente", "pendiente", "pendiente", "pendiente"]);
    expect(pasos[1].fecha).toBe("2026-11-28T19:00:00Z");
    expect(pasos[2].fecha).toBeNull();
  });

  it("preventa que llegó: «¡Llegó! Liquida antes del …» con la fecha del pago de saldo", () => {
    const pasos = lineaDeTiempo({
      tipo: "preventa", paso: "liquidar",
      pago: pago({ concepto: "saldo", vence_en: "2026-12-08T05:59:59Z" }),
      linea: [
        { paso: "creado", fecha: "2026-10-01T18:00:00Z" },
        { paso: "por_validar", fecha: "2026-10-01T19:00:00Z" },
        { paso: "preventa_anticipo", fecha: "2026-10-02T17:00:00Z" },
        { paso: "llego", fecha: "2026-12-01T17:00:00Z" },
      ],
    });
    expect(pasos).toHaveLength(9);
    expect(pasos[3].estado).toBe("actual");
    expect(pasos[3].etiqueta).toMatch(/^¡Llegó! Liquida antes del lun 7 de dic, 11:59\sp\.\s?m\. \(hora del Centro\)$/);
    expect(pasos[3].fecha).toBe("2026-12-01T17:00:00Z");
    expect(pasos[4]).toMatchObject({ etiqueta: "Comprobante recibido", estado: "pendiente", fecha: null });
  });

  it("preventa con el comprobante del saldo: el actual es el segundo «Comprobante recibido»", () => {
    const pasos = lineaDeTiempo({
      tipo: "mixto", paso: "comprobante_recibido", pago: pago({ concepto: "saldo" }),
      linea: [
        { paso: "creado", fecha: "2026-10-01T18:00:00Z" },
        { paso: "por_validar", fecha: "2026-10-01T19:00:00Z" },
        { paso: "preventa_anticipo", fecha: "2026-10-02T17:00:00Z" },
        { paso: "llego", fecha: "2026-12-01T17:00:00Z" },
        { paso: "por_validar", fecha: "2026-12-02T17:00:00Z" },
      ],
    });
    expect(pasos[4]).toMatchObject({ estado: "actual", fecha: "2026-12-02T17:00:00Z" });
    expect(pasos[1].fecha).toBe("2026-10-01T19:00:00Z");
  });

  it("contra entrega: «Pagas al recibir (apartado hasta …)» y «Entregado y pagado»", () => {
    expect(
      resumen({
        tipo: "contra_entrega", paso: "pagas_al_recibir",
        pago: pago({ tipo: "contra_entrega", vence_en: "2026-12-01T18:00:00Z" }),
        linea: [{ paso: "creado", fecha: "2026-11-28T18:00:00Z" }],
      }),
    ).toEqual([
      expect.stringMatching(/^actual:Pagas al recibir \(apartado hasta mar 1 de dic, 12:00\sp\.\s?m\. \(hora del Centro\)\)$/),
      "pendiente:Entregado y pagado",
    ]);
  });

  it("contra entrega que la dueña marcó pagada antes: Pago recibido → Preparando → Entregado", () => {
    expect(
      resumen({
        tipo: "contra_entrega", paso: "preparando", pago: null,
        linea: [
          { paso: "creado", fecha: "2026-11-28T18:00:00Z" },
          { paso: "pagado", fecha: "2026-11-29T18:00:00Z" },
          { paso: "en_preparacion", fecha: "2026-11-29T19:00:00Z" },
        ],
      }),
    ).toEqual(["hecho:Pago recibido", "actual:Preparando", "pendiente:Entregado"]);
  });

  it("contra entrega pagada y entregada al recibir (misma fecha): Pagas al recibir → Entregado y pagado", () => {
    // entregar_contra_entrega cobra (pagado) y entrega en la misma transacción.
    const mismaFecha = "2026-11-30T18:00:00Z";
    const pasos = lineaDeTiempo({
      tipo: "contra_entrega", paso: "entregado", pago: null,
      linea: [
        { paso: "creado", fecha: "2026-11-28T18:00:00Z" },
        { paso: "pagado", fecha: mismaFecha },
        { paso: "entregado", fecha: mismaFecha },
      ],
    });
    expect(pasos.map((p) => `${p.estado}:${p.etiqueta}`)).toEqual(["hecho:Pagas al recibir", "actual:Entregado y pagado"]);
    expect(pasos[1].fecha).toBe(mismaFecha);
  });

  it("contra entrega que la dueña marcó pagada y entregó sin pasar por preparación: sin pasos inventados", () => {
    expect(
      resumen({
        tipo: "contra_entrega", paso: "entregado", pago: null,
        linea: [
          { paso: "creado", fecha: "2026-11-28T18:00:00Z" },
          { paso: "pagado", fecha: "2026-11-29T18:00:00Z" },
          { paso: "entregado", fecha: "2026-11-30T18:00:00Z" },
        ],
      }),
    ).toEqual(["hecho:Pagas al recibir", "actual:Entregado y pagado"]);
  });

  it("contra entrega con preparación anterior al cobro (legado): no usa «Pago recibido → Preparando»", () => {
    expect(
      resumen({
        tipo: "contra_entrega", paso: "entregado", pago: null,
        linea: [
          { paso: "creado", fecha: "2026-11-28T18:00:00Z" },
          { paso: "en_preparacion", fecha: "2026-11-29T18:00:00Z" },
          { paso: "pagado", fecha: "2026-11-30T18:00:00Z" },
          { paso: "entregado", fecha: "2026-11-30T18:00:00Z" },
        ],
      }),
    ).toEqual(["hecho:Pagas al recibir", "actual:Entregado y pagado"]);
  });

  it("contra entrega recién marcada pagada por la dueña: «Pago recibido» actual", () => {
    expect(
      resumen({
        tipo: "contra_entrega", paso: "pago_verificado", pago: null,
        linea: [
          { paso: "creado", fecha: "2026-11-28T18:00:00Z" },
          { paso: "pagado", fecha: "2026-11-29T18:00:00Z" },
        ],
      }),
    ).toEqual(["actual:Pago recibido", "pendiente:Preparando", "pendiente:Entregado"]);
  });

  it("cancelado: solo lo que pasó y al final «Cancelado» como actual", () => {
    expect(
      resumen({
        tipo: "contado", paso: "cancelado", pago: null,
        linea: [
          { paso: "creado", fecha: "2026-11-28T18:00:00Z" },
          { paso: "cancelado", fecha: "2026-11-30T18:00:00Z" },
        ],
      }),
    ).toEqual(["hecho:Esperando tu pago", "actual:Cancelado"]);
  });
});
