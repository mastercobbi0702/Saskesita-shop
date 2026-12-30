/**
 * Parte 3 · El respaldo diario guarda base y archivos CIFRADOS en un segundo proyecto de Supabase
 * («saskesita-respaldos») y no guarda ningún dato en GitHub: el repositorio es público y cualquiera
 * con cuenta puede bajar los artefactos de Actions. Reemplaza a backup-db.yml (solo esquema).
 * Diseño: docs/superpowers/specs/2026-12-23-buscador-correccion-respaldo-design.md (Parte 3).
 */
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const raiz = (r: string) => fileURLToPath(new URL(`../../../${r}`, import.meta.url));
const leer = (r: string) => readFileSync(raiz(r), "utf8");
/** Solo las líneas que se ejecutan (sin comentarios de YAML ni de bash). */
const activo = (t: string) =>
  t
    .split("\n")
    .filter((l) => !l.trimStart().startsWith("#"))
    .join("\n");

const DIARIO = activo(leer(".github/workflows/respaldo-diario.yml"));
const SCRIPT = leer("scripts/respaldar-archivos.mjs");
const VOLCAR = leer("scripts/respaldo/volcar-base.sh");
const LOCK = JSON.parse(leer("saskesita/package-lock.json"));
const PROBAR = activo(leer(".github/workflows/probar-restauracion.yml"));
const RESTAURAR_BASE = leer("scripts/respaldo/restaurar-base.sh");

/**
 * Un paso de un workflow por su nombre: su `if:` y su `run:` sin la sangría del YAML (cierre, tarea M).
 * Así las pruebas corren el bash de verdad, como GitHub (`bash --noprofile --norc -eo pipefail`).
 */
function paso(yml: string, nombre: string): { si?: string; run: string } {
  const ls = yml.split("\n");
  const i = ls.findIndex((l) => l.trim() === `- name: ${nombre}`);
  if (i < 0) throw new Error(`no hay un paso «${nombre}»`);
  const sangria = " ".repeat(ls[i].indexOf("-") + 2);
  let si: string | undefined;
  let run = "";
  for (let j = i + 1; j < ls.length && (!ls[j].trim() || ls[j].startsWith(sangria)); j++) {
    const l = ls[j].slice(sangria.length);
    if (l.startsWith("if: ")) si = l.slice(4);
    else if (l.startsWith("run: ") && l !== "run: |") run = l.slice(5);
    else if (l === "run: |") {
      const cuerpo: string[] = [];
      while (j + 1 < ls.length && (!ls[j + 1].trim() || ls[j + 1].startsWith(`${sangria}  `))) {
        cuerpo.push(ls[++j].slice(sangria.length + 2));
      }
      run = cuerpo.join("\n").trimEnd();
    }
  }
  return { si, run };
}

function correrPaso(run: string, env: Record<string, string>) {
  return spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", run], {
    env: { NODE_ENV: "test", PATH: process.env.PATH ?? "", ...env }, // sin heredar el ambiente (ni secretos de afuera)
    encoding: "utf8",
  });
}

