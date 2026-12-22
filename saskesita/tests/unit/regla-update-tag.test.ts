/**
 * B2 T13 (R10) · Guardiana de la caché: toda Server Action
 * (`src/lib/datos/acciones-*.ts`) invalida con `updateTag(tag)`, nunca con
 * `revalidateTag(tag, "max")`. En una acción, `"max"` sirve el contenido viejo
 * una vez más (se vende la última pieza y la ficha sigue a la venta hasta 60 s);
 * `updateTag` lo expira al momento (docs de Next 16: updateTag.md).
 * Los route handlers (`/api/cron/revalidar-config`) se quedan con
 * `revalidateTag(tag, { expire: 0 })`: `updateTag` solo vale en acciones.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const DATOS = fileURLToPath(new URL("../../src/lib/datos", import.meta.url));
const ACCIONES = readdirSync(DATOS)
  .filter((n) => /^acciones-.+\.ts$/.test(n))
  .map((n) => ({ nombre: n, texto: readFileSync(join(DATOS, n), "utf8") }));

describe("Unit · R10: las Server Actions invalidan con updateTag", () => {
  it("lee los archivos de acciones (también los de B3–B6 cuando lleguen)", () => {
    expect(ACCIONES.length).toBeGreaterThan(15);
    expect(ACCIONES.map((a) => a.nombre)).toEqual(
      expect.arrayContaining(["acciones-pedido.ts", "acciones-mi-pedido.ts", "acciones-productos.ts", "acciones-config.ts"]),
    );
  });

  it("ningún acciones-*.ts llama revalidateTag(", () => {
    const llamadas = ACCIONES.flatMap((a) =>
      a.texto
        .split("\n")
        .map((linea, i) => ({ linea, i }))
        .filter(({ linea }) => linea.includes("revalidateTag("))
        .map(({ linea, i }) => `${a.nombre}:${i + 1}: ${linea.trim()}`),
    );
    expect(llamadas).toEqual([]);
  });

  it("todas las acciones son \"use server\" (updateTag solo vale ahí)", () => {
    const sinUseServer = ACCIONES.filter((a) => !/^\s*["']use server["'];/.test(a.texto)).map((a) => a.nombre);
    expect(sinUseServer).toEqual([]);
  });
});
