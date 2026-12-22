/** Fase 6 · revisión rápida (spec panel-hoy §3): motivos frecuentes y «cuadra / no cuadra». */
import { describe, expect, it } from "vitest";
import { MOTIVOS_RECHAZO, avisoAprobacion, textoCuadre } from "@/lib/comprobantes/revision-rapida";

describe("revisión rápida", () => {
  it("los motivos frecuentes son los de la maqueta y cumplen el mínimo de 5 caracteres", () => {
    expect(MOTIVOS_RECHAZO.map((m) => m.chip)).toEqual([
      "No se ve la referencia",
      "El monto no coincide",
      "No es de esta cuenta",
      "No aparece en mi cuenta",
      "Es de otro pedido",
    ]);
    for (const m of MOTIVOS_RECHAZO) expect(m.texto.length).toBeGreaterThanOrEqual(5);
  });

  it("lo que antes se cerraba sin aviso ahora se rechaza con un motivo que la clienta lee (B3 T10, A/H2)", () => {
    const texto = (chip: string) => MOTIVOS_RECHAZO.find((m) => m.chip === chip)?.texto;
    expect(texto("No aparece en mi cuenta")).toBe(
      "La transferencia no aparece en nuestra cuenta. Revisa con tu banco que se haya completado.",
    );
    expect(texto("Es de otro pedido")).toBe("Este comprobante ya lo usamos para otro pedido.");
  });

  it("ningún motivo le ordena subir otro: eso lo dice la frase de alrededor, según le queden intentos (B3-bis T19)", () => {
    for (const m of MOTIVOS_RECHAZO) expect(m.texto, m.chip).not.toMatch(/\bs[uú]b/i);
  });

  it("«El monto no coincide» marca «Falta dinero» (A.5, COH-19): un pago de menos no gasta un intento de la clienta", () => {
    expect(MOTIVOS_RECHAZO.filter((m) => m.incompleto).map((m) => m.chip)).toEqual(["El monto no coincide"]);
  });

  it("dice si la suma de la ronda cuadra con lo esperado", () => {
    expect(textoCuadre(1350, 1350)).toBe("✓ Cuadra con lo esperado.");
    expect(textoCuadre(1350, 1340)).toBe("No cuadra: faltan $10.00.");
    expect(textoCuadre(1350, 1400)).toBe("No cuadra: sobran $50.00 (se le ofrece como pago de más).");
    expect(textoCuadre(1350, Number.NaN)).toBeNull();
    expect(textoCuadre(1350, 0)).toBeNull();
  });

  it("el aviso tras la recarga dice lo que pasó: «Registrar el pago y compensar» no aprueba el pedido", () => {
    expect(avisoAprobacion("surtir", "SK-1001")).toBe("Aprobado SK-1001");
    expect(avisoAprobacion("registrar_y_compensar", "SK-1001")).toBe("Pago registrado y compensado SK-1001");
  });
});