/** Una carpeta temporal para un caso; se borra siempre. */
function enCarpeta(prueba: (dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), "respaldo-paso-"));
  try {
    prueba(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const DIARIO_YML = leer(".github/workflows/respaldo-diario.yml");
const PROBAR_YML = leer(".github/workflows/probar-restauracion.yml");
/** Los seis secretos de prueba que pide «Revisar los secretos…» (ninguno es real). */
const SECRETOS_DE_PRUEBA = {
  BACKUP_PASS: "frase-de-prueba-larga",
  PROD_SUPABASE_URL: "https://tienda-de-prueba.invalid",
  PROD_SUPABASE_SERVICE_ROLE_KEY: "clave-de-prueba-tienda",
  RESPALDO_SUPABASE_URL: "https://respaldos-de-prueba.invalid",
  RESPALDO_SUPABASE_SERVICE_ROLE_KEY: "clave-de-prueba-respaldos",
};

describe("Unit · respaldo diario (respaldo-diario.yml)", () => {
  it("reemplaza a backup-db.yml: corre a diario y a mano, solo lee el código y una corrida a la vez", () => {
    expect(existsSync(raiz(".github/workflows/backup-db.yml"))).toBe(false);
    expect(DIARIO).toMatch(/schedule:\s*\n\s*- cron: "0 8 \* \* \*"/);
    expect(DIARIO).toContain("workflow_dispatch:");
    expect(DIARIO).toMatch(/permissions:\s*\n\s*contents: read/);
    expect(DIARIO).toMatch(/concurrency:\s*\n\s*group: respaldo-diario\s*\n\s*cancel-in-progress: false/);
  });

  it("no guarda nada en GitHub: ni artefactos, ni caché, ni trazas del shell", () => {
    expect(DIARIO).not.toContain("upload-artifact");
    expect(DIARIO).not.toContain("actions/cache");
    expect(DIARIO).not.toMatch(/cache:\s*npm/);
    expect(DIARIO).not.toMatch(/set -x|set -o xtrace/);
  });

  it("vuelca roles, esquema y datos con la CLI fija 3.5.0, sin bitácoras ni la cola de pg_net", () => {
    expect(DIARIO).toMatch(/uses: supabase\/setup-cli@v3\s*\n\s*with:\s*\n\s*version: 3\.5\.0/);
    expect(activo(leer(".github/workflows/pruebas-bd.yml"))).toMatch(/version: 3\.5\.0/);
    expect(DIARIO).toContain('bash scripts/respaldo/volcar-base.sh "$TRABAJO/base"');
    expect(VOLCAR).toContain('--remote="$DB_URL"');
    expect(VOLCAR).toContain("--role-only");
    expect(VOLCAR).toContain("--data-only --use-copy");
    for (const t of ["storage.buckets_vectors", "storage.vector_indexes", "cron.job_run_details", "net._http_response", "net.http_request_queue", "vault.secrets"]) {
      expect(VOLCAR).toContain(`-x ${t}`);
    }
    // Las tareas de pg_cron viajan en extras.sql (cron.schedule), nunca como filas de cron.job.
    expect(VOLCAR).toMatch(/-x cron\.job\s/);
  });

  it("todo lo que escribe en el proyecto de respaldos pasa por subirAlRespaldo y lleva .gpg", () => {
    expect(SCRIPT.match(/\.upload\(/g)).toHaveLength(2);
    expect(SCRIPT).toContain('if (!ruta.endsWith(".gpg"))');
    expect(SCRIPT).toContain('.from(DEPOSITO).upload(ruta, cifrado, { contentType: "application/octet-stream", upsert: false })');
    // La otra subida es la de «restaurar», hacia el DESTINO de una restauración (nunca al respaldo).
    expect(SCRIPT).toContain("objetivo.storage.from(x.deposito).upload(x.ruta, buf, { contentType: x.tipo, upsert: true })");
    expect(SCRIPT).toContain('const objetivo = await cliente("RESTAURAR_URL", "RESTAURAR_KEY");');
    const rutas = [...SCRIPT.matchAll(/subirAlRespaldo\(respaldo, `([^`]+)`/g)].map((m) => m[1]);
    expect(rutas).toHaveLength(3);
    for (const r of rutas) expect(r).toMatch(/\.gpg$/);
    expect(SCRIPT).toContain("createBucket(DEPOSITO, { public: false })");
  });

  it("respalda los cinco depósitos y limpia a los 90 días", () => {
    expect(SCRIPT).toContain('const DEPOSITOS = ["comprobantes", "reembolsos", "devoluciones", "productos", "mensajes"];');
    expect(DIARIO).toContain('respaldar-archivos.mjs" archivos "$TRABAJO/base"');
    expect(DIARIO).toContain('respaldar-archivos.mjs" limpiar --dias 90');
  });

  it("los textos del script, del workflow y del runbook dicen cinco depósitos (0053: mensajes)", () => {
    const runbook = leer("docs/runbooks/respaldo.md");
    expect(SCRIPT).toContain("lista los 5 depósitos del origen");
    expect(DIARIO_YML).toContain("# devoluciones, productos y mensajes, CIFRADOS en el runner");
    expect(runbook.replace(/\s+/g, " ")).toContain(
      "`comprobantes`, `reembolsos`, `devoluciones`, `productos` y `mensajes` (las fotos del chat), **una sola vez**",
    );
    expect(runbook).toContain("(solo lee los cinco depósitos)");
    for (const t of [SCRIPT, DIARIO_YML, runbook]) expect(t).not.toMatch(/cuatro depósitos|4 depósitos/);
  });

  it("comprueba lo subido: lo vuelve a bajar, lo descifra, lista el tar y busca cada archivo", () => {
    expect(DIARIO).toContain('bash scripts/respaldo/armar-paquete.sh "$TRABAJO/base" "$NOMBRE"');
    expect(DIARIO).toContain('respaldar-archivos.mjs" subir-base "$TRABAJO/base" "$NOMBRE"');
    expect(DIARIO).toContain('respaldar-archivos.mjs" bajar-base "$NOMBRE" "$TRABAJO/comprobar"');
    expect(DIARIO).toContain("cmp -s");
    expect(DIARIO).toContain("tar tzf");
    expect(DIARIO).toContain('[ "$lista" = "data.sql extras.sql manifiesto.json roles.sql schema.sql " ]');
    expect(DIARIO).toContain('respaldar-archivos.mjs" comprobar "$TRABAJO/comprobar/manifiesto.json"');
  });

  it("usa los seis secretos, los revisa antes de empezar y enmascara lo que se deriva de ellos", () => {
    for (const s of ["SUPABASE_DB_URL", "BACKUP_PASS", "PROD_SUPABASE_URL", "PROD_SUPABASE_SERVICE_ROLE_KEY", "RESPALDO_SUPABASE_URL", "RESPALDO_SUPABASE_SERVICE_ROLE_KEY"]) {
      expect(DIARIO).toContain(`secrets.${s}`);
    }
    expect(DIARIO).toContain("::add-mask::");
    expect(DIARIO).toContain("${#BACKUP_PASS} -lt 12");
    expect(DIARIO).toContain('"$PROD_SUPABASE_URL" = "$RESPALDO_SUPABASE_URL"');
  });

  it("instala la misma @supabase/supabase-js que la tienda web, sin scripts de instalación", () => {
    expect(DIARIO).toContain(`SUPABASE_JS: "${LOCK.packages["node_modules/@supabase/supabase-js"].version}"`);
    expect(DIARIO).toContain("npm install --ignore-scripts");
  });

  it("el pulso solo avisa si falla (no tumba el respaldo)", () => {
    expect(DIARIO).toContain('respaldar-archivos.mjs" pulso || echo "::warning::');
  });

  it("si faltan archivos (salida 2 de «archivos») sigue con la base y la corrida sale en rojo al final; otro error la detiene ahí", () => {
    enCarpeta((dir) => {
      mkdirSync(join(dir, "bin"));
      // Un `node` falso que sale con SALIDA_FALSA, como «respaldar-archivos.mjs archivos».
      writeFileSync(join(dir, "bin", "node"), '#!/bin/bash\nexit "$SALIDA_FALSA"\n');
      chmodSync(join(dir, "bin", "node"), 0o755);
      const archivos = paso(DIARIO_YML, "Archivos de los cinco depósitos (cifrados; solo sube lo nuevo)");
      const correr = (salida: number) => {
        const githubEnv = join(dir, `github-env-${salida}`);
        writeFileSync(githubEnv, "");
        const r = correrPaso(archivos.run, {
          PATH: `${join(dir, "bin")}:${process.env.PATH}`,
          SALIDA_FALSA: String(salida),
          TRABAJO: dir,
          GITHUB_ENV: githubEnv,
        });
        return { status: r.status, env: readFileSync(githubEnv, "utf8"), stdout: r.stdout };
      };
      const faltan = correr(2);
      expect(faltan.status).toBe(0);
      expect(faltan.env).toBe("ARCHIVOS_INCOMPLETOS=1\n");
      expect(faltan.stdout).toContain("::warning::Algunos archivos no se pudieron bajar");
      expect(correr(0)).toMatchObject({ status: 0, env: "" });
      expect(correr(1)).toMatchObject({ status: 1, env: "" });
      const alFinal = paso(DIARIO_YML, "¿Faltaron archivos?");
      expect(alFinal.si).toBe("env.ARCHIVOS_INCOMPLETOS == '1'");
      expect(correrPaso(alFinal.run, {}).status).toBe(1);
      // Después de subir, comprobar y limpiar: la base sí queda respaldada.
      expect(DIARIO_YML.indexOf("- name: ¿Faltaron archivos?")).toBeGreaterThan(DIARIO_YML.indexOf("- name: Limpiar lo de más de 90 días"));
    });
  });

  it("al final borra la carpeta de trabajo (la que anota «Revisar los secretos…»), aunque algo haya fallado", () => {
    const borrar = paso(DIARIO_YML, "Borrar la carpeta de trabajo");
    expect(borrar.si).toBe("always()");
    expect(DIARIO_YML.trimEnd().endsWith(`run: ${borrar.run}`)).toBe(true); // el último paso
    enCarpeta((dir) => {
      const githubEnv = join(dir, "github-env");
      writeFileSync(githubEnv, "");
      const revisar = paso(DIARIO_YML, "Revisar los secretos y preparar la carpeta de trabajo");
      const r = correrPaso(revisar.run, {
        ...SECRETOS_DE_PRUEBA,
        SUPABASE_DB_URL: "postgresql://postgres:clave-de-prueba@servidor-de-prueba.invalid:5432/postgres",
        RUNNER_TEMP: dir,
        GITHUB_ENV: githubEnv,
      });
      expect(r.status, r.stderr).toBe(0);
      const trabajo = /^TRABAJO=(.*)$/m.exec(readFileSync(githubEnv, "utf8"))?.[1] ?? "";
      expect(trabajo).toBe(join(dir, "respaldo"));
      mkdirSync(join(trabajo, "base"), { recursive: true });
      writeFileSync(join(trabajo, "base", "data.sql"), "datos de prueba");
      expect(correrPaso(borrar.run, { RUNNER_TEMP: dir }).status).toBe(0);
      expect(existsSync(trabajo)).toBe(false);
    });
  });

  it("rechaza un SUPABASE_DB_URL de «Transaction pooler» (puerto 6543): volcar-base.sh necesita una sola sesión", () => {
    const revisar = paso(DIARIO_YML, "Revisar los secretos y preparar la carpeta de trabajo");
    enCarpeta((dir) => {
      const correr = (dbUrl: string) => {
        const githubEnv = join(dir, "github-env");
        writeFileSync(githubEnv, "");
        const r = correrPaso(revisar.run, { ...SECRETOS_DE_PRUEBA, SUPABASE_DB_URL: dbUrl, RUNNER_TEMP: dir, GITHUB_ENV: githubEnv });
        return { status: r.status, stderr: r.stderr, env: readFileSync(githubEnv, "utf8") };
      };
      const url = (resto: string) => `postgresql://postgres.ref-de-prueba:clave-de-prueba@servidor-de-prueba.invalid${resto}`;
      for (const u of [url(":6543/postgres"), url(":6543?sslmode=require"), url(":6543")]) {
        const r = correr(u);
        expect(r.status, u).toBe(1);
        expect(r.stderr).toContain("«Transaction pooler» (puerto 6543)");
        expect(r.stderr).not.toContain("clave-de-prueba");
        expect(r.env).toBe("");
      }
      for (const u of [url(":5432/postgres"), url("/postgres"), url(":5432/postgres?sslmode=require")]) {
        const r = correr(u);
        expect(r.status, `${u}\n${r.stderr}`).toBe(0);
        expect(r.env).toMatch(/^TRABAJO=.*\nNOMBRE=\d{4}-\d{2}-\d{2}-\d{4}\n$/);
      }
    });
  });
});

describe("Unit · prueba semanal de restauración (probar-restauracion.yml)", () => {
  it("corre una vez por semana y a mano, solo lee el código y no guarda nada en GitHub", () => {
    const cron = /- cron: "([^"]+)"/.exec(PROBAR)?.[1] ?? "";
    const [, , diaDelMes, mes, diaDeLaSemana] = cron.split(" ");
    expect(diaDelMes).toBe("*");
    expect(mes).toBe("*");
    expect(diaDeLaSemana).toMatch(/^[0-6]$/);
    expect(PROBAR).toContain("workflow_dispatch:");
    expect(PROBAR).toMatch(/permissions:\s*\n\s*contents: read/);
    expect(PROBAR).not.toContain("upload-artifact");
    expect(PROBAR).not.toContain("actions/cache");
    expect(PROBAR).not.toMatch(/set -x|set -o xtrace/);
  });

  it("baja el respaldo más reciente y falla si tiene más de 36 horas", () => {
    expect(PROBAR).toContain('respaldar-archivos.mjs" bajar-base ultimo "$TRABAJO/paquete" --max-horas 36');
  });

  it("restaura en una Supabase local desechable con la misma CLI fija", () => {
    expect(PROBAR).toMatch(/uses: supabase\/setup-cli@v3\s*\n\s*with:\s*\n\s*version: 3\.5\.0/);
    expect(PROBAR).toContain('bash scripts/respaldo/pila-temporal.sh levantar "$TRABAJO/pila"');
    expect(PROBAR).toContain("bash scripts/respaldo/pila-temporal.sh bajar");
    expect(PROBAR).toContain('bash scripts/respaldo/restaurar-base.sh "$TRABAJO/base" --pausar-cron');
    expect(PROBAR).toContain('respaldar-archivos.mjs" restaurar "$TRABAJO/base/manifiesto.json"');
  });

  it("compara filas, version_esquema, extras e invariantes, con los datos en replica y en una transacción", () => {
    expect(RESTAURAR_BASE).toContain("saskesita/supabase/snippets/invariantes_pedido_confiable.sql");
    expect(RESTAURAR_BASE).toContain("set session_replication_role = replica");
    expect(RESTAURAR_BASE).toContain("--single-transaction");
    expect(RESTAURAR_BASE).toContain('"$INVENTARIO" comparar');
    expect(RESTAURAR_BASE).toContain("select public.version_esquema()");
    // Un error en los datos sale solo con su SQLSTATE: nunca el renglón (los registros son públicos).
    expect(RESTAURAR_BASE).toContain("\\set VERBOSITY sqlstate");
    expect(RESTAURAR_BASE).toContain("\\set SHOW_CONTEXT never");
  });

  it("pausa las tareas de pg_cron restauradas antes de que corran y reporta cuántas", () => {
    // Dentro de la misma transacción: ninguna tarea restaurada llega a estar activa en el runner.
    expect(RESTAURAR_BASE).toContain("perform cron.alter_job(j.jobid, active := false) from cron.job j;");
    expect(RESTAURAR_BASE).toContain('node "$INVENTARIO" cron "$DIR/manifiesto.json"');
    expect(PROBAR).toContain('bash scripts/respaldo/restaurar-base.sh "$TRABAJO/base" --pausar-cron | tee "$TRABAJO/base.log"');
    expect(PROBAR).toContain(`grep '^pg_cron: ' "$TRABAJO/base.log" >>"$GITHUB_STEP_SUMMARY"`);
    // Siempre con --pausar-cron: sin él, restaurar-base.sh vuelve a activar las tareas después de comparar (Enmienda R2).
    expect(PROBAR.match(/restaurar-base\.sh[^\n]*/g)).toEqual(['restaurar-base.sh "$TRABAJO/base" --pausar-cron | tee "$TRABAJO/base.log"']);
    expect(RESTAURAR_BASE).toContain('node "$INVENTARIO" activar "$DIR/manifiesto.json"');
  });

  it("nunca recibe secretos de producción; una corrida a la vez y el servidor del proyecto de respaldos enmascarado", () => {
    // Solo los tres del proyecto de respaldos: la prueba semanal no puede tocar producción.
    expect([...new Set([...PROBAR.matchAll(/secrets\.(\w+)/g)].map((m) => m[1]))].sort()).toEqual([
      "BACKUP_PASS",
      "RESPALDO_SUPABASE_SERVICE_ROLE_KEY",
      "RESPALDO_SUPABASE_URL",
    ]);
    expect(PROBAR).not.toMatch(/SUPABASE_DB_URL|PROD_SUPABASE_/);
    expect(PROBAR).toMatch(/concurrency:\s*\n\s*group: probar-restauracion\s*\n\s*cancel-in-progress: false/);
    enCarpeta((dir) => {
      const githubEnv = join(dir, "github-env");
      writeFileSync(githubEnv, "");
      const r = correrPaso(paso(PROBAR_YML, "Revisar los secretos y preparar la carpeta de trabajo").run, {
        BACKUP_PASS: SECRETOS_DE_PRUEBA.BACKUP_PASS,
        RESPALDO_SUPABASE_URL: "https://ref-de-prueba.respaldos.invalid",
        RESPALDO_SUPABASE_SERVICE_ROLE_KEY: SECRETOS_DE_PRUEBA.RESPALDO_SUPABASE_SERVICE_ROLE_KEY,
        RUNNER_TEMP: dir,
        GITHUB_ENV: githubEnv,
      });
      expect(r.status, r.stderr).toBe(0);
      expect(r.stdout.split("\n")).toEqual(expect.arrayContaining(["::add-mask::ref-de-prueba.respaldos.invalid", "::add-mask::ref-de-prueba"]));
      expect(readFileSync(githubEnv, "utf8")).toBe(`TRABAJO=${join(dir, "restaurar")}\n`);
    });
  });
});

