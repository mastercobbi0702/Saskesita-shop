import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";
import {
  SIZES_REJILLA_4,
  SIZES_REJILLA_CATALOGO,
} from "@/components/tienda/rejillas";

/**
 * Imágenes (Sección 6 · E4).
 *  - 31 días de caché: las fotos se suben con nombre UUID y upsert:false.
 *  - 480 en deviceSizes: un celular DPR 3 pide 480w (tarjeta de 154 px) en vez
 *    de 640w. Va en deviceSizes porque imageSizes debe ser menor que el menor
 *    deviceSizes (guía de next/image).
 *  - Cada preset de `sizes` lleva un término « NNvw» precedido de espacio o al
 *    inicio, que es lo que `getWidths` de Next detecta para recortar el srcset.
 */
describe("Unit · configuración de imágenes", () => {
  it("cachea las imágenes optimizadas 31 días", () => {
    expect(nextConfig.images?.minimumCacheTTL).toBe(2_678_400);
  });

  it("incluye 480 como el ancho de dispositivo más chico", () => {
    expect(nextConfig.images?.deviceSizes).toEqual([
      480, 640, 750, 828, 1080, 1200, 1920, 2048, 3840,
    ]);
    expect(nextConfig.images?.imageSizes).toBeUndefined();
  });

  it.each([SIZES_REJILLA_4, SIZES_REJILLA_CATALOGO])(
    "el preset «%s» es detectable por getWidths y termina en la tarjeta del celular",
    (preset) => {
      expect(preset).toMatch(/(^|\s)(1?\d?\d)vw/);
      expect(preset.endsWith("calc(50vw - 41px)")).toBe(true);
    },
  );
});
