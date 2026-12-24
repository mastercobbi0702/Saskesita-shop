/**
 * Parte 3 · El respaldo diario guarda base y archivos CIFRADOS en un segundo proyecto de Supabase
 * («saskesita-respaldos») y no guarda ningún dato en GitHub: el repositorio es público y cualquiera
 * con cuenta puede bajar los artefactos de Actions. Reemplaza a backup-db.yml (solo esquema).
 * Diseño: docs/superpowers/specs/2026-12-23-buscador-correccion-respaldo-design.md (Parte 3).
 */
import { existsSync, readFileSync } from "node:fs";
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

  it("respalda los cuatro depósitos y limpia a los 90 días", () => {
    expect(SCRIPT).toContain('const DEPOSITOS = ["comprobantes", "reembolsos", "devoluciones", "productos"];');
    expect(DIARIO).toContain('respaldar-archivos.mjs" archivos "$TRABAJO/base"');
    expect(DIARIO).toContain('respaldar-archivos.mjs" limpiar --dias 90');
  });

  it("comprueba lo subido: lo vuelve a bajar, lo descifra, lista el tar y busca cada archivo", () => {
    expect(DIARIO).toContain('bash scripts/respaldo/armar-paquete.sh "$TRABAJO/base" "$NOMBRE"');
    expect(DIARIO).toContain('respaldar-archivos.mjs" subir-base "$TRABAJO/base" "$NOMBRE"');
    expect(DIARIO).toContain('respaldar-archivos.mjs" bajar-base "$NOMBRE" "$TRABAJO/comprobar"');
    expect(DIARIO).toContain("cmp -s");
    expect(DIARIO).toContain("tar tzf");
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
});
