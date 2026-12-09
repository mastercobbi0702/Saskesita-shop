/** Fase 3g · etiquetas del estado para la clienta (spec §4, «Etiquetas»). */
import { describe, expect, it } from "vitest";
import { presentacionEstado } from "@/lib/mi-pedido/estado-pedido";

describe("presentacionEstado", () => {
  it("usa las etiquetas nuevas", () => {
    expect(presentacionEstado("pendiente_pago").etiqueta).toBe("Esperando tu pago");
    expect(presentacionEstado("por_validar").etiqueta).toBe("Comprobante recibido");
    expect(presentacionEstado("preventa_anticipo").etiqueta).toBe("Apartado");
    expect(presentacionEstado("cancelado").etiqueta).toBe("Cancelado");
  });

  it("el paso afina la etiqueta: contra entrega y preventa que llegó", () => {
    expect(presentacionEstado("pendiente_pago", "pagas_al_recibir").etiqueta).toBe("Pagas al recibir");
    expect(presentacionEstado("preventa_anticipo", "liquidar").etiqueta).toBe("¡Llegó! Liquida tu saldo");
    expect(presentacionEstado("preventa_anticipo", "apartado").etiqueta).toBe("Apartado");
  });
});
