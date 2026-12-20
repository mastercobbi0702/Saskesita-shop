/**
 * 3k · El respaldo de archivos baja los dos buckets privados (spec pedido confiable §5,
 * «Huérfanos»). Corre el script real contra la Supabase LOCAL. Lo copia dentro de
 * saskesita/ para que encuentre @supabase/supabase-js en node_modules (en GitHub
 * Actions se instala en la raíz del repositorio).
 *
 * B7: baja solo lo de esta corrida (`PREFIJO`). Con el bucket completo fallaba a veces: otras
 * suites, en paralelo, borraban sus archivos entre que el script los listaba y los bajaba
 * («Object not found», salida 2; reproducido subiendo y borrando archivos mientras corría).
 */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin } from "../helpers/clientes";
import { credencialesPresentes, entorno, MARCA } from "../helpers/entorno";

const SASKESITA = fileURLToPath(new URL("../../", import.meta.url));
const SCRIPT = fileURLToPath(new URL("../../../scripts/respaldar-comprobantes.mjs", import.meta.url));
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PDF = Buffer.from("%PDF-1.4\n%prueba de respaldo\n");

describe.skipIf(!credencialesPresentes())("scripts/respaldar-comprobantes.mjs", () => {
  const rutas = { comprobantes: `${MARCA}/respaldo/c.png`, reembolsos: `${MARCA}/respaldo/r.pdf` };
  let trabajo = "";

  beforeAll(async () => {
    trabajo = mkdtempSync(join(SASKESITA, ".respaldo-prueba-"));
    const a = admin();
    const c = await a.storage.from("comprobantes").upload(rutas.comprobantes, PNG, { contentType: "image/png" });
    expect(c.error, c.error?.message).toBeNull();
    const r = await a.storage.from("reembolsos").upload(rutas.reembolsos, PDF, { contentType: "application/pdf" });
    expect(r.error, r.error?.message).toBeNull();
  }, 60_000);

  afterAll(async () => {
    const a = admin();
    await a.storage.from("comprobantes").remove([rutas.comprobantes]);
    await a.storage.from("reembolsos").remove([rutas.reembolsos]);
    if (trabajo) rmSync(trabajo, { recursive: true, force: true });
  }, 60_000);

  it("baja comprobantes y reembolsos, cada bucket en su carpeta", () => {
    const copia = join(trabajo, "respaldar.mjs");
    cpSync(SCRIPT, copia);
    const destino = join(trabajo, "salida");
    const salida = execFileSync(process.execPath, [copia], {
      env: {
        ...process.env,
        SUPABASE_URL: entorno.url,
        SUPABASE_SERVICE_ROLE_KEY: entorno.serviceKey,
        DESTINO: destino,
        PREFIJO: MARCA,
      },
      encoding: "utf8",
      timeout: 120_000,
    });
    expect(salida).toContain("'comprobantes'");
    expect(salida).toContain("'reembolsos'");
    expect(readFileSync(join(destino, "comprobantes", rutas.comprobantes))).toEqual(PNG);
    expect(existsSync(join(destino, "reembolsos", rutas.reembolsos))).toBe(true);
    // Solo lo de esta corrida: nada de lo que otras suites suben y borran en paralelo.
    expect(readdirSync(join(destino, "comprobantes"))).toEqual([MARCA]);
    expect(readdirSync(join(destino, "reembolsos"))).toEqual([MARCA]);
  }, 150_000);
});
