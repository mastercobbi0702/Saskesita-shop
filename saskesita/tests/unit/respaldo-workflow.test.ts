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
