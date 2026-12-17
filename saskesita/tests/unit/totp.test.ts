/**
 * Generador de códigos TOTP de las pruebas de verificación en dos pasos (B1 T0).
 * Se comprueba con los vectores del RFC 6238 (HMAC-SHA1, pasos de 30 s); el
 * RFC da 8 dígitos y aquí se usan los 6 de la derecha, como la aplicación de
 * autenticación.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { codigoTotp, esperarVentanaNueva } from "../helpers/totp";

// "12345678901234567890" en base32: el secreto de los vectores del RFC 6238.
const SECRETO_RFC = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"; // gitleaks:allow

describe("codigoTotp", () => {
  it("da los códigos de los vectores del RFC 6238", () => {
    expect(codigoTotp(SECRETO_RFC, 59_000)).toBe("287082");
    expect(codigoTotp(SECRETO_RFC, 1_111_111_109_000)).toBe("081804");
    expect(codigoTotp(SECRETO_RFC, 1_111_111_111_000)).toBe("050471");
    expect(codigoTotp(SECRETO_RFC, 2_000_000_000_000)).toBe("279037");
  });

  it("acepta el secreto en minúsculas, con espacios o con relleno", () => {
    expect(codigoTotp(SECRETO_RFC.toLowerCase(), 59_000)).toBe("287082");
    expect(codigoTotp("GEZD GNBV GY3T QOJQ GEZD GNBV GY3T QOJQ", 59_000)).toBe(
      "287082",
    );
    expect(codigoTotp("GEZDGNBVGY3TQOJQ====", 59_000)).toBe(
      codigoTotp("GEZDGNBVGY3TQOJQ", 59_000),
    );
  });

  it("no cambia dentro de la misma ventana de 30 s", () => {
    expect(codigoTotp(SECRETO_RFC, 30_000)).toBe(
      codigoTotp(SECRETO_RFC, 59_999),
    );
    expect(codigoTotp(SECRETO_RFC, 59_999)).not.toBe(
      codigoTotp(SECRETO_RFC, 60_000),
    );
  });

  it("rechaza un secreto que no es base32", () => {
    expect(() => codigoTotp("NO-ES-BASE32!", 0)).toThrow();
  });
});

describe("esperarVentanaNueva", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("termina hasta que empieza la siguiente ventana de 30 s", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(29_000);
    let listo = false;
    const espera = esperarVentanaNueva().then(() => {
      listo = true;
    });

    await vi.advanceTimersByTimeAsync(900);
    expect(listo).toBe(false);

    await vi.advanceTimersByTimeAsync(1_000);
    await espera;
    expect(listo).toBe(true);
    expect(Math.floor(Date.now() / 30_000)).toBe(1);
  });
});
