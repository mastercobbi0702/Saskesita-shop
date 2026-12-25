/**
 * Respaldo de los buckets privados de Supabase Storage:
 *   - `comprobantes`: la EVIDENCIA DE PAGO que la dueña revisa para liberar cada pedido
 *     (los de la tienda nueva viven bajo `pedidos/`; los viejos, bajo el uid de la clienta);
 *   - `reembolsos`: los comprobantes de las transferencias que la tienda devuelve (fase 3).
 * Un `pg_dump` de la base NO los incluye. Este script baja TODOS los objetos a un
 * directorio local, que el workflow luego cifra y sube como artefacto.
 *
 * Usa el SDK con la SERVICE ROLE KEY (omite RLS, lee los buckets privados). El MISMO
 * código corre contra local (para probarlo) y contra producción: solo cambian
 * SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY.
 *
 * Variables de entorno:
 *   SUPABASE_URL              — p.ej. https://<ref>.supabase.co  (o http://127.0.0.1:54331 en local)
 *   SUPABASE_SERVICE_ROLE_KEY — service_role key del proyecto
 *   DESTINO                   — carpeta de salida (por defecto ./comprobantes_backup). Cada
 *                               bucket va en su subcarpeta: DESTINO/comprobantes/… y
 *                               DESTINO/reembolsos/….
 *   PREFIJO                   — opcional: solo los archivos bajo esa carpeta de cada bucket.
 *                               Sin él, el bucket completo. Lo usa la prueba
 *                               (respaldo-buckets.test.ts) para bajar solo lo suyo.
 *   BUCKETS                   — opcional: los buckets, separados por comas (la cadena «mejoras
 *                               del panel» pide comprobantes,reembolsos,devoluciones,productos).
 *                               Sin él, comprobantes y reembolsos.
 *
 * Un bucket que todavía no existe (reembolsos antes de aplicar la 0036) se omite con aviso.
 * Si algún archivo no baja, termina con código 2.
 *
 * Uso:  node scripts/respaldar-comprobantes.mjs
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

const URL = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const POR_OMISION = ["comprobantes", "reembolsos"];
const BUCKETS = process.env.BUCKETS
  ? process.env.BUCKETS.split(",").map((b) => b.trim()).filter(Boolean)
  : POR_OMISION;
const DESTINO = process.env.DESTINO || "comprobantes_backup";
const PREFIJO = process.env.PREFIJO || "";

if (!URL || !KEY) {
  console.error("Faltan SUPABASE_URL y/o SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(1);
}
// supabase-js 2.x exige el WebSocket nativo de Node (llega en Node 22).
if (typeof globalThis.WebSocket === "undefined") {
  console.error(`Este respaldo necesita Node 22 o más reciente (tienes ${process.version}).`);
  process.exit(1);
}
const { createClient } = await import("@supabase/supabase-js");

const sb = createClient(URL, KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

/**
 * Lista TODAS las rutas de archivo de `bucket` bajo `prefijo`, recursivamente. En
 * Storage, una entrada con `id === null` es una "carpeta"; con `id` no nulo es un
 * archivo. Paginamos de 100 en 100.
 */
async function listarArchivos(bucket, prefijo = "") {
  const rutas = [];
  let desplazamiento = 0;
  const LOTE = 100;
  for (;;) {
    const { data, error } = await sb.storage
      .from(bucket)
      .list(prefijo, { limit: LOTE, offset: desplazamiento, sortBy: { column: "name", order: "asc" } });
    if (error) throw new Error(`list('${bucket}', '${prefijo}'): ${error.message}`);
    if (!data || data.length === 0) break;
    for (const entrada of data) {
      const ruta = prefijo ? `${prefijo}/${entrada.name}` : entrada.name;
      if (entrada.id === null) {
        rutas.push(...(await listarArchivos(bucket, ruta)));
      } else {
        rutas.push(ruta);
      }
    }
    if (data.length < LOTE) break;
    desplazamiento += LOTE;
  }
  return rutas;
}

/** Baja un bucket completo a DESTINO/<bucket>/. Devuelve cuántos había y cuántos bajó. */
async function respaldarBucket(bucket) {
  const { error: sinBucket } = await sb.storage.getBucket(bucket);
  if (sinBucket) {
    // Solo «no existe» se omite; cualquier otro error (clave, red) debe fallar.
    if (/not found/i.test(sinBucket.message)) {
      console.warn(`Bucket '${bucket}' no existe todavía: se omite.`);
      return { total: 0, bajados: 0 };
    }
    throw new Error(`getBucket('${bucket}'): ${sinBucket.message}`);
  }

  const rutas = await listarArchivos(bucket, PREFIJO);
  console.log(`Bucket '${bucket}': ${rutas.length} archivos.`);
  let bajados = 0;
  for (const ruta of rutas) {
    const { data, error } = await sb.storage.from(bucket).download(ruta);
    if (error || !data) {
      // Un fallo al bajar un archivo NO aborta todo el respaldo en silencio: se
      // registra, se sigue y la salida termina con error.
      console.error(`  ✗ ${bucket}/${ruta}: ${error?.message ?? "sin datos"}`);
      continue;
    }
    const destino = join(DESTINO, bucket, ruta);
    await mkdir(dirname(destino), { recursive: true });
    await writeFile(destino, Buffer.from(await data.arrayBuffer()));
    bajados += 1;
  }
  console.log(`Bucket '${bucket}': bajados ${bajados}/${rutas.length}.`);
  return { total: rutas.length, bajados };
}

async function main() {
  const host = URL.replace(/^https?:\/\//, "").split(".")[0];
  console.log(`Respaldando ${BUCKETS.join(", ").replace(/, ([^,]*)$/, " y $1")} de ${host} → ${DESTINO}/`);
  let faltan = 0;
  for (const bucket of BUCKETS) {
    const { total, bajados } = await respaldarBucket(bucket);
    faltan += total - bajados;
  }
  if (faltan > 0) {
    console.error(`${faltan} archivos no se pudieron bajar: revisa el log.`);
    process.exit(2);
  }
  // Buckets vacíos (tienda sin comprobantes aún) son válidos: no falla.
}

main().catch((e) => {
  console.error("Falló el respaldo de archivos:", e.message);
  process.exit(1);
});
