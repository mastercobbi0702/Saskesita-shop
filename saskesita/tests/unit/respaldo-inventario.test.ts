/**
 * Parte 3 · inventario del respaldo diario (scripts/respaldo/inventario.mjs). Cuenta las filas de
 * cada COPY del volcado sin otra consulta a producción, lee version_esquema del esquema y nunca
 * imprime datos (los registros de GitHub son públicos).
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const INVENTARIO = fileURLToPath(new URL("../../../scripts/respaldo/inventario.mjs", import.meta.url));

const DATA = [
  "SET session_replication_role = replica;",
  "",
  "--",
  "-- Data for Name: users; Type: TABLE DATA; Schema: auth; Owner: supabase_auth_admin",
  "--",
  "",
  'COPY "auth"."users" ("instance_id", "id", "email") FROM stdin;',
  "\\N\t11111111-1111-1111-1111-111111111111\tana@saskesita.test",
  "\\N\t22222222-2222-2222-2222-222222222222\tbeto@saskesita.test",
  "\\.",
  "",
  'COPY "auth"."sessions" ("id", "user_id") FROM stdin;',
  "\\.",
  "",
  'COPY "public"."pedidos" ("id", "numero", "notas") FROM stdin;',
  "1\tSK-00001\tprimera línea\\nsegunda línea",
  "2\tSK-00002\t\\N",
  "3\tSK-00003\tdato-secreto-de-prueba",
  "\\.",
  "",
  'COPY "public"."notas" ("texto") FROM stdin;',
  'COPY "public"."falsa" ("id") FROM stdin;',
  "\\.",
  "",
  'COPY "public"."vacia" ("id") FROM stdin;',
  "\\.",
  "",
  'COPY "storage"."objects" ("id", "bucket_id", "name") FROM stdin;',
  "aaaaaaaa-0000-0000-0000-000000000001\tcomprobantes\tqa/ruta-secreta.png",
  "\\.",
  "",
  "RESET ALL;",
  "",
].join("\n");

const SCHEMA = [
  'CREATE OR REPLACE FUNCTION "public"."version_esquema"() RETURNS integer',
  '    LANGUAGE "sql" IMMUTABLE SECURITY DEFINER',
  "    SET \"search_path\" TO ''",
  "    AS $$ select 36 $$;",
  "",
].join("\n");

const EXTRAS = [
  "-- extras.sql",
  "drop policy if exists comprobantes_select_propio on storage.objects;",
  "create policy comprobantes_select_propio on storage.objects as permissive for select to authenticated using ((bucket_id = 'comprobantes'::text));",
  "drop trigger if exists trg_crear_cliente on auth.users;",
  "CREATE TRIGGER trg_crear_cliente AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.crear_cliente_para_usuario();",
  "select cron.schedule('vencer-anticipos-saskesita', '0 9 * * *', 'select public.vencer_anticipos_preventa();');",
  "select cron.schedule('resumen-retrasos-saskesita', '0 14 * * *', 'do $$ begin perform public.resumen_diario_tienda(); end $$;');",
  "select cron.alter_job(job_id := (select jobid from cron.job where jobname = 'resumen-retrasos-saskesita'), active := false);",
  "-- vault: saskesita_url_avisos",
  "-- vault: saskesita_cron_secret",
  "",
].join("\n");

const ARCHIVOS = {
  archivos: {
    "comprobantes/qa/ruta-secreta.png": { sha256: "a".repeat(64), bytes: 8, tipo: "image/png", huella: "e|8|t" },
  },
};

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "inventario-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Escribe la carpeta de un volcado (con reemplazos) y la devuelve. */
function carpeta(cambios: Record<string, string> = {}): string {
  const archivos: Record<string, string> = {
    "roles.sql": "-- roles\n",
    "schema.sql": SCHEMA,
    "data.sql": DATA,
    "extras.sql": EXTRAS,
    "archivos.json": JSON.stringify(ARCHIVOS),
    "ultima-migracion.txt": "0050\n",
    ...cambios,
  };
  for (const [n, t] of Object.entries(archivos)) writeFileSync(join(dir, n), t);
  return dir;
}

function correr(...args: string[]) {
  return spawnSync(process.execPath, [INVENTARIO, ...args], { encoding: "utf8" });
}

