/**
 * Guardia E9 «0 KB de adornos antes del LCP» (tests/adornos.publico.spec.ts) con la regla S20
 * de la fase 4: toda mascota visible al cargar se monta después de `load` (MascotaTrasCarga), así
 * no le compite la red a nada de la carga; si el LCP es una foto, tampoco a esa foto.
 *
 * B7 T1 (ronda 1): la guardia comparaba el inicio de la mascota con la hora del LCP, que es la
 * hora en que el navegador PRESENTA el cuadro. Con la Mac cargada esa presentación llega varios
 * cuadros después: el texto del estado vacío (404, catálogo sin resultados, carrito vacío) se
 * presentaba 5–20 ms después de que la mascota, ya montada tras `load`, se pedía. Un texto no
 * baja nada (las fuentes terminan antes de `load`), así que la mascota no le competía la red.
 * Los casos de abajo son mediciones reales de esas fallas.
 */
import { describe, expect, it } from "vitest";
import { adornosQueCompiten, type MedidaAdornos } from "../helpers/adornos";

const MASCOTA_404 = "http://localhost:3100/adornos/mascota/saskesita-02.v1.avif";
const MASCOTA_CATALOGO = "http://localhost:3100/adornos/mascota/saskesita-10.v1.avif";
const MASCOTA_FICHA = "http://localhost:3100/adornos/mascota/saskesita-04.v1.avif";
const FOTO = "http://localhost:3100/_next/image?url=%2Fproductos%2Fsakura.jpg&w=1080&q=75";

describe("Unit · adornosQueCompiten (E9 y S20)", () => {
  it("404: el texto del LCP se presenta después de pedir la mascota, pero ella llegó tras `load`", () => {
    const m: MedidaAdornos = {
      load: 93,
      lcp: 140,
      lcpUrl: "",
      lcpCarga: 0,
      adornos: [{ url: MASCOTA_404, inicio: 134, bytes: 5000 }],
    };
    expect(adornosQueCompiten(m)).toEqual([]);
  });

  it("catálogo sin resultados: el título llega por JS después de la mascota y no baja nada", () => {
    const m: MedidaAdornos = {
      load: 111,
      lcp: 352,
      lcpUrl: "",
      lcpCarga: 0,
      adornos: [{ url: MASCOTA_CATALOGO, inicio: 349, bytes: 5000 }],
    };
    expect(adornosQueCompiten(m)).toEqual([]);
  });

  it("un adorno pedido antes de `load` sí compite (una mascota sin MascotaTrasCarga)", () => {
    const antes = { url: MASCOTA_404, inicio: 40, bytes: 5000 };
    const m: MedidaAdornos = { load: 93, lcp: 140, lcpUrl: "", lcpCarga: 0, adornos: [antes] };
    expect(adornosQueCompiten(m)).toEqual([antes]);
  });

  it("si el LCP es una foto, un adorno pedido antes de que termine de bajar compite", () => {
    const antes = { url: MASCOTA_FICHA, inicio: 150, bytes: 5000 };
    const m: MedidaAdornos = { load: 120, lcp: 260, lcpUrl: FOTO, lcpCarga: 240, adornos: [antes] };
    expect(adornosQueCompiten(m)).toEqual([antes]);
  });

  it("si el LCP es una foto y el adorno se pide después de que bajó, no compite", () => {
    const m: MedidaAdornos = {
      load: 120,
      lcp: 260,
      lcpUrl: FOTO,
      lcpCarga: 240,
      adornos: [{ url: MASCOTA_FICHA, inicio: 245, bytes: 5000 }],
    };
    expect(adornosQueCompiten(m)).toEqual([]);
  });

  it("en un estado vacío la mascota puede ser el LCP: no compite consigo misma", () => {
    const m: MedidaAdornos = {
      load: 90,
      lcp: 300,
      lcpUrl: MASCOTA_404,
      lcpCarga: 290,
      adornos: [{ url: MASCOTA_404, inicio: 130, bytes: 5000 }],
    };
    expect(adornosQueCompiten(m)).toEqual([]);
  });
});
