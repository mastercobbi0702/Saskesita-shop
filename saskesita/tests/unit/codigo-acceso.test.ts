/** Fase 3g · correo del código de 6 dígitos (sale directo con Resend, mapa §3.6). */
import { describe, expect, it } from "vitest";
import { correoCodigo } from "@/lib/correo/codigo-acceso";

describe("correoCodigo", () => {
  it("recuperar el enlace: asunto, código, vigencia y número", () => {
    const c = correoCodigo({ proposito: "recuperar_enlace", numero: "SK-01023", codigo: "123456" });
    expect(c.asunto).toBe("Tu código para ver tu pedido SK-01023");
    expect(c.texto).toContain("Tu código es: 123456");
    expect(c.texto).toContain("Vale 15 minutos");
    expect(c.html).toContain("123456");
  });

  it("confirmar un reembolso dice el monto y la CLABE terminada en…", () => {
    const c = correoCodigo({
      proposito: "confirmar_compensacion", numero: "SK-01023", codigo: "654321",
      monto: 1050, clabeUltimos4: "7890",
    });
    expect(c.texto).toContain("para enviar $1,050.00 a la CLABE terminada en 7890");
  });

  it("cancelar y escapar lo que viene de datos", () => {
    const c = correoCodigo({ proposito: "cancelar_compra", numero: "<b>SK</b>", codigo: "111111" });
    expect(c.asunto).toBe("Tu código para cancelar o devolver tu compra <b>SK</b>");
    expect(c.html).not.toContain("<b>SK</b>");
    expect(c.html).toContain("&lt;b&gt;SK&lt;/b&gt;");
    expect(c.texto).not.toMatch(/\bapp\b|crédito/i);
  });
});
