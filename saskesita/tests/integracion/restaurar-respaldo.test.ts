/**
 * Parte 3 · restauración probada en local (sola, con PRUEBA_RESTAURACION=1). Vuelca la pila de
 * trabajo como el respaldo diario vuelca producción, arma y sube el paquete a un depósito de la
 * misma pila (el «proyecto de respaldos»), lo baja y lo restaura en una Supabase DESECHABLE aparte
 * (scripts/respaldo/pila-temporal.sh: project_id saskesita-restaurar, puertos 54340–54349; nunca
 * 54321/54322/55321/55322 ni la pila de trabajo). Compara con la pila de trabajo y restaura los
 * archivos. Tarda varios minutos (levanta una pila y vuelca la base). Necesita Docker, psql y gpg.
 */
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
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
/** Tareas de pg_cron de prueba que baseConTareas agrega a una copia del respaldo (Enmienda R2). */
const CADA_SEGUNDO = `${MARCA}-cada-segundo`;
const PAUSADA = `${MARCA}-pausada`;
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

  /** Baja la pila temporal y la vuelve a levantar vacía, para otra restauración (≈ 10 s). */
  function pilaVacia() {
    const b = correr("bash", [S("respaldo/pila-temporal.sh"), "bajar", pila]);
    expect(b.status, b.stderr + b.stdout).toBe(0);
    const l = correr("bash", [S("respaldo/pila-temporal.sh"), "levantar", pila]);
    expect(l.status, l.stderr + l.stdout).toBe(0);
  }

  /**
   * Copia de base() con dos tareas de pg_cron de prueba en extras.sql, escritas como las escribe
   * consulta-extras.sql (Enmienda R2): CADA_SEGUNDO, activa, mete una fila en public.procesos_incidencias
   * cada segundo (como avisos-saskesita sin los secretos de Vault), y PAUSADA. El inventario se rehace con
   * «inventario.mjs armar» (anota la pausada en extras.cron_pausadas); `cambiar` lo toca ya armado.
   */
  function baseConTareas(nombre: string, cambiar?: (m: { tablas: Record<string, number> }) => void): string {
    const dir = join(trabajo, nombre);
    cpSync(base(), dir, { recursive: true });
    const original = JSON.parse(readFileSync(join(dir, "manifiesto.json"), "utf8"));
    writeFileSync(join(dir, "archivos.json"), JSON.stringify({ archivos: original.archivos }));
    appendFileSync(
      join(dir, "extras.sql"),
      [
        "",
        `select cron.schedule('${CADA_SEGUNDO}', '1 seconds', 'insert into public.procesos_incidencias (proceso, error, creado_en) values (''${CADA_SEGUNDO}'', ''CADA_SEGUNDO'', now())');`,
        `select cron.schedule('${PAUSADA}', '0 0 1 1 *', 'select 1');`,
        `select cron.alter_job(job_id := (select jobid from cron.job where jobname = '${PAUSADA}'), active := false);`,
        "",
      ].join("\n"),
    );
    const a = correr(process.execPath, [S("respaldo/inventario.mjs"), "armar", dir, NOMBRE]);
    expect(a.status, a.stderr).toBe(0);
    if (cambiar) {
      const m = JSON.parse(readFileSync(join(dir, "manifiesto.json"), "utf8"));
      cambiar(m);
      writeFileSync(join(dir, "manifiesto.json"), JSON.stringify(m));
    }
    return dir;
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

  it("restaura roles, esquema, extras y datos en la pila temporal y todo cuadra con el inventario", async () => {
    const invariantes = await consultar(DB_URL, readFileSync(join(SASKESITA, "supabase/snippets/invariantes_pedido_confiable.sql"), "utf8"));
    const porCodigo = new Map<string, number>();
    for (const f of invariantes) porCodigo.set(f.invariante, (porCodigo.get(f.invariante) ?? 0) + 1);
    const [fuente] = await consultar(DB_URL, "select public.version_esquema() as v, (select count(*)::int from cron.job) as jobs, (select count(*)::int from public.clientes) as clientas");

    const r = correr("bash", [S("respaldo/restaurar-base.sh"), base(), "--pausar-cron"], pilaEnv());
    // Con invariantes en la fuente (la semilla local trae dos I4), la restauración las trae iguales y sale con 5.
    expect(r.status, r.stdout + r.stderr).toBe(porCodigo.size ? 5 : 0);
    expect(r.stdout).toContain("Base restaurada en una sola transacción (roles, esquema, datos y extras).");
    expect(r.stdout).toContain(`version_esquema ${fuente.v}, igual al inventario.`);
    expect(r.stdout).toMatch(/^Filas por tabla: \d+ tablas y \d+ filas, iguales al inventario\.$/m);
    expect(r.stdout).toMatch(/^Extras: \d+ políticas y \d+ disparadores de auth y storage, iguales al inventario\.$/m);
    expect(r.stdout).toContain(`pg_cron: ${fuente.jobs} tareas restauradas, las mismas del inventario; 0 activas.`);
    // El aviso de Vault es solo para la restauración de verdad (sin --pausar-cron).
    expect(r.stdout).not.toContain("vault.create_secret");
    // Con --pausar-cron nada se vuelve a activar (Enmienda R2).
    expect(r.stdout).not.toContain("volví a activar");
    if (porCodigo.size) {
      const texto = [...porCodigo.entries()]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([k, n]) => `${k} ${n}`)
        .join("; ");
      expect(r.stdout).toContain(`Invariantes: ${texto}.`);
    } else {
      expect(r.stdout).toContain("Invariantes I1–I9: vacías.");
    }
    // trg_crear_cliente no corrió al cargar auth.users (replica): las mismas clientas que en la fuente.
    const [copia] = await consultar(DESTINO_URL, "select count(*)::int as clientas from public.clientes");
    expect(copia.clientas).toBe(fuente.clientas);
    const [ultimo] = await consultar(DB_URL, "select id::text as id, numero from public.pedidos order by creado_en desc, id desc limit 1");
    if (ultimo) {
      const [igual] = await consultar(DESTINO_URL, "select numero from public.pedidos where id = $1", [ultimo.id]);
      expect(igual.numero).toBe(ultimo.numero);
    }
    // Las políticas propias de storage.objects quedaron en el destino.
    const [pol] = await consultar(DESTINO_URL, "select count(*)::int as n from pg_policies where schemaname = 'storage' and policyname = 'comprobantes_select_propio'");
    expect(pol.n).toBe(1);
    // Las tareas de pg_cron volvieron idénticas (nombre, horario, comando, base y usuario), todas pausadas.
    const tareas = "select jobname, schedule, command, database, username from cron.job order by jobname";
    expect(await consultar(DESTINO_URL, tareas)).toEqual(await consultar(DB_URL, tareas));
    const [activas] = await consultar(DESTINO_URL, "select count(*)::int as n from cron.job where active");
    expect(activas.n).toBe(0);
    // De Vault no viaja ningún secreto (ni el de prueba).
    const [secretos] = await consultar(DESTINO_URL, "select count(*)::int as n from vault.secrets where name = $1", [VAULT.nombre]);
    expect(secretos.n).toBe(0);
  }, 900_000);

  it("se niega a restaurar encima de una base con datos", () => {
    const r = correr("bash", [S("respaldo/restaurar-base.sh"), base()], pilaEnv());
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/la base destino no está vacía \(public tiene \d+ tablas\)/);
  }, 120_000);

  it("si el destino no tiene una columna de auth que el respaldo llena, se detiene antes de tocar nada (salida 3)", () => {
    const raro = join(trabajo, "base-rara");
    cpSync(base(), raro, { recursive: true });
    appendFileSync(
      join(raro, "data.sql"),
      '\nCOPY "auth"."users" ("id", "columna_que_no_existe") FROM stdin;\n00000000-0000-0000-0000-000000000001\tx\n\\.\n',
    );
    const r = correr("bash", [S("respaldo/restaurar-base.sh"), raro], pilaEnv());
    expect(r.status).toBe(3);
    expect(r.stderr).toContain("RESTAURAR_COLUMNAS_FALTAN: auth.users(columna_que_no_existe)");
  }, 120_000);

  it("sin --pausar-cron, si la base no cuadra con el inventario, las tareas de pg_cron se quedan pausadas y lo dice (salida 4)", async () => {
    pilaVacia();
    const mala = baseConTareas("base-no-cuadra", (m) => {
      m.tablas["public.productos"] += 1;
    });
    const r = correr("bash", [S("respaldo/restaurar-base.sh"), mala], pilaEnv());
    expect(r.status, r.stdout + r.stderr).toBe(4);
    expect(r.stdout).toMatch(/^ {2}✗ public\.productos: inventario \d+, restaurada \d+$/m);
    expect(r.stdout).toMatch(/^pg_cron: \d+ tareas restauradas, las mismas del inventario; 0 activas\.$/m);
    expect(r.stdout).toContain("pg_cron: las tareas se quedan pausadas porque la base no cuadra con el inventario");
    expect(r.stdout).not.toContain("volví a activar");
    // Ninguna se activó: tampoco la de cada segundo, que no metió ninguna fila.
    await new Promise((listo) => setTimeout(listo, 3000));
    const [c] = await consultar(
      DESTINO_URL,
      "select (select count(*)::int from cron.job where active) as activas, (select count(*)::int from public.procesos_incidencias where proceso = $1) as filas",
      [CADA_SEGUNDO],
    );
    expect(c).toEqual({ activas: 0, filas: 0 });
  }, 900_000);

  it("sin --pausar-cron (restauración de verdad): compara con todas las tareas pausadas y luego vuelve a activar solo las que venían activas", async () => {
    pilaVacia();
    const conTareas = baseConTareas("base-con-tareas");
    const [fuente] = await consultar(DB_URL, "select count(*)::int as jobs, (count(*) filter (where active))::int as activas from cron.job");
    const r = correr("bash", [S("respaldo/restaurar-base.sh"), conTareas], pilaEnv());
    // Con invariantes en la fuente (la semilla local trae dos I4) sale con 5; nunca con 4: mientras se compara
    // ninguna tarea está activa, así la de cada segundo no mete filas en procesos_incidencias.
    expect([0, 5], r.stdout + r.stderr).toContain(r.status);
    const comparo = `pg_cron: ${fuente.jobs + 2} tareas restauradas, las mismas del inventario; 0 activas.`;
    const activo = `pg_cron: volví a activar ${fuente.activas + 1} tareas, las que el respaldo traía activas; ${fuente.jobs - fuente.activas + 1} siguen pausadas, como venían.`;
    expect(r.stdout).toContain(comparo);
    expect(r.stdout).toMatch(/^Filas por tabla: \d+ tablas y \d+ filas, iguales al inventario\.$/m);
    expect(r.stdout).toContain(activo);
    expect(r.stdout.indexOf(comparo)).toBeLessThan(r.stdout.indexOf(activo));
    expect(r.stdout.indexOf(activo)).toBeLessThan(r.stdout.indexOf("Vault: "));
    expect(r.stdout).toContain(`select vault.create_secret('<valor>', '${VAULT.nombre}');`);
    expect(r.stdout).not.toContain(VAULT.valor);
    // Las de la pila de trabajo vuelven idénticas, activas como estaban; las de prueba, como venían.
    const tareas = "select jobname, schedule, command, active from cron.job where jobname not in ($1, $2) order by jobname";
    expect(await consultar(DESTINO_URL, tareas, [CADA_SEGUNDO, PAUSADA])).toEqual(await consultar(DB_URL, tareas, [CADA_SEGUNDO, PAUSADA]));
    expect(
      await consultar(DESTINO_URL, "select jobname, active from cron.job where jobname in ($1, $2) order by jobname", [CADA_SEGUNDO, PAUSADA]),
    ).toEqual([
      { jobname: CADA_SEGUNDO, active: true },
      { jobname: PAUSADA, active: false },
    ]);
    // Ya activa, pg_cron la corre de verdad (tarda unos segundos en tomarla).
    let filas = 0;
    for (let i = 0; i < 30 && filas === 0; i++) {
      await new Promise((listo) => setTimeout(listo, 1000));
      [{ filas }] = await consultar(DESTINO_URL, "select count(*)::int as filas from public.procesos_incidencias where proceso = $1", [CADA_SEGUNDO]);
    }
    expect(filas).toBeGreaterThan(0);
  }, 900_000);

  it("la base restaurada trae las filas de storage.objects, pero todavía no el contenido", async () => {
    const env = pilaEnv();
    const [fila] = await consultar(DESTINO_URL, "select count(*)::int as n from storage.objects where bucket_id = 'comprobantes' and name = $1", [ARCHIVOS[0].ruta]);
    expect(fila.n).toBe(1);
    const objetivo = createClient(env.RESTAURAR_URL, env.RESTAURAR_KEY, { auth: { persistSession: false } });
    const { error } = await objetivo.storage.from("comprobantes").download(ARCHIVOS[0].ruta);
    expect(error).not.toBeNull();
  }, 60_000);

  it("restaurar sube cada archivo con upsert sobre su fila y lo lee de vuelta con su sha256", async () => {
    const env = pilaEnv();
    const r = correr(
      process.execPath,
      [js(), "restaurar", join(base(), "manifiesto.json")],
      { ...entornoRespaldo(), RESTAURAR_URL: env.RESTAURAR_URL, RESTAURAR_KEY: env.RESTAURAR_KEY },
      300_000,
    );
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe(
      `Archivos: 2 del inventario (2 contenidos distintos, ${PNG.length + PDF.length} bytes) restaurados; 2 leídos de vuelta con su sha256.`,
    );
    const objetivo = createClient(env.RESTAURAR_URL, env.RESTAURAR_KEY, { auth: { persistSession: false } });
    for (const f of ARCHIVOS) {
      const { data, error } = await objetivo.storage.from(f.dep).download(f.ruta);
      expect(error).toBeNull();
      expect(Buffer.from(await (data as Blob).arrayBuffer())).toEqual(f.buf);
    }
    // Cada archivo vuelve con su tipo (contentType: x.tipo); sin él, supabase-js lo subiría como text/plain.
    const tipos = await consultar(
      DESTINO_URL,
      "select bucket_id || '/' || name as clave, metadata->>'mimetype' as tipo from storage.objects where name = any($1) order by 1",
      [ARCHIVOS.map((f) => f.ruta)],
    );
    expect(tipos).toEqual(ARCHIVOS.map((f) => ({ clave: `${f.dep}/${f.ruta}`, tipo: f.tipo })).sort((a, b) => (a.clave < b.clave ? -1 : 1)));
    expect(r.stdout + r.stderr).not.toContain("/restaurar/");
  }, 300_000);

  it("restaurar se detiene si el destino no tiene el depósito o si el destino es el proyecto de respaldos", () => {
    const env = pilaEnv();
    const man = join(trabajo, "manifiesto-sin-deposito.json");
    writeFileSync(man, JSON.stringify({ formato: 1, tablas: {}, archivos: { "no-existe/x.png": { sha256: "f".repeat(64), bytes: 1, tipo: "image/png", huella: "" } } }));
    const sinDep = correr(process.execPath, [js(), "restaurar", man], { ...entornoRespaldo(), RESTAURAR_URL: env.RESTAURAR_URL, RESTAURAR_KEY: env.RESTAURAR_KEY });
    expect(sinDep.status).toBe(1);
    expect(sinDep.stderr).toContain("el depósito «no-existe» no existe en el destino: restaura primero la base");
    const alRespaldo = correr(process.execPath, [js(), "restaurar", man], { ...entornoRespaldo(), RESTAURAR_URL: entorno.url, RESTAURAR_KEY: entorno.serviceKey });
    expect(alRespaldo.status).toBe(1);
    expect(alRespaldo.stderr).toContain("el destino de la restauración es el proyecto de respaldos: ahí no se restaura");
  }, 120_000);

  it("restaurar no culpa a la base si la clave del destino no sirve: dice que no pudo revisar el depósito", () => {
    const env = pilaEnv();
    const mala = env.RESTAURAR_KEY.slice(0, -4) + (env.RESTAURAR_KEY.endsWith("AAAA") ? "BBBB" : "AAAA");
    const man = join(trabajo, "manifiesto-clave-mala.json");
    writeFileSync(man, JSON.stringify({ formato: 1, tablas: {}, archivos: { "comprobantes/x.png": { sha256: "f".repeat(64), bytes: 1, tipo: "image/png", huella: "" } } }));
    const r = correr(process.execPath, [js(), "restaurar", man], { ...entornoRespaldo(), RESTAURAR_URL: env.RESTAURAR_URL, RESTAURAR_KEY: mala });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("no pude revisar el depósito «comprobantes» del destino (");
    expect(r.stderr).not.toContain("restaura primero la base");
    expect(r.stderr).not.toContain(mala);
  }, 120_000);

  it("restaurar se detiene si un archivo del respaldo no coincide con su sha256 al descifrarlo, sin subir nada", async () => {
    const env = pilaEnv();
    const sha = "e".repeat(64);
    const ruta = `${MARCA}/restaurar/sha-que-no-cuadra.png`;
    const claro = join(trabajo, "sha-que-no-cuadra.bin");
    const cifrado = `${claro}.gpg`;
    writeFileSync(claro, Buffer.concat([PNG, Buffer.from("otro contenido")]));
    const g = correr(
      "bash",
      ["-c", 'printf "%s" "$FRASE" | gpg --batch --quiet --no-symkey-cache --pinentry-mode loopback --passphrase-fd 0 --symmetric --cipher-algo AES256 -o "$2" "$1"', "_", claro, cifrado],
      { FRASE },
    );
    expect(g.status, g.stderr).toBe(0);
    const { error: subir } = await admin().storage.from(DEP).upload(`archivos/${sha}.gpg`, readFileSync(cifrado), { contentType: "application/octet-stream", upsert: true });
    expect(subir, subir?.message).toBeNull();
    const man = join(trabajo, "manifiesto-sha-malo.json");
    writeFileSync(man, JSON.stringify({ formato: 1, tablas: {}, archivos: { [`comprobantes/${ruta}`]: { sha256: sha, bytes: 24, tipo: "image/png", huella: "" } } }));
    const r = correr(process.execPath, [js(), "restaurar", man], { ...entornoRespaldo(), RESTAURAR_URL: env.RESTAURAR_URL, RESTAURAR_KEY: env.RESTAURAR_KEY });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("un archivo del respaldo no coincide con su sha256 al descifrarlo");
    const [fila] = await consultar(DESTINO_URL, "select count(*)::int as n from storage.objects where name = $1", [ruta]);
    expect(fila.n).toBe(0);
  }, 120_000);
});
