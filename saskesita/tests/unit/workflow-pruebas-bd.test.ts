/**
 * B7 T1 (decisión B7-D2): el CI nocturno (`.github/workflows/pruebas-bd.yml`) corre de
 * verdad toda la suite. Siembra las cuentas QA con contraseñas al azar en cada corrida
 * (sin secretos del repo: la pila es local y efímera), prepara las sesiones con el
 * proyecto setup, corre todos los proyectos de Playwright con la tienda apagada y otra
 * vez con la tienda encendida, y con `EXIGIR_SESION=1` falla en lugar de saltarse.
 *
 * Lee el YAML como texto, igual que `respaldo-workflow.test.ts`.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const leer = (ruta: string) => readFileSync(fileURLToPath(new URL(ruta, import.meta.url)), "utf8");
const YML = leer("../../../.github/workflows/pruebas-bd.yml");
const SIEMBRA = leer("../../scripts/sembrar-qa.mjs");
const CONFIG = leer("../../playwright.config.ts");

/** Solo las líneas que se ejecutan (sin comentarios). */
const ACTIVO = YML.split("\n")
  .filter((l) => !l.trimStart().startsWith("#"))
  .join("\n");

/** Los pasos del job, cada uno con su texto (`- name:` … hasta el siguiente). */
const PASOS = ACTIVO.split(/^\s*- name:/m).slice(1);

/** Índice del primer paso que cumple `patron`; falla si no hay ninguno. */
function paso(patron: RegExp): number {
  const i = PASOS.findIndex((p) => patron.test(p));
  expect(i, `ningún paso cumple ${patron}`).toBeGreaterThanOrEqual(0);
  return i;
}

/** Los nombres QA_* que lee scripts/sembrar-qa.mjs. */
const NOMBRES_QA = [...new Set(SIEMBRA.match(/\bQA_[A-Z_]+\b/g) ?? [])];

/** La variable de shell con la que el YAML escribe `nombre=` en $GITHUB_ENV. */
function variableDe(nombre: string): string {
  const m = ACTIVO.match(new RegExp(`${nombre}=\\$\\{?([A-Za-z_][A-Za-z0-9_]*)`));
  expect(m, `${nombre} no sale de una variable de la corrida`).not.toBeNull();
  return m![1];
}

describe("Unit · CI nocturno de verdad (pruebas-bd.yml)", () => {
  it("siembra las cuentas QA después de levantar la pila", () => {
    expect(paso(/node scripts\/sembrar-qa\.mjs/)).toBeGreaterThan(paso(/supabase start/));
  });

  it("escribe en $GITHUB_ENV, antes de sembrar, todos los nombres que lee el script", () => {
    expect(NOMBRES_QA).toEqual(
      expect.arrayContaining(["QA_CLIENTE_EMAIL", "QA_CLIENTE_PASSWORD", "QA_ADMIN_EMAIL", "QA_ADMIN_PASSWORD"]),
    );
    const cuentas = paso(/QA_ADMIN_PASSWORD=/);
    expect(PASOS[cuentas]).toContain('>> "$GITHUB_ENV"');
    for (const nombre of NOMBRES_QA) expect(PASOS[cuentas]).toContain(`${nombre}=`);
    expect(cuentas).toBeLessThan(paso(/node scripts\/sembrar-qa\.mjs/));
  });

  it("las contraseñas QA son al azar en cada corrida y van enmascaradas", () => {
    for (const nombre of NOMBRES_QA.filter((n) => n.endsWith("_PASSWORD"))) {
      const v = variableDe(nombre);
      expect(ACTIVO).toContain(`${v}="$(openssl rand -hex 16)"`);
      expect(ACTIVO).toContain(`::add-mask::$${v}`);
    }
  });

  it("CRON_SECRET se genera en la corrida y va enmascarado", () => {
    const v = variableDe("CRON_SECRET");
    expect(ACTIVO).toContain(`${v}="$(openssl rand -hex 24)"`);
    expect(ACTIVO).toContain(`::add-mask::$${v}`);
  });

  it("no usa ningún secreto del repositorio", () => {
    expect(ACTIVO).not.toContain("secrets.");
  });

  it("exige las sesiones y usa el build ya hecho en todo el job", () => {
    expect(ACTIVO).toMatch(/^\s+EXIGIR_SESION: "1"$/m);
    expect(ACTIVO).toMatch(/^\s+PW_YA_CONSTRUIDO: "1"$/m);
    expect(paso(/npm run test:db/)).toBeGreaterThan(paso(/node scripts\/sembrar-qa\.mjs/));
  });

  it("instala Chromium y WebKit (el proyecto movil es Safari de iPhone)", () => {
    expect(ACTIVO).toContain("npx playwright install --with-deps chromium webkit");
  });

  it("construye una sola vez, antes de Playwright", () => {
    expect(ACTIVO.match(/npm run build/g)).toHaveLength(1);
    expect(paso(/npm run build/)).toBeLessThan(paso(/playwright test/));
  });

  it("corre el proyecto setup antes que los demás", () => {
    const corridas = PASOS.filter((p) => /npx playwright test/.test(p));
    expect(corridas.length).toBe(3);
    expect(corridas[0]).toMatch(/npx playwright test --project[ =]setup\b/);
  });

  it("corre todos los proyectos con la tienda apagada y luego encendida con un solo worker", () => {
    const [, apagada, encendida] = PASOS.filter((p) => /npx playwright test/.test(p));
    expect(apagada).not.toMatch(/--project/);
    expect(apagada).not.toMatch(/TIENDA_ENCENDIDA|PRUEBA_ENCENDIDO/);
    expect(encendida).not.toMatch(/--project/);
    expect(encendida).toMatch(/^\s+TIENDA_ENCENDIDA: "1"$/m);
    expect(encendida).toMatch(/^\s+PRUEBA_ENCENDIDO: "1"$/m);
    expect(encendida).toMatch(/npx playwright test --workers[ =]1\b/);
  });

  it("tiene tiempo para las dos pasadas y sube el reporte si algo falla", () => {
    expect(ACTIVO).toMatch(/^\s+timeout-minutes: 150$/m);
    const reporte = paso(/upload-artifact/);
    expect(PASOS[reporte]).toContain("if: failure()");
    expect(PASOS[reporte]).toContain("saskesita/playwright-report");
  });
});

describe("Unit · playwright.config.ts con PW_YA_CONSTRUIDO", () => {
  it("con PW_YA_CONSTRUIDO=1 solo arranca el build ya hecho; si no, construye", () => {
    expect(CONFIG).toMatch(
      /process\.env\.PW_YA_CONSTRUIDO === "1"\s*\?\s*"npm run start"\s*:\s*"npm run build && npm run start"/,
    );
  });

  it("documenta EXIGIR_SESION y PW_YA_CONSTRUIDO en su cabecera", () => {
    const cabecera = CONFIG.slice(0, CONFIG.indexOf("export default"));
    expect(cabecera).toContain("EXIGIR_SESION=1");
    expect(cabecera).toContain("PW_YA_CONSTRUIDO=1");
  });
});

describe("Unit · sembrar-qa.mjs en el CI", () => {
  it("lee también las variables del entorno (el CI no tiene .env.local ni .env.test.local)", () => {
    expect(SIEMBRA).toMatch(/\{ \.\.\.process\.env, \.\.\.leerEnv\("\.env\.local"\) \}/);
    expect(SIEMBRA).toMatch(/\{ \.\.\.process\.env, \.\.\.leerEnv\("\.env\.test\.local"\) \}/);
  });
});
