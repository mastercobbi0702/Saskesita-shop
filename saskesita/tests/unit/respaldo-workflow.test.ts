/**
 * 3k · El workflow de respaldo guarda los archivos (comprobantes y reembolsos) en un
 * artefacto aparte, cifrado y con retención baja; la BD conserva 90 días
 * (spec pedido confiable §5; maestro §9, fase 0).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const YML = readFileSync(fileURLToPath(new URL("../../../.github/workflows/backup-db.yml", import.meta.url)), "utf8");
const SCRIPT = readFileSync(fileURLToPath(new URL("../../../scripts/respaldar-comprobantes.mjs", import.meta.url)), "utf8");

/** El texto de un paso del workflow, desde su `- name:` hasta el siguiente. */
function paso(nombre: string): string {
  const i = YML.indexOf(`- name: ${nombre}`);
  expect(i, `no existe el paso «${nombre}»`).toBeGreaterThan(-1);
  const j = YML.indexOf("- name:", i + 1);
  return YML.slice(i, j === -1 ? undefined : j);
}

describe("Unit · workflow de respaldo", () => {
  it("los archivos van en su propio artefacto con 7 días de retención", () => {
    const p = paso("Guardar los archivos");
    expect(p).toContain("comprobantes-*.tar.gz.gpg");
    expect(p).toMatch(/retention-days:\s*7\b/);
  });

  it("la BD conserva 90 días y su artefacto no lleva los archivos", () => {
    const p = paso("Guardar el respaldo de la BD");
    expect(p).toContain("backup-*.sql.gpg");
    expect(p).not.toContain("tar.gz");
    expect(p).toMatch(/retention-days:\s*90\b/);
  });

  it("la BD se sube antes de bajar los archivos (un archivo que falla no se lleva la BD)", () => {
    const bd = YML.indexOf("- name: Guardar el respaldo de la BD");
    const archivos = YML.indexOf("- name: Respaldar archivos");
    expect(bd).toBeGreaterThan(YML.indexOf("- name: Cifrar con GPG"));
    expect(bd).toBeLessThan(archivos);
  });

  it("el paso de archivos corre el script que respalda los dos buckets y cifra", () => {
    const p = paso("Respaldar archivos");
    expect(p).toContain("node scripts/respaldar-comprobantes.mjs");
    expect(p).toContain("gpg --batch --yes --symmetric");
    expect(SCRIPT).toMatch(/\["comprobantes",\s*"reembolsos"\]/);
  });
});
