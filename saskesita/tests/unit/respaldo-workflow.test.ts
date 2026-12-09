/**
 * El respaldo automático NO guarda datos ni archivos mientras el repositorio sea público.
 *
 * Decisión del 2026-12-08 (opción B de la Tarea 10): con el repo público, cualquiera con
 * cuenta de GitHub puede descargar los artefactos de Actions. Por eso el workflow vuelve a
 * la versión de `main` (solo esquema) y el respaldo con datos y archivos (#83 y 3k) queda
 * fuera hasta volver privado el repo. El respaldo con datos del Paso 0.1 del runbook de la
 * 0036 se hace a mano (Opción B), con `scripts/respaldar-comprobantes.mjs`.
 *
 * Para reactivarlo, ya con el repo privado: restaurar este archivo y
 * `.github/workflows/backup-db.yml` desde el commit f99085b.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const YML = readFileSync(fileURLToPath(new URL("../../../.github/workflows/backup-db.yml", import.meta.url)), "utf8");
const SCRIPT = readFileSync(fileURLToPath(new URL("../../../scripts/respaldar-comprobantes.mjs", import.meta.url)), "utf8");

/** Solo las líneas que se ejecutan (sin comentarios). */
const ACTIVO = YML.split("\n")
  .filter((l) => !l.trimStart().startsWith("#"))
  .join("\n");

describe("Unit · workflow de respaldo con el repo público", () => {
  it("no exporta datos ni roles: solo el esquema", () => {
    expect(ACTIVO).not.toContain("--data-only");
    expect(ACTIVO).not.toContain("--role-only");
    expect(ACTIVO).toContain("supabase db dump");
  });

  it("no baja ni publica los archivos de Storage", () => {
    expect(ACTIVO).not.toContain("respaldar-comprobantes");
    expect(ACTIVO).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(ACTIVO).not.toContain("comprobantes-");
  });

  it("el respaldo del esquema sigue cifrado y con 90 días", () => {
    expect(ACTIVO).toContain("gpg");
    expect(ACTIVO).toContain("backup-*.sql.gpg");
    expect(ACTIVO).toMatch(/retention-days:\s*90\b/);
  });

  it("el script del respaldo manual sigue cubriendo los dos buckets", () => {
    expect(SCRIPT).toMatch(/\["comprobantes",\s*"reembolsos"\]/);
  });
});
