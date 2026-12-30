/**
 * Parte 3 · scripts/respaldar-archivos.mjs contra la Supabase LOCAL. Un depósito de la misma pila
 * (`respaldos-<MARCA>`) hace de «proyecto de respaldos». Solo lista lo de esta corrida
 * (PREFIJO = MARCA): otras suites suben y borran archivos en paralelo. Copia el script dentro de
 * saskesita/ para que encuentre @supabase/supabase-js.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
/** Una foto del chat (0053): bytes distintos de JPG, para que sea un contenido más en el respaldo. */
const JPG_CHAT = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 7, 7]);
const ORIGEN = [
  { dep: "comprobantes", ruta: `${MARCA}/respaldo/c.png`, buf: PNG, tipo: "image/png" },
  { dep: "reembolsos", ruta: `${MARCA}/respaldo/r.pdf`, buf: PDF, tipo: "application/pdf" },
  { dep: "devoluciones", ruta: `${MARCA}/respaldo/d.webp`, buf: WEBP, tipo: "image/webp" },
  { dep: "productos", ruta: `${MARCA}/respaldo/p1.jpg`, buf: JPG, tipo: "image/jpeg" },
  { dep: "productos", ruta: `${MARCA}/respaldo/p2.jpg`, buf: JPG, tipo: "image/jpeg" },
  { dep: "mensajes", ruta: `${MARCA}/respaldo/m.jpg`, buf: JPG_CHAT, tipo: "image/jpeg" },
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
const cifrar = (t: string) => gpg(["--symmetric", "--cipher-algo", "AES256", "-o", "-"], t);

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

  /** Depósitos que crea una sola prueba para no depender de las anteriores (se borran al final). */
  const propios: string[] = [];
  async function depositoPropio(sufijo: string): Promise<string> {
    const d = `${DEP}-${sufijo}`;
    const { error } = await admin().storage.createBucket(d, { public: false });
    expect(error, error?.message).toBeNull();
    propios.push(d);
    return d;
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
    for (const d of [DEP, `${DEP}-publico`, ...propios]) {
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
    expect(r.stdout).toContain("Depósito «mensajes»: 1 archivos,");
    expect(r.stdout).toContain("Archivos: 6 en el inventario; bajados 6, sin cambios 0; subidos al respaldo 5.");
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
    expect(r.stdout).toContain("Archivos: 6 en el inventario; bajados 6, sin cambios 0; subidos al respaldo 0.");
    expect(r.stdout).not.toContain("Creé el depósito");
  }, 150_000);

  it("comprobar encuentra cada sha256 del inventario en archivos/ y avisa si falta uno", async () => {
    const inv = JSON.parse(readFileSync(join(trabajo, "c2", "archivos.json"), "utf8")).archivos;
    const man = join(trabajo, "manifiesto-prueba.json");
    writeFileSync(man, JSON.stringify({ formato: 1, tablas: {}, archivos: inv }));
    const ok = correr(["comprobar", man]);
    expect(ok.status, ok.stderr).toBe(0);
    expect(ok.stdout.trim()).toBe("Inventario: 6 archivos (5 contenidos distintos); en el respaldo: 5.");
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

  it("subir-base sube paquete e índice cifrados y se niega a pisar uno que ya existe", async () => {
    const c = join(trabajo, "paquete");
    mkdirSync(c, { recursive: true });
    writeFileSync(join(c, "paquete.tar.gz.gpg"), Buffer.from("paquete-falso-cifrado"));
    const inv = JSON.parse(readFileSync(join(trabajo, "c3", "archivos.json"), "utf8")).archivos;
    writeFileSync(join(c, "manifiesto.json.gpg"), cifrar(JSON.stringify({ formato: 1, tablas: {}, archivos: inv })));
    const indice = readFileSync(join(c, "manifiesto.json.gpg")).length;
    const r = correr(["subir-base", c, "2026-12-22-0800"]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe(`Subí el paquete 2026-12-22-0800 (21 bytes) y su índice (${indice} bytes).`);
    expect(await enRespaldo("base")).toEqual(["2026-12-22-0800.tar.gz.gpg"]);
    expect(await enRespaldo("indices")).toEqual(["2026-12-22-0800.json.gpg"]);
    const otra = correr(["subir-base", c, "2026-12-22-0800"]);
    expect(otra.status).toBe(1);
    expect(otra.stderr).toContain("ya había un paquete 2026-12-22-0800 en el respaldo");
  }, 60_000);

  it("con el índice anterior solo baja lo cambiado", async () => {
    const r = correr(["archivos", join(trabajo, "c6")]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("Archivos: 6 en el inventario; bajados 0, sin cambios 6; subidos al respaldo 0.");
    const nuevo = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9]);
    const { error } = await admin().storage.from("comprobantes").upload(ORIGEN[0].ruta, nuevo, { contentType: "image/png", upsert: true });
    expect(error).toBeNull();
    const r2 = correr(["archivos", join(trabajo, "c7")]);
    expect(r2.status, r2.stderr).toBe(0);
    expect(r2.stdout).toContain("Archivos: 6 en el inventario; bajados 1, sin cambios 5; subidos al respaldo 1.");
    const inv = JSON.parse(readFileSync(join(trabajo, "c7", "archivos.json"), "utf8")).archivos;
    expect(inv[`comprobantes/${ORIGEN[0].ruta}`].sha256).toBe(sha(nuevo));
  }, 300_000);

  it("bajar-base: el último o uno por nombre, y falla si el último tiene más de 36 horas", () => {
    const c = join(trabajo, "paquete");
    writeFileSync(join(c, "paquete.tar.gz.gpg"), Buffer.from("otro-paquete-falso"));
    const s = correr(["subir-base", c, "2026-12-23-0800"]);
    expect(s.status, s.stderr).toBe(0);
    const b = join(trabajo, "bajada");
    const ok = correr(["bajar-base", "ultimo", b, "--max-horas", "36"], { AHORA: "2026-12-24T19:00:00Z" });
    expect(ok.status, ok.stderr).toBe(0);
    expect(ok.stdout.trim()).toBe("Paquete 2026-12-23-0800: 18 bytes, de hace 35.0 horas.");
    expect(readFileSync(join(b, "paquete.tar.gz.gpg"), "utf8")).toBe("otro-paquete-falso");
    expect(readFileSync(join(b, "nombre.txt"), "utf8")).toBe("2026-12-23-0800\n");
    const viejo = correr(["bajar-base", "ultimo", b, "--max-horas", "36"], { AHORA: "2026-12-24T21:00:00Z" });
    expect(viejo.status).toBe(1);
    expect(viejo.stderr).toContain("el respaldo más reciente (2026-12-23-0800) tiene 37.0 horas: más de 36");
    const porNombre = correr(["bajar-base", "2026-12-22-0800", b], { AHORA: "2026-12-24T21:00:00Z" });
    expect(porNombre.status, porNombre.stderr).toBe(0);
    expect(readFileSync(join(b, "paquete.tar.gz.gpg"), "utf8")).toBe("paquete-falso-cifrado");
    const no = correr(["bajar-base", "2026-01-01-0000", b]);
    expect(no.status).toBe(1);
    expect(no.stderr).toContain("no hay un paquete 2026-01-01-0000 en el respaldo");
  }, 120_000);

  it("pulso: una consulta mínima a la base del proyecto de respaldos", () => {
    const r = correr(["pulso"]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe("Pulso: el proyecto de respaldos respondió (cuenta como uso de su base).");
  });

  it("pulso: si el proyecto de respaldos no responde, sale con 1 y no muestra la clave", () => {
    const r = correr(["pulso"], { RESPALDO_KEY: "clave-que-no-sirve" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("respaldar-archivos.mjs pulso: el proyecto de respaldos no respondió (");
    expect(r.stdout).not.toContain("Pulso:");
    expect(r.stdout + r.stderr).not.toContain("clave-que-no-sirve");
  });

  it("bajar-base en un respaldo sin ningún paquete: lo dice y no baja nada", async () => {
    const dep = await depositoPropio("vacio");
    const b = join(trabajo, "bajada-vacia");
    const r = correr(["bajar-base", "ultimo", b], { RESPALDO_DEPOSITO: dep });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("el respaldo no tiene ningún paquete en base/");
    expect(existsSync(b)).toBe(false);
  }, 60_000);

  it("subir-base: si base/ ya tiene ese paquete aunque falte su índice, se niega y no lo pisa", async () => {
    const dep = await depositoPropio("pisar");
    const ya = Buffer.from("paquete-que-ya-estaba");
    const { error } = await admin().storage.from(dep).upload("base/2026-12-20-0800.tar.gz.gpg", ya);
    expect(error, error?.message).toBeNull();
    const c = join(trabajo, "paquete-pisar");
    mkdirSync(c, { recursive: true });
    writeFileSync(join(c, "paquete.tar.gz.gpg"), Buffer.from("paquete-nuevo"));
    writeFileSync(join(c, "manifiesto.json.gpg"), cifrar(JSON.stringify({ formato: 1, tablas: {}, archivos: {} })));
    const r = correr(["subir-base", c, "2026-12-20-0800"], { RESPALDO_DEPOSITO: dep });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("ya había un paquete 2026-12-20-0800 en el respaldo");
    const { data } = await admin().storage.from(dep).download("base/2026-12-20-0800.tar.gz.gpg");
    expect(Buffer.from(await (data as Blob).arrayBuffer())).toEqual(ya);
  }, 60_000);

  it("bajar-base con AHORA mal escrita falla en lugar de saltarse el tope de horas", async () => {
    const dep = await depositoPropio("ahora");
    const { error } = await admin().storage.from(dep).upload("base/2026-12-20-0800.tar.gz.gpg", Buffer.from("paquete"));
    expect(error, error?.message).toBeNull();
    const b = join(trabajo, "bajada-ahora");
    const r = correr(["bajar-base", "ultimo", b, "--max-horas", "36"], { RESPALDO_DEPOSITO: dep, AHORA: "ayer" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("respaldar-archivos.mjs bajar-base: AHORA no es una fecha (AAAA-MM-DDTHH:MM:SSZ)");
    expect(existsSync(b)).toBe(false);
  }, 60_000);
});
