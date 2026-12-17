/**
 * B2 T8 · A/H5 (T&C 5.3 y 5.4; checkout §4.1): con contra entrega la tienda
 * coordina la entrega por WhatsApp, así que pide un teléfono de México de 10
 * dígitos. `telefonoMx` acepta los formatos con los que la clienta lo escribe
 * (espacios, guiones, +52 o 521) y lo deja en 10 dígitos; si no alcanza, null.
 */
import { describe, expect, it } from "vitest";
import { telefonoMx } from "@/lib/validacion";

describe("B2 T8 · telefonoMx", () => {
  it("10 dígitos con espacios o guiones → los 10 dígitos", () => {
    expect(telefonoMx("744 123 4567")).toBe("7441234567");
    expect(telefonoMx("744-123-4567")).toBe("7441234567");
    expect(telefonoMx("(744) 123 4567")).toBe("7441234567");
  });

  it("con lada de país +52 o 521 → los 10 dígitos", () => {
    expect(telefonoMx("+52 744 123 4567")).toBe("7441234567");
    expect(telefonoMx("521 744 123 4567")).toBe("7441234567");
    expect(telefonoMx("+521 744 123 4567")).toBe("7441234567");
  });

  it("un número de 10 dígitos que empieza con 52 no pierde dígitos", () => {
    expect(telefonoMx("5212345678")).toBe("5212345678");
  });

  it("en México ningún número de 10 dígitos empieza con 0 o 1 → null (fix ronda 1)", () => {
    expect(telefonoMx("044 123 4567")).toBeNull();
    expect(telefonoMx("144 123 4567")).toBeNull();
    // Le falta un dígito: con «52» al frente parecería «1744123456», un WhatsApp equivocado.
    expect(telefonoMx("52 1 744 123 456")).toBeNull();
    expect(telefonoMx("+52 044 123 4567")).toBeNull();
  });

  it("incompleto, de más o vacío → null", () => {
    expect(telefonoMx("12345")).toBeNull();
    expect(telefonoMx("744")).toBeNull();
    expect(telefonoMx("74412345678")).toBeNull();
    expect(telefonoMx("")).toBeNull();
    expect(telefonoMx("   ")).toBeNull();
  });
});
