/**
 * B3-bis T19 (d) · Configuración, «Plazos»: la etiqueta de la espera dice lo que
 * hace el código. `plazos.sin_intentos_espera_horas` cuenta desde que vence el
 * plazo (`vence_en + 72 h`, 0047 §4), no desde el último rechazo; la tarjeta de
 * «Esperando pago» dice lo mismo («se cancela solo 72 h después de vencer»).
 */
import { describe, expect, it } from "vitest";
import { leerPlazos } from "@/app/panel/configuracion/_componentes/lectura-config";

describe("leerPlazos", () => {
  it("la espera sin intentos se cuenta desde que vence el plazo, no desde el último rechazo", () => {
    expect(leerPlazos({ sin_intentos_espera_horas: 72 })).toEqual([
      ["Espera después de vencer el plazo, cuando ya no le quedan intentos (horas)", "72"],
    ]);
  });
});
