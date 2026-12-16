/**
 * Sección 3 §6 · los emojis de interfaz (🚚 💬 🎟️ 🌸 🎀 …) se cambian por
 * iconos SVG en línea o se quitan. Se quedan los de marca: ♥ (y ✦ ♡ ✓ ✕, que
 * no son pictográficos). Alcance (S12): tienda pública, cuenta, checkout y
 * acceso; el panel (fase 6) y los correos no son parte.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAICES = [
  "src/app/(tienda)",
  "src/app/(auth)",
  "src/app/checkout",
  "src/app/error.tsx",
  "src/app/global-error.tsx",
  "src/app/not-found.tsx",
  "src/components/tienda",
  "src/components/pedido",
  "src/components/legal",
  "src/components/ui",
];
const PERMITIDOS = new Set(["♥", "©", "®", "™"]);

function archivos(raiz: string): string[] {
  const p = path.resolve(process.cwd(), raiz);
  if (!fs.existsSync(p)) return [];
  if (fs.statSync(p).isFile()) return [p];
  return fs
    .readdirSync(p, { recursive: true })
    .map(String)
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => path.join(p, f));
}

/** Un emoji en un comentario no se ve: se quitan los comentarios antes de buscar. */
function lineasSinComentarios(codigo: string): string[] {
  return codigo
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
    .split("\n")
    .map((l) => (/^\s*\/\//.test(l) ? "" : l));
}

describe("sin emojis de interfaz (Sección 3 §6)", () => {
  it("la tienda web usa iconos SVG, no emojis", () => {
    const hallados: string[] = [];
    for (const archivo of RAICES.flatMap(archivos))
      lineasSinComentarios(fs.readFileSync(archivo, "utf8")).forEach((linea, i) => {
        const emojis = [...linea].filter((c) => /\p{Extended_Pictographic}/u.test(c) && !PERMITIDOS.has(c));
        if (emojis.length) hallados.push(`${path.relative(process.cwd(), archivo)}:${i + 1} ${emojis.join("")}`);
      });
    expect(hallados).toEqual([]);
  });
});
