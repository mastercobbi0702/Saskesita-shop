/**
 * Parte 3 · limpieza del proyecto de respaldos (respaldar-archivos.mjs limpiar): borra lo de más de
 * 90 días, nunca el respaldo más reciente, y solo los archivos que ya no pide ningún índice vigente.
 * Un depósito de la pila local (`respaldos-<MARCA>-l`) hace de proyecto de respaldos; los índices
 * se cifran con la frase de prueba y los nombres de archivo son sha256 inventados.
 */
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin } from "../helpers/clientes";
import { credencialesPresentes, entorno, MARCA } from "../helpers/entorno";

const SASKESITA = fileURLToPath(new URL("../../", import.meta.url));
const SCRIPT = fileURLToPath(new URL("../../../scripts/respaldar-archivos.mjs", import.meta.url));
const FRASE = "frase-de-prueba-no-es-secreta";
const PATH = `${dirname(process.execPath)}:/opt/homebrew/bin:/usr/local/bin:${process.env.PATH}`;
const DEP = `respaldos-${MARCA}-l`;
/** Un segundo depósito, sin ningún índice. */
const DEP2 = `respaldos-${MARCA}-l2`;
const [X, Y, Z, W, V] = ["a", "b", "c", "d", "e"].map((c) => c.repeat(64));

function cifrar(texto: string): Buffer {
  const r = spawnSync("gpg", ["--batch", "--quiet", "--no-symkey-cache", "--pinentry-mode", "loopback", "--passphrase", FRASE, "--symmetric", "--cipher-algo", "AES256", "-o", "-"], {
    input: texto,
    env: { ...process.env, PATH },
  });
  if (r.status !== 0) throw new Error(String(r.stderr));
  return r.stdout;
}

/** Un índice (manifiesto) que pide estos sha256. */
const indice = (...shas: string[]) =>
  cifrar(JSON.stringify({ formato: 1, tablas: {}, archivos: Object.fromEntries(shas.map((s, i) => [`comprobantes/q/${i}.png`, { sha256: s, bytes: 1, tipo: "image/png", huella: "" }])) }));

describe.skipIf(!credencialesPresentes())("respaldar-archivos.mjs limpiar (90 días)", () => {
  let trabajo = "";

  async function subir(ruta: string, buf: Buffer, dep = DEP) {
    const { error } = await admin().storage.from(dep).upload(ruta, buf, { contentType: "application/octet-stream", upsert: true });
    if (error) throw new Error(`${ruta}: ${error.message}`);
  }
  async function hay(carpeta: string, dep = DEP): Promise<string[]> {
    const { data, error } = await admin().storage.from(dep).list(carpeta, { limit: 1000 });
    if (error) throw new Error(error.message);
    return (data ?? []).filter((e) => e.id !== null).map((e) => e.name).sort();
  }
  function limpiar(ahora: string, dep = DEP) {
    return spawnSync(process.execPath, [join(trabajo, "respaldar-archivos.mjs"), "limpiar", "--dias", "90"], {
      env: { ...process.env, PATH, RESPALDO_URL: entorno.url, RESPALDO_KEY: entorno.serviceKey, RESPALDO_DEPOSITO: dep, BACKUP_PASS: FRASE, AHORA: ahora },
      encoding: "utf8",
      timeout: 120_000,
    });
  }

  beforeAll(async () => {
    trabajo = mkdtempSync(join(SASKESITA, ".respaldo-prueba-"));
    cpSync(SCRIPT, join(trabajo, "respaldar-archivos.mjs"));
    const { error } = await admin().storage.createBucket(DEP, { public: false });
    expect(error, error?.message).toBeNull();
    await subir("base/2026-09-01-0800.tar.gz.gpg", Buffer.from("paquete-viejo"));
    await subir("indices/2026-09-01-0800.json.gpg", indice(X, Y));
    await subir("base/2026-12-01-0800.tar.gz.gpg", Buffer.from("paquete-vigente"));
    await subir("indices/2026-12-01-0800.json.gpg", indice(Y, Z));
    for (const s of [X, Y, Z, W]) await subir(`archivos/${s}.gpg`, Buffer.from(`contenido-${s.slice(0, 1)}`));
  }, 120_000);

  afterAll(async () => {
    for (const d of [DEP, DEP2]) {
      await admin().storage.emptyBucket(d);
      await admin().storage.deleteBucket(d);
    }
    if (trabajo) rmSync(trabajo, { recursive: true, force: true });
  }, 60_000);

  it("borra lo de más de 90 días y los archivos que ya no pide ningún índice vigente", async () => {
    const r = limpiar("2026-12-23T12:00:00Z");
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toMatch(
      /^Limpieza: borré 1 paquetes y 1 índices de más de 90 días, y 2 archivos que ya no pide ningún índice\. Quedan 1 paquetes, 2 archivos y \d+ bytes\.$/m,
    );
    expect(await hay("base")).toEqual(["2026-12-01-0800.tar.gz.gpg"]);
    expect(await hay("indices")).toEqual(["2026-12-01-0800.json.gpg"]);
    expect(await hay("archivos")).toEqual([`${Y}.gpg`, `${Z}.gpg`]);
  }, 120_000);

  it("el respaldo más reciente nunca se borra, aunque tenga más de 90 días", async () => {
    const r = limpiar("2027-12-31T00:00:00Z");
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("Limpieza: borré 0 paquetes y 0 índices de más de 90 días, y 0 archivos");
    expect(await hay("base")).toEqual(["2026-12-01-0800.tar.gz.gpg"]);
    expect(await hay("archivos")).toEqual([`${Y}.gpg`, `${Z}.gpg`]);
  }, 120_000);

  it("si un índice vigente no se abre, no borra nada", async () => {
    await subir("base/2026-12-20-0800.tar.gz.gpg", Buffer.from("paquete-nuevo"));
    await subir("indices/2026-12-20-0800.json.gpg", Buffer.from("esto no está cifrado"));
    await subir(`archivos/${V}.gpg`, Buffer.from("contenido-e"));
    // Corte el 2026-12-10: el 2026-12-01 ya es viejo y el 2026-12-20 (el del índice roto) es el más
    // reciente. Ni el viejo se borra: primero se leen todos los índices vigentes.
    const r = limpiar("2027-03-10T12:00:00Z");
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("respaldar-archivos.mjs limpiar: gpg falló");
    expect(await hay("archivos")).toEqual([`${V}.gpg`, `${Y}.gpg`, `${Z}.gpg`].sort());
    expect(await hay("base")).toEqual(["2026-12-01-0800.tar.gz.gpg", "2026-12-20-0800.tar.gz.gpg"]);
    expect(await hay("indices")).toEqual(["2026-12-01-0800.json.gpg", "2026-12-20-0800.json.gpg"]);
  }, 120_000);

  it("si no queda ningún índice vigente, no borra ningún archivo", async () => {
    const { error } = await admin().storage.createBucket(DEP2, { public: false });
    expect(error, error?.message).toBeNull();
    await subir("base/2026-12-01-0800.tar.gz.gpg", Buffer.from("paquete-sin-indice"), DEP2);
    await subir(`archivos/${X}.gpg`, Buffer.from("contenido-a"), DEP2);
    const r = limpiar("2026-12-23T12:00:00Z", DEP2);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("Limpieza: borré 0 paquetes y 0 índices de más de 90 días, y 0 archivos");
    expect(await hay("archivos", DEP2)).toEqual([`${X}.gpg`]);
    expect(await hay("base", DEP2)).toEqual(["2026-12-01-0800.tar.gz.gpg"]);
  }, 120_000);
});
