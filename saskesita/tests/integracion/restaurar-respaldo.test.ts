/**
 * Parte 3 · restauración probada en local (sola, con PRUEBA_RESTAURACION=1). Vuelca la pila de
 * trabajo como el respaldo diario vuelca producción, arma y sube el paquete a un depósito de la
 * misma pila (el «proyecto de respaldos»), lo baja y lo restaura en una Supabase DESECHABLE aparte
 * (scripts/respaldo/pila-temporal.sh: project_id saskesita-restaurar, puertos 54340–54349; nunca
 * 54321/54322/55321/55322 ni la pila de trabajo). Compara con la pila de trabajo y restaura los
 * archivos. Tarda varios minutos (levanta una pila y vuelca la base). Necesita Docker, psql y gpg.
 */
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { DB_URL } from "../helpers/limpieza";

const RAIZ = fileURLToPath(new URL("../../../", import.meta.url));
const SASKESITA = fileURLToPath(new URL("../../", import.meta.url));
const S = (r: string) => join(RAIZ, "scripts", r);
const PATH = `${dirname(process.execPath)}:/opt/homebrew/opt/libpq/bin:/opt/homebrew/bin:/usr/local/bin:${process.env.PATH}`;
const DESTINO_URL = "postgresql://postgres:postgres@127.0.0.1:54342/postgres";
const DEP = `respaldos-${MARCA}-r`;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7]);
const PDF = Buffer.from("%PDF-1.4\n%restauración de prueba\n");
const ARCHIVOS = [
  { dep: "comprobantes", ruta: `${MARCA}/restaurar/c.png`, buf: PNG, tipo: "image/png" },
  { dep: "reembolsos", ruta: `${MARCA}/restaurar/r.pdf`, buf: PDF, tipo: "application/pdf" },
];
const conRestauracion = process.env.PRUEBA_RESTAURACION === "1" && credencialesPresentes();

function correr(cmd: string, args: string[], extra: Record<string, string> = {}, timeout = 900_000) {
  return spawnSync(cmd, args, { env: { ...process.env, PATH, ...extra }, encoding: "utf8", timeout });
}

async function consultar(url: string, sql: string, params: unknown[] = []) {
  const c = new Client({ connectionString: url });
  await c.connect();
  try {
    return (await c.query(sql, params)).rows;
  } finally {
    await c.end();
  }
}

describe.skipIf(!conRestauracion)("Restauración del respaldo en una Supabase local desechable", () => {
  let trabajo = ""; // dentro de saskesita/: ahí el script encuentra @supabase/supabase-js
  let pila = ""; // fuera del repositorio
  const js = () => join(trabajo, "respaldar-archivos.mjs");

  function pilaEnv(): Record<string, string> {
    return Object.fromEntries(
      readFileSync(join(pila, "pila.env"), "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
    );
  }

  beforeAll(async () => {
    trabajo = mkdtempSync(join(SASKESITA, ".respaldo-prueba-"));
    cpSync(S("respaldar-archivos.mjs"), js());
    for (const f of ARCHIVOS) {
      const { error } = await admin().storage.from(f.dep).upload(f.ruta, f.buf, { contentType: f.tipo, upsert: true });
      expect(error, error?.message).toBeNull();
    }
    pila = mkdtempSync(join(tmpdir(), "pila-restaurar-"));
    const r = correr("bash", [S("respaldo/pila-temporal.sh"), "levantar", pila]);
    expect(r.status, r.stderr + r.stdout).toBe(0);
  }, 900_000);

  afterAll(async () => {
    let bajar: ReturnType<typeof correr> | undefined;
    if (pila) {
      bajar = correr("bash", [S("respaldo/pila-temporal.sh"), "bajar", pila]);
      // La carpeta solo se borra si la pila bajó; si no, se queda (con su bajar.log) para bajarla a mano.
      if (bajar.status === 0) rmSync(pila, { recursive: true, force: true });
    }
    const a = admin();
    for (const f of ARCHIVOS) await a.storage.from(f.dep).remove([f.ruta]);
    await a.storage.emptyBucket(DEP);
    await a.storage.deleteBucket(DEP);
    if (trabajo) rmSync(trabajo, { recursive: true, force: true });
    expect(
      bajar?.status ?? 0,
      `no pude bajar la pila temporal; bájala con: bash scripts/respaldo/pila-temporal.sh bajar ${pila}\n${bajar?.stderr ?? ""}`,
    ).toBe(0);
  }, 300_000);

  it("la pila temporal queda en 54341/54342, vacía y con su propio project_id", async () => {
    const env = pilaEnv();
    expect(env.RESTAURAR_URL).toBe("http://127.0.0.1:54341");
    expect(env.PGPORT).toBe("54342");
    expect(readFileSync(join(pila, "supabase", "config.toml"), "utf8")).toContain('project_id = "saskesita-restaurar"');
    const [vacia] = await consultar(DESTINO_URL, "select count(*)::int as n from pg_catalog.pg_tables where schemaname = 'public'");
    expect(vacia.n).toBe(0);
    // La pila de trabajo sigue en su puerto, con sus tablas.
    expect(DB_URL).not.toContain(":54342/");
    const [deTrabajo] = await consultar(DB_URL, "select count(*)::int as n from pg_catalog.pg_tables where schemaname = 'public'");
    expect(deTrabajo.n).toBeGreaterThan(20);
  }, 60_000);

  it("no levanta otra encima y no baja una carpeta que no es de la pila temporal", () => {
    const otra = mkdtempSync(join(tmpdir(), "pila-otra-"));
    try {
      const r = correr("bash", [S("respaldo/pila-temporal.sh"), "levantar", otra]);
      expect(r.status).toBe(1);
      expect(r.stderr).toContain("el puerto 54341 ya está ocupado");
      mkdirSync(join(otra, "supabase"), { recursive: true });
      writeFileSync(join(otra, "supabase", "config.toml"), 'project_id = "saskesita"\n');
      const b = correr("bash", [S("respaldo/pila-temporal.sh"), "bajar", otra]);
      expect(b.status).toBe(1);
      expect(b.stderr).toContain("no es una pila temporal de restauración: no la bajo.");
    } finally {
      rmSync(otra, { recursive: true, force: true });
    }
  }, 60_000);
});
