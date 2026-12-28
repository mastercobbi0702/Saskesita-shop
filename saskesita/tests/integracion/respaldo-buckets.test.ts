/**
 * 3k · El respaldo de archivos baja los dos buckets privados (spec pedido confiable §5,
 * «Huérfanos»). Corre el script real contra la Supabase LOCAL. Lo copia dentro de
 * saskesita/ para que encuentre @supabase/supabase-js en node_modules (en GitHub
 * Actions se instala en la raíz del repositorio).
 *
 * B7: baja solo lo de esta corrida (`PREFIJO`). Con el bucket completo fallaba a veces: otras
 * suites, en paralelo, borraban sus archivos entre que el script los listaba y los bajaba
 * («Object not found», salida 2; reproducido subiendo y borrando archivos mientras corría).
 * El camino sin PREFIJO (desde la raíz, el del respaldo real) tiene su propia prueba, que solo
 * acepta como falla un archivo que ya no existe.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";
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

  /** Copia el script dentro de saskesita/ (encuentra @supabase/supabase-js) y devuelve su ruta. */
  function copiaDelScript(): string {
    const copia = join(trabajo, "respaldar.mjs");
    if (!existsSync(copia)) cpSync(SCRIPT, copia);
    return copia;
  }

  /** ¿Sigue existiendo `ruta` en `bucket`? */
  async function existe(bucket: string, ruta: string): Promise<boolean> {
    const { data, error } = await admin()
      .storage.from(bucket)
      .list(dirname(ruta), { search: basename(ruta) });
    if (error) throw new Error(`list ${bucket}/${ruta}: ${error.message}`);
    return (data ?? []).some((e) => e.name === basename(ruta));
  }

  it("baja comprobantes y reembolsos, cada bucket en su carpeta", () => {
    const copia = copiaDelScript();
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

  it("sin PREFIJO baja cada bucket desde la raíz, como el respaldo real", async () => {
    const destino = join(trabajo, "salida-raiz");
    const r = spawnSync(process.execPath, [copiaDelScript()], {
      env: { ...process.env, SUPABASE_URL: entorno.url, SUPABASE_SERVICE_ROLE_KEY: entorno.serviceKey, DESTINO: destino },
      encoding: "utf8",
      timeout: 120_000,
    });
    // Otras suites suben y borran sus archivos en paralelo: uno borrado entre que el script lo
    // lista y lo baja sale con ✗ y salida 2. Es la única falla aceptada: ya no debe existir.
    const fallidos = [...r.stderr.matchAll(/✗ (comprobantes|reembolsos)\/(\S+): /g)].map(([, bucket, ruta]) => ({
      bucket,
      ruta,
    }));
    for (const f of fallidos) expect(await existe(f.bucket, f.ruta), `${f.bucket}/${f.ruta} existe y no bajó`).toBe(false);
    expect(r.status, r.stderr).toBe(fallidos.length ? 2 : 0);
    expect(r.stdout).toMatch(/Bucket 'comprobantes': bajados \d+\/\d+\./);
    expect(r.stdout).toMatch(/Bucket 'reembolsos': bajados \d+\/\d+\./);
    // Desde la raíz: la carpeta de esta corrida queda en DESTINO/<bucket>/<MARCA>/…
    expect(readFileSync(join(destino, "comprobantes", rutas.comprobantes))).toEqual(PNG);
    expect(readFileSync(join(destino, "reembolsos", rutas.reembolsos))).toEqual(PDF);
  }, 150_000);

  it("con BUCKETS baja los depósitos que se le piden (la cadena «mejoras del panel» pide los 4)", async () => {
    const a = admin();
    const extra = { devoluciones: `${MARCA}/respaldo/d.png`, productos: `${MARCA}/respaldo/p.png` };
    try {
      // Dentro del try: si falla la segunda subida, el finally borra también la primera.
      for (const [bucket, ruta] of Object.entries(extra)) {
        const r = await a.storage.from(bucket).upload(ruta, PNG, { contentType: "image/png", upsert: true });
        expect(r.error, r.error?.message).toBeNull();
      }
      const destino = join(trabajo, "salida-cuatro");
      const salida = execFileSync(process.execPath, [copiaDelScript()], {
        env: {
          ...process.env,
          SUPABASE_URL: entorno.url,
          SUPABASE_SERVICE_ROLE_KEY: entorno.serviceKey,
          DESTINO: destino,
          PREFIJO: MARCA,
          BUCKETS: "comprobantes, reembolsos,devoluciones,productos",
        },
        encoding: "utf8",
        timeout: 120_000,
      });
      expect(salida).toContain("Respaldando comprobantes, reembolsos, devoluciones y productos de ");
      for (const b of ["comprobantes", "reembolsos", "devoluciones", "productos"])
        expect(salida).toMatch(new RegExp(`Bucket '${b}': bajados (\\d+)/\\1\\.`));
      expect(readFileSync(join(destino, "comprobantes", rutas.comprobantes))).toEqual(PNG);
      expect(readFileSync(join(destino, "reembolsos", rutas.reembolsos))).toEqual(PDF);
      expect(readFileSync(join(destino, "devoluciones", extra.devoluciones))).toEqual(PNG);
      expect(readFileSync(join(destino, "productos", extra.productos))).toEqual(PNG);
    } finally {
      await a.storage.from("devoluciones").remove([extra.devoluciones]);
      await a.storage.from("productos").remove([extra.productos]);
    }
  }, 150_000);
});