describe("Unit · runbook del respaldo (docs/runbooks/respaldo.md)", () => {
  const RUNBOOK = leer("docs/runbooks/respaldo.md");

  it("tiene las secciones que citan los scripts y la matriz", () => {
    for (const s of [
      "## Qué se respalda, dónde y cuándo",
      "## Cómo te enteras si algo falla",
      "## Los secretos",
      "## Si «Respaldo diario» sale en rojo",
      "## Si «Probar restauración» sale en rojo",
      "## Revisar un respaldo en tu Mac",
      "## Restaurar de verdad",
      "## Después de restaurar",
      "## Límites del plan gratis",
      "## Riesgos aceptados",
      "## Aviso de privacidad",
    ]) {
      expect(RUNBOOK).toContain(s);
    }
  });

  it("nombra los seis secretos y no trae ninguna clave", () => {
    for (const s of ["SUPABASE_DB_URL", "BACKUP_PASS", "PROD_SUPABASE_URL", "PROD_SUPABASE_SERVICE_ROLE_KEY", "RESPALDO_SUPABASE_URL", "RESPALDO_SUPABASE_SERVICE_ROLE_KEY"]) {
      expect(RUNBOOK).toContain(`\`${s}\``);
    }
    expect(RUNBOOK).not.toMatch(/eyJ[A-Za-z0-9_-]{20,}|sb_secret_[A-Za-z0-9]|postgres(ql)?:\/\/[^\s`]*@/);
  });

  it("dice que las tareas de pg_cron vuelven solas y da los comandos de Vault, sin valores", () => {
    expect(RUNBOOK).toContain("se restauran solas");
    expect(RUNBOOK).toContain("se quedaron pausadas");
    expect(RUNBOOK).toContain("select vault.create_secret('<valor>', 'saskesita_cron_secret');");
    expect(RUNBOOK).toContain("select vault.create_secret('<valor>', 'saskesita_url_avisos');");
    expect(RUNBOOK).toContain("`CRON_SECRET`");
    expect(RUNBOOK).toContain("/api/avisos/procesar");
  });

  it("dice lo que de verdad se ve en cada falla: el panel, el paso en rojo y el plan gratis (cierre, tarea M)", () => {
    /** Un punto de una lista del runbook, desde su inicio hasta el siguiente, en un solo renglón. */
    const punto = (inicio: string, siguiente = "\n- ") => {
      const i = RUNBOOK.indexOf(inicio);
      expect(i, inicio).toBeGreaterThan(-1);
      const fin = RUNBOOK.indexOf(siguiente, i + inicio.length);
      return RUNBOOK.slice(i, fin < 0 ? undefined : fin).replace(/\s+/g, " ");
    };
    // El panel no muestra FALTAN_SECRETOS_VAULT por su nombre: alertas_panel() (0036) solo avisa de correos sin enviar.
    expect(RUNBOOK).not.toContain("el panel muestra la incidencia");
    expect(leer("saskesita/supabase/migrations/0036_pedido_confiable.sql")).toContain("'Hay correos sin enviar desde hace más de 30 minutos.'");
    const vault = punto("- **Los dos secretos de Vault.**");
    expect(vault).toContain("«Hay correos sin enviar desde hace más de 30 minutos.»");
    expect(vault).toContain("select creado_en from public.procesos_incidencias where error = 'FALTAN_SECRETOS_VAULT' order by 1 desc limit 5;");
    // «Revisar los secretos…» también se detiene con el «Transaction pooler».
    expect(punto("- **Revisar los secretos…**")).toContain("«Transaction pooler» (puerto 6543");
    // Con el proyecto de respaldos pausado o su clave mal, el primer paso en rojo es «Archivos…» (asegurarDeposito).
    expect(SCRIPT).toContain('process.env.RESPALDO_DEPOSITO || "respaldos"');
    const archivos = punto("- **Archivos de los cinco depósitos…**");
    for (const t of [
      "depósito «respaldos»",
      "`RESPALDO_SUPABASE_URL`",
      "no esté pausado",
      "«Pulso…»",
      "`PROD_SUPABASE_SERVICE_ROLE_KEY`",
      // 0053: el código del chat publicado sin la 0053 deja el respaldo sin el depósito «mensajes».
      "el depósito «mensajes» no existe en el origen, el código del chat se publicó sin la 0053",
    ]) {
      expect(archivos).toContain(t);
    }
    const subir = punto("- **Subir el paquete…**");
    expect(subir).toContain("1 GiB");
    expect(subir).toContain("avísale a Claude");
    // El aviso de los 800 MiB no deja la corrida en rojo ni manda correo.
    expect(punto("- **Limpiar lo de más de 90 días**", "\n\n")).toContain("no deja la corrida en rojo");
    // Con la tienda web todavía en pie, el plan gratis no deja un tercer proyecto: nunca pausar el de respaldos.
    expect(punto("1. Crea un proyecto **nuevo**", "\n2. ")).toContain("NO pauses ni borres «saskesita-respaldos»");
  });
});
