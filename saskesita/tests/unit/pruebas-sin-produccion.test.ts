/**
 * B7 T1: las pruebas nunca apuntan a producción. rendimiento.dinero.spec.ts sembraba una foto con
 * la URL del Storage de producción; el optimizador de imágenes del servidor local salía a pedirla
 * allá (y respondía 400 porque no existe). En el CI nocturno, con internet, cada corrida le pegaba
 * a producción. Las fotos de prueba salen de `public/` o del Storage de la pila local.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const TESTS = fileURLToPath(new URL("..", import.meta.url));
// El proyecto de Supabase de producción (src/proxy.ts lo nombra para la CSP). El dominio de la
// tienda sí aparece en las pruebas, como texto esperado de los enlaces de los correos.
const PROYECTO_PRODUCCION = /hnhregqfoosabkworvgt/;

function archivos(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name === ".auth" || e.name === "unit") return [];
    const ruta = join(dir, e.name);
    return e.isDirectory() ? archivos(ruta) : /\.(ts|mjs)$/.test(e.name) ? [ruta] : [];
  });
}

describe("Unit · las pruebas no apuntan a producción", () => {
  it("ninguna spec, prueba de BD o ayudante lleva la URL del Supabase de producción", () => {
    const conProduccion = archivos(TESTS).filter((f) =>
      PROYECTO_PRODUCCION.test(readFileSync(f, "utf8")),
    );
    expect(conProduccion.map((f) => f.slice(TESTS.length))).toEqual([]);
  });
});