describe("Unit · inventario del respaldo (scripts/respaldo/inventario.mjs)", () => {
  it("armar cuenta las filas de cada COPY y no imprime datos", () => {
    const r = correr("armar", carpeta(), "2026-12-23-0800");
    expect(r.status, r.stderr).toBe(0);
    const m = JSON.parse(readFileSync(join(dir, "manifiesto.json"), "utf8"));
    expect(m.formato).toBe(1);
    expect(m.nombre).toBe("2026-12-23-0800");
    expect(m.fecha).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);
    expect(m.version_esquema).toBe(36);
    expect(m.ultima_migracion).toBe("0050");
    expect(m.tablas).toEqual({
      "auth.sessions": 0,
      "auth.users": 2,
      "public.notas": 1,
      "public.pedidos": 3,
      "public.vacia": 0,
      "storage.objects": 1,
    });
    expect(Object.keys(m.tablas)).toEqual(Object.keys(m.tablas).sort());
    expect(m.extras).toEqual({
      politicas: 1,
      disparadores: 1,
      cron: ["resumen-retrasos-saskesita", "vencer-anticipos-saskesita"],
      cron_pausadas: ["resumen-retrasos-saskesita"],
      vault: ["saskesita_cron_secret", "saskesita_url_avisos"],
    });
    expect(m.archivos).toEqual(ARCHIVOS.archivos);
    expect(m.bytes["data.sql"]).toBe(Buffer.byteLength(DATA));
    expect(r.stdout.trim()).toBe(
      "Inventario 2026-12-23-0800: 6 tablas y 7 filas; 1 políticas y 1 disparadores de auth y storage; " +
        "1 archivos (8 bytes); version_esquema 36; última migración 0050.",
    );
    for (const secreto of ["ana@saskesita.test", "dato-secreto-de-prueba", "ruta-secreta"]) {
      expect(r.stdout + r.stderr).not.toContain(secreto);
    }
  });

  it("un COPY sin «\\.» (volcado cortado) falla sin imprimir datos", () => {
    const cortado = DATA.slice(0, DATA.indexOf("2\tSK-00002"));
    const r = correr("armar", carpeta({ "data.sql": cortado }), "2026-12-23-0800");
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("el COPY de public.pedidos no termina (falta «\\.»): el volcado está cortado");
    expect(r.stderr).not.toContain("SK-00001");
  });

  it("sin version_esquema() o con un nombre que no es AAAA-MM-DD-HHMM, falla", () => {
    const sinVersion = correr("armar", carpeta({ "schema.sql": "-- nada\n" }), "2026-12-23-0800");
    expect(sinVersion.status).toBe(1);
    expect(sinVersion.stderr).toContain("no encontré public.version_esquema() en schema.sql");
    const malNombre = correr("armar", carpeta(), "ayer");
    expect(malNombre.status).toBe(1);
    expect(malNombre.stderr).toContain("el nombre «ayer» no es AAAA-MM-DD-HHMM");
  });

  it("filtrar quita solo los COPY sin filas", () => {
    carpeta();
    const r = correr("filtrar", join(dir, "data.sql"), join(dir, "filtrado.sql"));
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe("Datos: quité 2 bloques COPY vacíos (no traen filas).");
    const f = readFileSync(join(dir, "filtrado.sql"), "utf8");
    expect(f).not.toContain('COPY "auth"."sessions"');
    expect(f).not.toContain('COPY "public"."vacia"');
    expect(f).toContain('COPY "auth"."users"');
    expect(f).toContain('COPY "public"."notas"');
  });

  it("columnas revisa en el catálogo las columnas de auth y storage que traen filas", () => {
    carpeta();
    const r = correr("columnas", join(dir, "data.sql"));
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("RESTAURAR_COLUMNAS_FALTAN");
    expect(r.stdout).toContain("pg_catalog.pg_attribute");
    expect(r.stdout).toContain("('auth', 'users', 'email')");
    expect(r.stdout).toContain("('storage', 'objects', 'name')");
    expect(r.stdout).not.toContain("'pedidos'");
    expect(r.stdout).not.toContain("'sessions'");
    expect(r.stdout).not.toContain("ana@saskesita.test");
  });

  it("conteos y comparar: iguales sale 0; distintos o sin la tabla sale 4", () => {
    expect(correr("armar", carpeta(), "2026-12-23-0800").status).toBe(0);
    const man = join(dir, "manifiesto.json");
    const sql = correr("conteos", man);
    expect(sql.status, sql.stderr).toBe(0);
    expect(sql.stdout).toContain("select 'public.pedidos' as tabla");
    expect(sql.stdout).toContain(`to_regclass('"public"."pedidos"')`);
    expect(sql.stdout).toContain("union all");
    const iguales = "auth.sessions|-1\nauth.users|2\npublic.notas|1\npublic.pedidos|3\npublic.vacia|0\nstorage.objects|1\n";
    writeFileSync(join(dir, "c1.txt"), iguales);
    const ok = correr("comparar", man, join(dir, "c1.txt"));
    expect(ok.status, ok.stderr).toBe(0);
    expect(ok.stdout.trim()).toBe("Filas por tabla: 6 tablas y 7 filas, iguales al inventario.");
    writeFileSync(
      join(dir, "c2.txt"),
      iguales.replace("public.pedidos|3", "public.pedidos|2").replace("public.notas|1", "public.notas|-1"),
    );
    const mal = correr("comparar", man, join(dir, "c2.txt"));
    expect(mal.status).toBe(4);
    expect(mal.stdout).toContain("✗ public.pedidos: inventario 3, restaurada 2");
    expect(mal.stdout).toContain("✗ public.notas: inventario 1, restaurada sin la tabla");
  });

  it("campo imprime un valor del inventario y falla si no existe", () => {
    expect(correr("armar", carpeta(), "2026-12-23-0800").status).toBe(0);
    const man = join(dir, "manifiesto.json");
    expect(correr("campo", man, "version_esquema").stdout.trim()).toBe("36");
    expect(correr("campo", man, "extras.politicas").stdout.trim()).toBe("1");
    const no = correr("campo", man, "no.existe");
    expect(no.status).toBe(1);
    expect(no.stderr).toContain("el inventario no trae «no.existe»");
  });

  it("cron compara las tareas de pg_cron del destino por nombre: iguales sale 0; si falta o sobra una, 4", () => {
    expect(correr("armar", carpeta(), "2026-12-23-0800").status).toBe(0);
    const man = join(dir, "manifiesto.json");
    writeFileSync(join(dir, "t1.txt"), "resumen-retrasos-saskesita|f\nvencer-anticipos-saskesita|f\n");
    const ok = correr("cron", man, join(dir, "t1.txt"));
    expect(ok.status, ok.stderr).toBe(0);
    expect(ok.stdout.trim()).toBe("pg_cron: 2 tareas restauradas, las mismas del inventario; 0 activas.");
    writeFileSync(join(dir, "t2.txt"), "otra-tarea|t\nvencer-anticipos-saskesita|t\n");
    const mal = correr("cron", man, join(dir, "t2.txt"));
    expect(mal.status).toBe(4);
    expect(mal.stdout).toContain("pg_cron: las tareas no cuadran con el inventario (inventario 2, restauradas 2):");
    expect(mal.stdout).toContain("  ✗ falta la tarea resumen-retrasos-saskesita");
    expect(mal.stdout).toContain("  ✗ sobra la tarea otra-tarea");
    expect(mal.stderr).toContain("las tareas de pg_cron no cuadran con el inventario");
  });

  it("armar anota qué tareas de pg_cron venían pausadas, también con comillas o diagonales en el nombre", () => {
    // Así las cita format('%L') en consulta-extras.sql: dobla las comillas y, con diagonales invertidas, antepone E.
    const extras = [
      EXTRAS,
      "select cron.schedule('la ''rara''', '0 1 * * *', 'select 1;');",
      "select cron.alter_job(job_id := (select jobid from cron.job where jobname = 'la ''rara'''), active := false);",
      "select cron.schedule(E'con\\\\diagonal', '0 2 * * *', 'select 2;');",
      "select cron.alter_job(job_id := (select jobid from cron.job where jobname = E'con\\\\diagonal'), active := false);",
      "select cron.schedule('activa', '0 3 * * *', 'select 3;');",
      "",
    ].join("\n");
    const r = correr("armar", carpeta({ "extras.sql": extras }), "2026-12-23-0800");
    expect(r.status, r.stderr).toBe(0);
    const m = JSON.parse(readFileSync(join(dir, "manifiesto.json"), "utf8"));
    expect(m.extras.cron).toEqual(["activa", "con\\diagonal", "la 'rara'", "resumen-retrasos-saskesita", "vencer-anticipos-saskesita"]);
    expect(m.extras.cron_pausadas).toEqual(["con\\diagonal", "la 'rara'", "resumen-retrasos-saskesita"]);
  });

  it("activar vuelve a activar solo las tareas que el respaldo traía activas y revisa que queden así", () => {
    expect(correr("armar", carpeta(), "2026-12-23-0800").status).toBe(0);
    const man = join(dir, "manifiesto.json");
    const r = correr("activar", man);
    expect(r.status, r.stderr).toBe(0);
    const activas = "array['vencer-anticipos-saskesita']::text[]";
    expect(r.stdout).toContain(
      `perform cron.alter_job(j.jobid, active := true) from cron.job j where j.jobname = any (${activas});`,
    );
    expect(r.stdout).toContain(`where j.active is distinct from coalesce(j.jobname = any (${activas}), false)`);
    expect(r.stdout).toContain("raise exception 'RESTAURAR_CRON_ACTIVAS: ");
    expect(r.stdout).toContain(
      "'pg_cron: volví a activar %s tareas, las que el respaldo traía activas; %s siguen pausadas, como venían.'",
    );
    // La que venía pausada ni se nombra: se queda como la dejó el cierre de la transacción.
    expect(r.stdout).not.toContain("resumen-retrasos-saskesita");
    // Un inventario que no dice cuáles venían pausadas no activa nada (las tareas se quedan pausadas).
    const m = JSON.parse(readFileSync(man, "utf8"));
    delete m.extras.cron_pausadas;
    writeFileSync(man, JSON.stringify(m));
    const viejo = correr("activar", man);
    expect(viejo.status).toBe(1);
    expect(viejo.stdout).toBe("");
    expect(viejo.stderr).toContain("el inventario no dice qué tareas de pg_cron venían pausadas («extras.cron_pausadas»)");
    // Sin tareas en el respaldo no toca cron.job (en el destino podría ni existir).
    expect(correr("armar", carpeta({ "extras.sql": "-- sin extras\n" }), "2026-12-23-0800").status).toBe(0);
    const sin = correr("activar", man);
    expect(sin.status, sin.stderr).toBe(0);
    expect(sin.stdout.trim()).toBe("select 'pg_cron: el respaldo no trae tareas; no hay nada que volver a activar.';");
  });

  it("vault da el comando para crear a mano cada secreto y de dónde sale su valor, nunca el valor", () => {
    const extras = `${EXTRAS}-- vault: otro_secreto\n`;
    expect(correr("armar", carpeta({ "extras.sql": extras }), "2026-12-23-0800").status).toBe(0);
    const r = correr("vault", join(dir, "manifiesto.json"));
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("Vault: el respaldo trae solo los nombres de 3 secretos, nunca sus valores.");
    expect(r.stdout).toContain("  select vault.create_secret('<valor>', 'saskesita_cron_secret');");
    expect(r.stdout).toContain("<valor>: el mismo valor que CRON_SECRET en Vercel");
    expect(r.stdout).toContain("  select vault.create_secret('<valor>', 'saskesita_url_avisos');");
    expect(r.stdout).toContain("<valor>: la dirección de los avisos de la tienda web: https://<dominio de la tienda web>/api/avisos/procesar.");
    expect(r.stdout).toContain("  select vault.create_secret('<valor>', 'otro_secreto');");
    expect(r.stdout).toContain("<valor>: no sé de dónde sale: pregúntale a Claude antes de crearlo.");
    expect(correr("armar", carpeta({ "extras.sql": "-- sin extras\n" }), "2026-12-23-0800").status).toBe(0);
    expect(correr("vault", join(dir, "manifiesto.json")).stdout.trim()).toBe(
      "Vault: el inventario no anota secretos de Vault; no hay que crear ninguno.",
    );
  });
});
