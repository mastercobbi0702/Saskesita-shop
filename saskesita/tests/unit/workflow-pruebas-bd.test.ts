/**
 * B7 T1 (decisión B7-D2): el CI nocturno (`.github/workflows/pruebas-bd.yml`) corre de
 * verdad toda la suite. Siembra las cuentas QA con contraseñas al azar en cada corrida
 * (sin secretos del repo: la pila es local y efímera), prepara las sesiones con el
 * proyecto setup, corre todos los proyectos de Playwright con la tienda apagada y otra
 * vez con la tienda encendida, y con `EXIGIR_SESION=1` falla en lugar de saltarse.
 *
 * Lee el YAML como texto, igual que `respaldo-workflow.test.ts`.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
    // H4: también la auxiliar QA (tests/.auth/auxiliar.json), con su propia contraseña al azar.
    expect(NOMBRES_QA).toEqual(
      expect.arrayContaining([
        "QA_CLIENTE_EMAIL",
        "QA_CLIENTE_PASSWORD",
        "QA_ADMIN_EMAIL",
        "QA_ADMIN_PASSWORD",
        "QA_AUXILIAR_EMAIL",
        "QA_AUXILIAR_PASSWORD",
      ]),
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

  it("la pasada encendida lleva RESEND_API_KEY vacía (no basta con que falte)", () => {
    // postventa-correos y cancelar-solo-preventa se saltan si no viene vacía: `!== ""`.
    const [, , encendida] = PASOS.filter((p) => /npx playwright test/.test(p));
    expect(encendida).toMatch(/run: RESEND_API_KEY= npx playwright test\b/);
  });

  it("ninguna corrida de Playwright reintenta: una prueba inestable deja la corrida en rojo", () => {
    const corridas = PASOS.filter((p) => /npx playwright test/.test(p));
    for (const corrida of corridas) expect(corrida).toMatch(/npx playwright test\b.*--retries[ =]0\b/);
  });

  it("pausa los procesos de pg_cron de la pila antes de las pruebas, sin desactivar los jobs", () => {
    // El encendido exige los jobs activos (compuerta «jobs activos»): se apaga solo el lanzador.
    const proyecto = leer("../../supabase/config.toml").match(/^project_id = "([^"]+)"/m)?.[1];
    expect(proyecto, "project_id de supabase/config.toml").toBeTruthy();
    const pausa = paso(/cron\.launch_active_jobs = off/);
    expect(PASOS[pausa]).toContain(`docker exec supabase_db_${proyecto} psql -U supabase_admin`);
    expect(PASOS[pausa]).toContain("pg_reload_conf()");
    expect(PASOS[pausa]).not.toMatch(/alter_job|unschedule/);
    expect(pausa).toBeGreaterThan(paso(/supabase start/));
    expect(pausa).toBeLessThan(paso(/npm run test:db/));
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

  it("tiene tiempo para las dos pasadas y sube el reporte si algo falla o se cancela", () => {
    expect(ACTIVO).toMatch(/^\s+timeout-minutes: 150$/m);
    const reporte = paso(/upload-artifact/);
    // B7-bis T2: también si se cancela o se acaba el tiempo (failure() solo cubre la falla).
    expect(PASOS[reporte]).toContain("if: ${{ !success() }}");
    expect(PASOS[reporte]).toContain("saskesita/playwright-report");
  });

  // B7-bis T2: el repo es público y el job solo lee el código (sube un artefacto, no escribe nada).
  it("el token del job solo lee el contenido del repositorio", () => {
    expect(ACTIVO).toMatch(/^permissions:\n {2}contents: read$/m);
    expect(ACTIVO).not.toMatch(/: write$/m);
  });

  // B7-bis T2: sin reintentos no hay «trace on-first-retry»; la traza de lo que falló va en el reporte.
  it("cada corrida de Playwright guarda la traza de lo que falla", () => {
    const corridas = PASOS.filter((p) => /npx playwright test/.test(p));
    for (const corrida of corridas) expect(corrida).toMatch(/npx playwright test\b.*--trace[ =]retain-on-failure\b/);
  });

  // B7-bis T2: las pruebas de Vitest que piden PRUEBA_ENCENDIDO=1 (corren solas) también van al CI.
  it("corre aparte, en serie y con PRUEBA_ENCENDIDO=1, las pruebas de Vitest que corren solas", () => {
    const solas = paso(/--no-file-parallelism/);
    expect(PASOS[solas]).toMatch(/^\s+PRUEBA_ENCENDIDO: "1"$/m);
    expect(PASOS[solas]).toMatch(/npx vitest run --project integracion --no-file-parallelism\s/);
    for (const archivo of [
      "tests/integracion/encendido-0036.test.ts",
      "tests/integracion/cierre-0037.test.ts",
      "tests/integracion/invariantes-pedido-confiable.test.ts",
      "tests/integracion/encendido-ayudantes.test.ts",
      "tests/integracion/tareas-hoy-sin-fecha.test.ts",
    ]) {
      expect(PASOS[solas]).toContain(archivo);
      expect(existsSync(fileURLToPath(new URL(`../../${archivo}`, import.meta.url))), archivo).toBe(true);
    }
    // Después de test:db (nadie más usa la base) y antes de Playwright.
    expect(solas).toBeGreaterThan(paso(/npm run test:db/));
    expect(solas).toBeLessThan(paso(/playwright test/));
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
  it("lee también el entorno y el entorno manda, como en entorno.ts y process.loadEnvFile", () => {
    // Si mandaran los archivos, se sembraría una contraseña y el setup entraría con otra.
    expect(SIEMBRA).toMatch(/\{ \.\.\.leerEnv\("\.env\.local"\), \.\.\.process\.env \}/);
    expect(SIEMBRA).toMatch(/\{ \.\.\.leerEnv\("\.env\.test\.local"\), \.\.\.process\.env \}/);
  });

  it("solo siembra la Supabase local: con otra URL se niega antes de conectarse", () => {
    // Carpeta sin .env.local ni .env.test.local: todo sale del entorno (una terminal con las
    // claves de otro proyecto). `.invalid` nunca resuelve: si el script se conectara, fallaría
    // con otro mensaje.
    const vacia = mkdtempSync(join(tmpdir(), "sembrar-qa-"));
    try {
      const r = spawnSync(process.execPath, [fileURLToPath(new URL("../../scripts/sembrar-qa.mjs", import.meta.url))], {
        cwd: vacia,
        encoding: "utf8",
        timeout: 30_000,
        env: {
          NODE_ENV: "test",
          PATH: process.env.PATH,
          NEXT_PUBLIC_SUPABASE_URL: "http://otro-proyecto.invalid",
          SUPABASE_SERVICE_ROLE_KEY: "clave-de-mentira",
          QA_CLIENTE_EMAIL: "qa.cliente@saskesita.test",
          QA_CLIENTE_PASSWORD: "contrasena-de-mentira",
          QA_ADMIN_EMAIL: "qa.admin@saskesita.test",
          QA_ADMIN_PASSWORD: "contrasena-de-mentira",
        },
      });
      expect(r.status).not.toBe(0);
      expect(r.stderr).toContain("sembrar-qa solo siembra la Supabase local");
      expect(r.stdout).not.toContain("listo");
    } finally {
      rmSync(vacia, { recursive: true, force: true });
    }
  });
});
