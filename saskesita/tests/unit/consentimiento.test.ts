/**
 * B6 T5 · Cambiar la decisión de cookies (E/P-08; Aviso §6 y §7): la página se
 * recarga solo cuando se retira un «Aceptar» que ya había cargado la medición.
 * La medición de Vercel no se puede descargar sin recargar; en los demás casos
 * basta con avisar a la medición con el evento `cookies-consent`.
 */
import { describe, expect, it } from "vitest";
import {
  debeRecargarAlCambiar,
  EVENTO_PREFERENCIAS,
} from "@/lib/cookies/consentimiento";

describe("Unit · debeRecargarAlCambiar", () => {
  it("recarga solo al pasar de «Aceptar» a «Solo esenciales»", () => {
    expect(debeRecargarAlCambiar("1", "esenciales")).toBe(true);
  });

  it("no recarga en la primera decisión (sin nada guardado)", () => {
    expect(debeRecargarAlCambiar(null, "1")).toBe(false);
    expect(debeRecargarAlCambiar(null, "esenciales")).toBe(false);
  });

  it("no recarga al aceptar después de «Solo esenciales»", () => {
    expect(debeRecargarAlCambiar("esenciales", "1")).toBe(false);
  });

  it("no recarga si la decisión no cambia", () => {
    expect(debeRecargarAlCambiar("1", "1")).toBe(false);
    expect(debeRecargarAlCambiar("esenciales", "esenciales")).toBe(false);
  });
});

describe("Unit · EVENTO_PREFERENCIAS", () => {
  it("es el evento que reabre el aviso de cookies", () => {
    expect(EVENTO_PREFERENCIAS).toBe("cookies-preferencias");
  });
});
