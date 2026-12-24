/**
 * Parte 3 (cierre, tarea M) · lo que scripts/respaldo/restaurar-base.sh hace con sus argumentos y si
 * psql falla al leer las tareas de pg_cron. Se prueba con un `psql` falso en el PATH que contesta como
 * una base ya restaurada (sin tablas que contar) y anota cómo lo llamaron: no toca ninguna base real.
 * La restauración de verdad, contra la pila temporal, está en tests/integracion/restaurar-respaldo.test.ts.
 */
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = fileURLToPath(new URL("../../../scripts/respaldo/restaurar-base.sh", import.meta.url));
const USO = "restaurar-base: uso: restaurar-base.sh CARPETA [--pausar-cron]";
/** Contesta como un destino vacío ya restaurado; con FALLA_CRON=1, la consulta de si existe cron.job falla. */
const PSQL_FALSO = `#!/bin/bash
echo "$*" >>"$REGISTRO"
case "$*" in
  *"to_regclass('cron.job') is not null"*)
    if [ "\${FALLA_CRON:-}" = 1 ]; then echo "psql: error: el servidor cerró la conexión (prueba)" >&2; exit 2; fi
    echo t ;;
  *"pg_catalog.pg_tables"*) echo 0 ;;
  *"select public.version_esquema()"*) echo 0051 ;;
  *"from cron.job order by 1"*) echo "tarea-de-prueba|f" ;;
esac
exit 0
`;
const MANIFIESTO = {
  formato: 1,
  tablas: {},
  archivos: {},
  version_esquema: "0051",
  extras: { politicas: 0, disparadores: 0, cron: ["tarea-de-prueba"], cron_pausadas: [], vault: [] },
};

let dir = "";
const carpeta = () => join(dir, "base");
const registro = () => join(dir, "registro.txt");
const llamadas = () => (existsSync(registro()) ? readFileSync(registro(), "utf8") : "");

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "restaurar-base-"));
  mkdirSync(join(dir, "bin"));
  writeFileSync(join(dir, "bin", "psql"), PSQL_FALSO);
  chmodSync(join(dir, "bin", "psql"), 0o755);
  mkdirSync(carpeta());
  for (const f of ["roles.sql", "schema.sql", "extras.sql", "data.sql"]) writeFileSync(join(carpeta(), f), "");
  writeFileSync(join(carpeta(), "manifiesto.json"), JSON.stringify(MANIFIESTO));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function correr(args: string[], extra: Record<string, string> = {}) {
  return spawnSync("bash", [SCRIPT, ...args], {
    // Sin heredar el ambiente: ni PG* ni INVARIANTES de afuera.
    env: {
      NODE_ENV: "test",
      PATH: `${join(dir, "bin")}:${dirname(process.execPath)}:/usr/bin:/bin`,
      REGISTRO: registro(),
      PGHOST: "127.0.0.1",
      PGPORT: "1",
      ...extra,
    },
    encoding: "utf8",
  });
}

describe("Unit · restaurar-base.sh con un psql falso", () => {
  it("con el psql falso todo cuadra: la base de la prueba sirve", () => {
    const r = correr([carpeta(), "--pausar-cron"]);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toContain("pg_cron: 1 tareas restauradas, las mismas del inventario; 0 activas.");
    expect(r.stdout).toContain("Restauración de la base: todo cuadra con el inventario.");
  });

  it("rechaza un segundo argumento que no sea --pausar-cron, o uno de más, antes de tocar la base", () => {
    for (const args of [[carpeta(), "--pausar_cron"], [carpeta(), "--pausar-cron", "otro"], [carpeta(), "pausar"], []]) {
      const r = correr(args);
      expect(r.status, args.join(" ")).toBe(1);
      expect(r.stderr.trim()).toBe(USO);
      expect(r.stdout).toBe("");
    }
    expect(llamadas()).toBe("");
  });

  it.each([
    ["con --pausar-cron", ["--pausar-cron"]],
    ["sin --pausar-cron (restauración de verdad)", []],
  ])("si psql falla al ver si hay pg_cron (%s), sale con 1 y no vuelve a activar nada", (_caso, extra) => {
    const r = correr([carpeta(), ...extra], { FALLA_CRON: "1" });
    expect(r.status, r.stdout + r.stderr).toBe(1);
    expect(r.stdout).toContain("Base restaurada en una sola transacción (roles, esquema, datos y extras).");
    expect(r.stderr).toContain("psql: error: el servidor cerró la conexión (prueba)");
    expect(r.stderr).toContain("restaurar-base: no pude leer las tareas de pg_cron del destino.");
    // No es un «no cuadra» (4): nunca llegó a comparar las tareas.
    expect(r.stdout).not.toContain("✗ falta la tarea");
    expect(r.stdout).not.toContain("pg_cron: ");
    expect(llamadas()).not.toContain("activar.sql");
  });
});
