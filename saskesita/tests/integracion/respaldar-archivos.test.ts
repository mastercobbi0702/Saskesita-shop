/**
 * Parte 3 · scripts/respaldar-archivos.mjs contra la Supabase LOCAL. Un depósito de la misma pila
 * (`respaldos-<MARCA>`) hace de «proyecto de respaldos». Solo lista lo de esta corrida
 * (PREFIJO = MARCA): otras suites suben y borran archivos en paralelo. Copia el script dentro de
 * saskesita/ para que encuentre @supabase/supabase-js.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin } from "../helpers/clientes";
import { credencialesPresentes, entorno, MARCA } from "../helpers/entorno";

const SASKESITA = fileURLToPath(new URL("../../", import.meta.url));
const SCRIPT = fileURLToPath(new URL("../../../scripts/respaldar-archivos.mjs", import.meta.url));
const FRASE = "frase-de-prueba-no-es-secreta";
const PATH = `${dirname(process.execPath)}:/opt/homebrew/bin:/usr/local/bin:${process.env.PATH}`;
const DEP = `respaldos-${MARCA}`;
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
const PDF = Buffer.from("%PDF-1.4\n%respaldo de prueba\n");
const WEBP = Buffer.from("RIFF0000WEBPVP8 prueba");
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 2, 3]);
const ORIGEN = [
  { dep: "comprobantes", ruta: `${MARCA}/respaldo/c.png`, buf: PNG, tipo: "image/png" },
  { dep: "reembolsos", ruta: `${MARCA}/respaldo/r.pdf`, buf: PDF, tipo: "application/pdf" },
  { dep: "devoluciones", ruta: `${MARCA}/respaldo/d.webp`, buf: WEBP, tipo: "image/webp" },
  { dep: "productos", ruta: `${MARCA}/respaldo/p1.jpg`, buf: JPG, tipo: "image/jpeg" },
  { dep: "productos", ruta: `${MARCA}/respaldo/p2.jpg`, buf: JPG, tipo: "image/jpeg" },
];

/** gpg con la frase de prueba (no es secreta: solo existe en estas pruebas). */
function gpg(args: string[], entrada: Buffer | string): Buffer {
  const r = spawnSync("gpg", ["--batch", "--quiet", "--no-symkey-cache", "--pinentry-mode", "loopback", "--passphrase", FRASE, ...args], {
    input: entrada,
    env: { ...process.env, PATH },
  });
  if (r.status !== 0) throw new Error(`gpg: ${String(r.stderr)}`);
  return r.stdout;
}
const descifrar = (b: Buffer) => gpg(["-d"], b);

