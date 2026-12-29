/**
 * B7 T1 (ronda 1): las specs que toman un candado de tests/helpers/candado.ts lo sueltan en un
 * `finally`. Si la limpieza del afterAll lanza antes de soltarlo, la conexión que lo tiene sigue
 * abierta hasta que muere el worker y la otra spec espera hasta 300 s.
 */
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const CARPETA = fileURLToPath(new URL("../", import.meta.url));
const CON_CANDADO = readdirSync(CARPETA)
  .filter((f) => f.endsWith(".spec.ts"))
  .map((f) => ({ f, texto: readFileSync(CARPETA + f, "utf8") }))
  .filter(({ texto }) => texto.includes("tomarCandado("));

describe("Unit · los candados de las E2E se sueltan aunque falle la limpieza", () => {
  it("hay specs con candado (portada y portada-panel)", () => {
    expect(CON_CANDADO.map(({ f }) => f)).toEqual(
      expect.arrayContaining(["portada.dinero.spec.ts", "portada-panel.dinero.spec.ts"]),
    );
  });

  it.each(CON_CANDADO.map(({ f, texto }) => [f, texto]))("%s suelta el candado en un finally", (_f, texto) => {
    const n = texto.match(/tomarCandado\(/g)!.length;
    expect(texto.match(/\}\s*finally\s*\{\s*await soltar\?\.\(\);?\s*\}/g)).toHaveLength(n);
    // Y solo ahí: nada de soltarlo además al final del try.
    expect(texto.match(/await soltar\?\.\(\)/g)).toHaveLength(n);
  });
});
