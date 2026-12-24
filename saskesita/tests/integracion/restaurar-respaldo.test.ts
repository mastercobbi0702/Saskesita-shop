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
import { credencialesPresentes, entorno, MARCA } from "../helpers/entorno";
import { DB_URL } from "../helpers/limpieza";

const RAIZ = fileURLToPath(new URL("../../../", import.meta.url));
const SASKESITA = fileURLToPath(new URL("../../", import.meta.url));
const S = (r: string) => join(RAIZ, "scripts", r);
const PATH = `${dirname(process.execPath)}:/opt/homebrew/opt/libpq/bin:/opt/homebrew/bin:/usr/local/bin:${process.env.PATH}`;
const DESTINO_URL = "postgresql://postgres:postgres@127.0.0.1:54342/postgres";
const DEP = `respaldos-${MARCA}-r`;
const FRASE = "frase-de-prueba-no-es-secreta";
const NOMBRE = "2026-12-23-0800";
/** Un secreto de Vault de prueba: el respaldo lleva su NOMBRE y nunca su valor. */
const VAULT = { nombre: `${MARCA}_vault`, valor: "valor-de-prueba-no-es-secreto" };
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
  const volcado = () => join(trabajo, "volcado");
  const base = () => join(trabajo, "base");
  const entornoRespaldo = () => ({
    ORIGEN_URL: entorno.url,
    ORIGEN_KEY: entorno.serviceKey,
    RESPALDO_URL: entorno.url,
    RESPALDO_KEY: entorno.serviceKey,
    RESPALDO_DEPOSITO: DEP,
    BACKUP_PASS: FRASE,
    PREFIJO: MARCA,
  });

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
    await consultar(DB_URL, "delete from vault.secrets where name = $1", [VAULT.nombre]);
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

  it("vuelca la pila de trabajo: los datos traen storage.objects; extras.sql, las tareas de pg_cron y solo el nombre de Vault", async () => {
    await consultar(DB_URL, "select vault.create_secret($1, $2)", [VAULT.valor, VAULT.nombre]);
    const r = correr("bash", [S("respaldo/volcar-base.sh"), volcado()], { DB_URL });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toMatch(
      /^Volcado: roles \d+ bytes, esquema \d+ bytes, datos \d+ bytes; extras: \d+ políticas y \d+ disparadores de auth y storage, \d+ tareas de pg_cron y \d+ nombres de Vault; última migración \d{4}\.$/m,
    );
    const data = readFileSync(join(volcado(), "data.sql"), "utf8");
    for (const t of ['"storage"."objects"', '"storage"."buckets"', '"auth"."users"', '"public"."pedidos"']) {
      expect(data).toContain(`COPY ${t} (`);
    }
    // Las filas de storage.objects SÍ viajan en data.sql (los archivos no: van aparte).
    expect(data).toContain(ARCHIVOS[0].ruta);
    // pg_dump con --schema '*' no vuelca las tablas de configuración de las extensiones (cron.job,
    // vault.secrets); igual se excluyen a mano, con las bitácoras y la cola de pg_net.
    for (const t of [
      '"cron"."job"',
      '"cron"."job_run_details"',
      '"net"."http_request_queue"',
      '"net"."_http_response"',
      '"vault"."secrets"',
      '"storage"."buckets_vectors"',
      '"storage"."vector_indexes"',
    ]) {
      expect(data).not.toContain(`COPY ${t} (`);
    }
    const extras = readFileSync(join(volcado(), "extras.sql"), "utf8");
    expect(extras).toContain("create policy comprobantes_select_propio on storage.objects ");
    expect(extras).toMatch(
      /^CREATE TRIGGER trg_crear_cliente AFTER INSERT ON auth\.users FOR EACH ROW EXECUTE FUNCTION public\.crear_cliente_para_usuario\(\);$/m,
    );
    // Cada tarea de pg_cron, lista para recrearse con cron.schedule (textos citados con format('%L')).
    const tareas = await consultar(DB_URL, "select format('select cron.schedule(%L, %L, %L);', jobname, schedule, command) as l from cron.job");
    expect(tareas.length).toBeGreaterThan(0);
    for (const t of tareas) expect(extras.split("\n")).toContain(t.l);
    expect(extras.match(/^select cron\.schedule\(/gm)).toHaveLength(tareas.length);
    // De Vault, solo el nombre, en un comentario que no se ejecuta; el valor no está en ningún archivo.
    expect(extras).toContain(`\n-- vault: ${VAULT.nombre}\n`);
    for (const f of ["roles.sql", "schema.sql", "data.sql", "extras.sql"]) {
      expect(readFileSync(join(volcado(), f), "utf8")).not.toContain(VAULT.valor);
    }
    const [m] = await consultar(DB_URL, "select max(version) as v from supabase_migrations.schema_migrations where version ~ '^[0-9]{4}$'");
    expect(readFileSync(join(volcado(), "ultima-migracion.txt"), "utf8").trim()).toBe(m.v);
    expect(r.stdout + r.stderr).not.toContain("postgres:postgres@");
  }, 900_000);

  it("arma el paquete con su inventario, lo sube cifrado y lo vuelve a bajar igual", async () => {
    const a = correr(process.execPath, [js(), "archivos", volcado()], entornoRespaldo(), 300_000);
    expect(a.status, a.stderr).toBe(0);
    expect(a.stdout).toContain("Archivos: 2 en el inventario; bajados 2, sin cambios 0; subidos al respaldo 2.");
    const p = correr("bash", [S("respaldo/armar-paquete.sh"), volcado(), NOMBRE], { BACKUP_PASS: FRASE });
    expect(p.status, p.stderr).toBe(0);
    const s = correr(process.execPath, [js(), "subir-base", volcado(), NOMBRE], entornoRespaldo());
    expect(s.status, s.stderr).toBe(0);
    const bajada = join(trabajo, "bajada");
    const b = correr(process.execPath, [js(), "bajar-base", "ultimo", bajada], entornoRespaldo());
    expect(b.status, b.stderr).toBe(0);
    expect(readFileSync(join(bajada, "paquete.tar.gz.gpg"))).toEqual(readFileSync(join(volcado(), "paquete.tar.gz.gpg")));
    mkdirSync(base(), { recursive: true });
    const abrir = correr(
      "bash",
      ["-c", 'printf "%s" "$FRASE" | gpg --batch --quiet --no-symkey-cache --pinentry-mode loopback --passphrase-fd 0 -d "$1" | tar xzf - -C "$2"', "_", join(bajada, "paquete.tar.gz.gpg"), base()],
      { FRASE },
    );
    expect(abrir.status, abrir.stderr).toBe(0);
    const m = JSON.parse(readFileSync(join(base(), "manifiesto.json"), "utf8"));
    const [f] = await consultar(
      DB_URL,
      `select (select count(*)::int from public.pedidos) as pedidos,
              (select count(*)::int from auth.users) as usuarios,
              (select count(*)::int from storage.objects where bucket_id <> $1) as objetos,
              (select coalesce(array_agg(jobname), '{}') from cron.job) as tareas,
              public.version_esquema() as version`,
      [DEP],
    );
    expect(m.tablas["public.pedidos"]).toBe(f.pedidos);
    expect(m.tablas["auth.users"]).toBe(f.usuarios);
    expect(m.tablas["storage.objects"]).toBe(f.objetos);
    // Las tareas de pg_cron y los nombres de Vault van en extras (el volcado de datos no trae cron.job).
    expect(m.tablas["cron.job"]).toBeUndefined();
    expect(m.extras.cron).toEqual([...f.tareas].sort());
    expect(m.extras.vault).toContain(VAULT.nombre);
    expect(m.version_esquema).toBe(f.version);
    expect(Object.keys(m.archivos).sort()).toEqual(ARCHIVOS.map((x) => `${x.dep}/${x.ruta}`).sort());
  }, 900_000);
});