describe.skipIf(!credencialesPresentes())("scripts/respaldar-archivos.mjs (archivos al proyecto de respaldos)", () => {
  let trabajo = "";

  function correr(args: string[], extra: Record<string, string> = {}) {
    return spawnSync(process.execPath, [join(trabajo, "respaldar-archivos.mjs"), ...args], {
      env: {
        ...process.env,
        PATH,
        ORIGEN_URL: entorno.url,
        ORIGEN_KEY: entorno.serviceKey,
        RESPALDO_URL: entorno.url,
        RESPALDO_KEY: entorno.serviceKey,
        RESPALDO_DEPOSITO: DEP,
        BACKUP_PASS: FRASE,
        PREFIJO: MARCA,
        ...extra,
      },
      encoding: "utf8",
      timeout: 120_000,
    });
  }

  /** Nombres que hay en una carpeta del depósito de respaldos. */
  async function enRespaldo(carpeta: string): Promise<string[]> {
    const { data, error } = await admin().storage.from(DEP).list(carpeta, { limit: 1000 });
    if (error) throw new Error(error.message);
    return (data ?? []).filter((e) => e.id !== null).map((e) => e.name).sort();
  }

  beforeAll(async () => {
    trabajo = mkdtempSync(join(SASKESITA, ".respaldo-prueba-"));
    cpSync(SCRIPT, join(trabajo, "respaldar-archivos.mjs"));
    const a = admin();
    for (const o of ORIGEN) {
      const { error } = await a.storage.from(o.dep).upload(o.ruta, o.buf, { contentType: o.tipo, upsert: true });
      expect(error, error?.message).toBeNull();
    }
  }, 60_000);

  afterAll(async () => {
    const a = admin();
    for (const o of ORIGEN) await a.storage.from(o.dep).remove([o.ruta]);
    for (const d of [DEP, `${DEP}-publico`]) {
      await a.storage.emptyBucket(d);
      await a.storage.deleteBucket(d);
    }
    if (trabajo) rmSync(trabajo, { recursive: true, force: true });
  }, 60_000);

  it("la primera corrida crea el depósito privado, sube cada contenido una vez y escribe el inventario", async () => {
    const salida = join(trabajo, "c1");
    const r = correr(["archivos", salida]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain(`Creé el depósito privado «${DEP}» en el proyecto de respaldos.`);
    expect(r.stdout).toContain("Depósito «productos»: 2 archivos,");
    expect(r.stdout).toContain("Archivos: 5 en el inventario; bajados 5, sin cambios 0; subidos al respaldo 4.");
    const inv = JSON.parse(readFileSync(join(salida, "archivos.json"), "utf8")).archivos;
    expect(Object.keys(inv).sort()).toEqual(ORIGEN.map((o) => `${o.dep}/${o.ruta}`).sort());
    for (const o of ORIGEN) {
      expect(inv[`${o.dep}/${o.ruta}`]).toMatchObject({ sha256: sha(o.buf), bytes: o.buf.length, tipo: o.tipo });
    }
    expect(await enRespaldo("archivos")).toEqual([...new Set(ORIGEN.map((o) => `${sha(o.buf)}.gpg`))].sort());
    const { data: dep } = await admin().storage.getBucket(DEP);
    expect(dep?.public).toBe(false);
    // Los registros de GitHub son públicos: ni rutas de archivos ni la URL del proyecto.
    expect(r.stdout + r.stderr).not.toContain("/respaldo/");
    expect(r.stdout + r.stderr).not.toContain(entorno.url);
  }, 150_000);

  it("cada .gpg se descifra igual al original y no trae el contenido en claro", async () => {
    for (const o of ORIGEN) {
      const { data, error } = await admin().storage.from(DEP).download(`archivos/${sha(o.buf)}.gpg`);
      expect(error).toBeNull();
      const cifrado = Buffer.from(await (data as Blob).arrayBuffer());
      expect(cifrado.includes(o.buf)).toBe(false);
      expect(descifrar(cifrado)).toEqual(o.buf);
    }
  }, 60_000);

  it("sin índice anterior vuelve a bajar todo, pero no sube lo que ya está", () => {
    const r = correr(["archivos", join(trabajo, "c2")]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("Archivos: 5 en el inventario; bajados 5, sin cambios 0; subidos al respaldo 0.");
    expect(r.stdout).not.toContain("Creé el depósito");
  }, 150_000);

  it("comprobar encuentra cada sha256 del inventario en archivos/ y avisa si falta uno", async () => {
    const inv = JSON.parse(readFileSync(join(trabajo, "c2", "archivos.json"), "utf8")).archivos;
    const man = join(trabajo, "manifiesto-prueba.json");
    writeFileSync(man, JSON.stringify({ formato: 1, tablas: {}, archivos: inv }));
    const ok = correr(["comprobar", man]);
    expect(ok.status, ok.stderr).toBe(0);
    expect(ok.stdout.trim()).toBe("Inventario: 5 archivos (4 contenidos distintos); en el respaldo: 4.");
    await admin().storage.from(DEP).remove([`archivos/${sha(PDF)}.gpg`]);
    const mal = correr(["comprobar", man]);
    expect(mal.status).toBe(1);
    expect(mal.stderr).toContain("faltan 1 archivos del inventario en archivos/ del respaldo");
    const otra = correr(["archivos", join(trabajo, "c3")]);
    expect(otra.status, otra.stderr).toBe(0);
    expect(otra.stdout).toContain("subidos al respaldo 1.");
    expect(correr(["comprobar", man]).status).toBe(0);
  }, 300_000);

  it("se niega a usar un depósito de respaldos público", async () => {
    await admin().storage.createBucket(`${DEP}-publico`, { public: true });
    const r = correr(["archivos", join(trabajo, "c4")], { RESPALDO_DEPOSITO: `${DEP}-publico` });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(`el depósito «${DEP}-publico» del proyecto de respaldos es público`);
  }, 60_000);

  it("sin BACKUP_PASS no baja nada", () => {
    const r = correr(["archivos", join(trabajo, "c5")], { BACKUP_PASS: "" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("faltan variables de entorno: BACKUP_PASS");
  });
});
