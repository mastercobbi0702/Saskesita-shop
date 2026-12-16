/**
 * Sección 3 §5 · la mascota de «Mi pedido» según el paso: «Anotando» al
 * recibir el pedido, «Celebrando» con el pago verificado y al llegar la
 * preventa, «Trabajando» al prepararlo y «Triste» si se rechazó el
 * comprobante y no hay otro en revisión.
 */
import { describe, expect, it } from "vitest";
import { momentoDePaso } from "@/lib/mi-pedido/momento";
import type { MiPedido } from "@/lib/mi-pedido/tipos";

type Pago = NonNullable<MiPedido["pago"]>;
const pago = (ronda: unknown[] = [], previas: { estado: string }[] = []) =>
  ({ ronda, rondas_previas: previas }) as unknown as Pago;

describe("momentoDePaso (Sección 3 §5)", () => {
  it("pedido recibido y esperando el pago: «Anotando»", () => {
    expect(momentoDePaso({ paso: "esperando_pago", pago: pago() })).toBe("anotando");
  });

  it("pago verificado y ¡llegó tu preventa!: «Celebrando»", () => {
    for (const paso of ["pago_verificado", "llego", "liquidar", "entregado"] as const)
      expect(momentoDePaso({ paso, pago: null })).toBe("celebrando");
  });

  it("preparando y en camino: «Trabajando»; plazo vencido: «Con letrero»", () => {
    expect(momentoDePaso({ paso: "preparando", pago: null })).toBe("trabajando");
    expect(momentoDePaso({ paso: "enviado", pago: null })).toBe("trabajando");
    expect(momentoDePaso({ paso: "liquidar_vencido", pago: null })).toBe("letrero");
  });

  it("comprobante rechazado sin otro en revisión: «Triste»; con uno nuevo, ya no", () => {
    const rechazo = [{ estado: "rechazado" }];
    expect(momentoDePaso({ paso: "esperando_pago", pago: pago([], rechazo) })).toBe("triste");
    expect(momentoDePaso({ paso: "comprobante_recibido", pago: pago([{}], rechazo) })).toBe("anotando");
  });

  it("cancelado: sin mascota", () => {
    expect(momentoDePaso({ paso: "cancelado", pago: null })).toBeNull();
  });
});
