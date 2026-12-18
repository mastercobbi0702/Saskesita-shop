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

  // B4 T13 (C/H15; T&C 10.2, Política 6.2): quien pide el código para mover dinero o cancelar tiene
  // el enlace del pedido. El rótulo es el del botón de «Mi pedido» (SeguridadEnlace.tsx).
  const SEGURIDAD =
    "Si tú no lo pediste, no compartas este código y avísanos: alguien tiene el enlace de tu pedido. " +
    "Entra a «Mi pedido» y toca «¿Compartiste este enlace? Genera uno nuevo».";

  it.each(["confirmar_compensacion", "cancelar_compra"] as const)(
    "%s lleva el aviso de seguridad del enlace, en el texto y en el HTML",
    (proposito) => {
      const c = correoCodigo({ proposito, numero: "SK-01023", codigo: "222333", monto: 500, clabeUltimos4: "1234" });
      expect(c.texto).toContain(SEGURIDAD);
      expect(c.html).toContain("Genera uno nuevo");
      expect(c.texto).not.toContain("ignora este correo");
    },
  );

  it("recuperar el enlace conserva su texto: sin el código nadie cambia nada", () => {
    const c = correoCodigo({ proposito: "recuperar_enlace", numero: "SK-01023", codigo: "123456" });
    expect(c.texto).not.toContain("alguien tiene el enlace de tu pedido");
    expect(c.texto).toContain("Si tú no lo pediste, ignora este correo: sin el código nadie puede hacer cambios en tu pedido.");
  });
});
