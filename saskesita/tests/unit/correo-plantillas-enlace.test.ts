/**
 * 3h · Tarea 5: los correos viejos (los que siguen saliendo con la bandera
 * apagada) llevan a «Mi pedido» (`/pedido/<numero>`), no a la ruta vieja
 * `/confirmacion/<numero>`, y no prometen OXXO (decisión 9).
 *
 * Chat (0053, P5·T4; diseño 13.3, fila 19): `correoConfirmacionPedido` era código muerto (0463a2b quitó
 * su llamada) y pedía el comprobante por WhatsApp: se borró, con su caso de esta prueba.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { correoPagoConfirmado } from "@/lib/correo/plantillas";

describe("3h · enlaces de los correos viejos", () => {
  it("«pago confirmado» enlaza a Mi pedido", () => {
    const { html } = correoPagoConfirmado("SK-01023");
    expect(html).toContain("/pedido/SK-01023");
    expect(html).not.toContain("/confirmacion/");
    expect(html).not.toMatch(/oxxo/i);
  });
});

describe("13.3 fila 19 · sin correoConfirmacionPedido (0053, P5·T4)", () => {
  it("el módulo ya no la exporta", async () => {
    const modulo = await import("@/lib/correo/plantillas");
    expect(Object.keys(modulo)).not.toContain("correoConfirmacionPedido");
  });

  it("src/lib/correo/plantillas.ts no nombra WhatsApp", () => {
    const fuente = readFileSync(join(process.cwd(), "src", "lib", "correo", "plantillas.ts"), "utf8");
    expect(fuente).not.toMatch(/whatsapp/i);
  });
});
