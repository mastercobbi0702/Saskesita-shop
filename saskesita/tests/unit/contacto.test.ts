/** `enlaceWhatsApp` con mensaje prellenado (spec §4: «Avísale a la tienda por WhatsApp»). */
import { describe, expect, it } from "vitest";
import { enlaceWhatsApp } from "@/lib/contacto";

describe("enlaceWhatsApp", () => {
  it("sin texto queda como antes y con el marcador del seed no arma enlace", () => {
    expect(enlaceWhatsApp("52 744 111 2233")).toBe("https://wa.me/527441112233");
    expect(enlaceWhatsApp("527440000000", "hola")).toBeNull();
  });

  it("con texto agrega el mensaje codificado", () => {
    expect(enlaceWhatsApp("527441112233", "Ya subí mi comprobante del pedido SK-01023")).toBe(
      "https://wa.me/527441112233?text=Ya%20sub%C3%AD%20mi%20comprobante%20del%20pedido%20SK-01023",
    );
  });
});
