/**
 * Parte 3 · paquete de la base del respaldo diario (scripts/respaldo/armar-paquete.sh): inventario,
 * tar.gz, GPG AES256 con BACKUP_PASS, tope de 45 MiB y nada en claro al terminar.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = fileURLToPath(new URL("../../../scripts/respaldo/armar-paquete.sh", import.meta.url));
const FRASE = "frase-de-prueba-no-es-secreta";
const PATH = `${dirname(process.execPath)}:/opt/homebrew/bin:/usr/local/bin:${process.env.PATH}`;
const SCHEMA = 'CREATE OR REPLACE FUNCTION "public"."version_esquema"() RETURNS integer\n    AS $$ select 36 $$;\n';

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "paquete-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Una carpeta de volcado con `filas` renglones en public.relleno. */
function preparar(filas: number): string {
  const renglones = Array.from({ length: filas }, (_, i) => `${i}\tdato-de-prueba-${i}`);
  const data = ['COPY "public"."relleno" ("id", "texto") FROM stdin;', ...renglones, "\\.", ""].join("\n");
  writeFileSync(join(dir, "roles.sql"), "-- roles\n");
  writeFileSync(join(dir, "schema.sql"), SCHEMA);
  writeFileSync(join(dir, "extras.sql"), "-- sin extras\n");
  writeFileSync(join(dir, "data.sql"), data);
  writeFileSync(join(dir, "archivos.json"), JSON.stringify({ archivos: {} }));
  writeFileSync(join(dir, "ultima-migracion.txt"), "0050\n");
  return dir;
}

function correr(carpeta: string, nombre: string, extra: Record<string, string> = {}) {
  return spawnSync("bash", [SCRIPT, carpeta, nombre], {
    env: { ...process.env, PATH, BACKUP_PASS: FRASE, ...extra },
    encoding: "utf8",
  });
}

describe("Unit · paquete cifrado de la base (scripts/respaldo/armar-paquete.sh)", () => {
  it("arma, cifra y deja solo el paquete, el índice y el inventario", () => {
    const r = correr(preparar(150), "2026-12-23-0800");
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain(
      "Inventario 2026-12-23-0800: 1 tablas y 150 filas; 0 políticas y 0 disparadores de auth y storage; " +
        "0 archivos (0 bytes); version_esquema 36; última migración 0050.",
    );
    expect(r.stdout).toMatch(/^Paquete 2026-12-23-0800: \d+ bytes cifrados \(índice: \d+ bytes\)\.$/m);
    expect(readdirSync(dir).sort()).toEqual([
      "archivos.json",
      "manifiesto.json",
      "manifiesto.json.gpg",
      "paquete.tar.gz.gpg",
      "ultima-migracion.txt",
    ]);
    const abrir = spawnSync(
      "bash",
      ["-c", 'printf "%s" "$FRASE" | gpg --batch --quiet --no-symkey-cache --pinentry-mode loopback --passphrase-fd 0 -d "$1" | tar tzf - | sort', "_", join(dir, "paquete.tar.gz.gpg")],
      { env: { ...process.env, PATH, FRASE }, encoding: "utf8" },
    );
    expect(abrir.stdout.split("\n").filter(Boolean)).toEqual(["data.sql", "extras.sql", "manifiesto.json", "roles.sql", "schema.sql"]);
    expect(readFileSync(join(dir, "manifiesto.json.gpg")).includes("relleno")).toBe(false);
    expect(r.stdout + r.stderr).not.toContain("dato-de-prueba");
  });

  it("si data.sql pesa 2 KB o menos, falla y borra lo que había en claro", () => {
    const r = correr(preparar(5), "2026-12-23-0800");
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("armar-paquete: data.sql pesa 2 KB o menos: el respaldo no trae datos.");
    expect(readdirSync(dir)).not.toContain("data.sql");
    expect(readdirSync(dir)).not.toContain("paquete.tar.gz.gpg");
  });

  it("si el paquete pasa del tope, falla y no lo deja", () => {
    const r = correr(preparar(150), "2026-12-23-0800", { LIMITE_BYTES: "100" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("pasa del tope de 100 bytes");
    expect(r.stderr).toContain("Hay que partirlo: avísale a Claude.");
    expect(readdirSync(dir)).not.toContain("paquete.tar.gz.gpg");
    expect(readdirSync(dir)).not.toContain("paquete.tar.gz");
  });

  it("si LIMITE_BYTES no es un número de bytes, falla y no arma nada (no se salta el tope)", () => {
    for (const limite of ["45M", "-1", " "]) {
      const r = correr(preparar(150), "2026-12-23-0800", { LIMITE_BYTES: limite });
      expect(r.status, `«${limite}»`).toBe(1);
      expect(r.stderr).toContain("armar-paquete: LIMITE_BYTES no es un número de bytes.");
      expect(readdirSync(dir)).not.toContain("paquete.tar.gz.gpg");
      expect(readdirSync(dir).filter((f) => f.endsWith(".sql"))).toEqual([]);
    }
  });

  it("sin BACKUP_PASS o con una frase corta no arma nada", () => {
    const sin = correr(preparar(150), "2026-12-23-0800", { BACKUP_PASS: "" });
    expect(sin.status).toBe(1);
    expect(sin.stderr).toContain("falta BACKUP_PASS");
    const corta = correr(preparar(150), "2026-12-23-0800", { BACKUP_PASS: "corta" });
    expect(corta.status).toBe(1);
    expect(corta.stderr).toContain("BACKUP_PASS tiene menos de 12 caracteres.");
    expect(readdirSync(dir)).not.toContain("paquete.tar.gz.gpg");
  });

  it("si el inventario falla (nombre mal), no deja nada en claro", () => {
    const r = correr(preparar(150), "ayer");
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("el nombre «ayer» no es AAAA-MM-DD-HHMM");
    expect(readdirSync(dir).filter((f) => f.endsWith(".sql"))).toEqual([]);
  });
});
