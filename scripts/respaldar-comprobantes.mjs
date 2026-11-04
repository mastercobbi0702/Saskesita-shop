/**
 * Respaldo del bucket privado `comprobantes` de Supabase Storage.
 *
 * Los comprobantes son la EVIDENCIA DE PAGO que la admin revisa para liberar
 * cada pedido; un `pg_dump` de la base NO los incluye. Este script baja TODOS
 * los objetos del bucket a un directorio local, que el workflow luego cifra y
 * sube como artefacto.
 *
 * Usa el SDK con la SERVICE ROLE KEY (omite RLS, lee el bucket privado). El
 * MISMO código corre contra local (para probarlo) y contra producción: solo
 * cambian SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY.
 *
 * Variables de entorno:
 *   SUPABASE_URL              — p.ej. https://<ref>.supabase.co  (o http://127.0.0.1:54331 en local)
 *   SUPABASE_SERVICE_ROLE_KEY — service_role key del proyecto
 *   DESTINO                   — carpeta de salida (por defecto ./comprobantes_backup)
 *
 * Uso:  node scripts/respaldar-comprobantes.mjs
 */
import { createClient } from "@supabase/supabase-js";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

const URL = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const BUCKET = "comprobantes";
const DESTINO = process.env.DESTINO || "comprobantes_backup";

if (!URL || !KEY) {
  console.error("Faltan SUPABASE_URL y/o SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(1);
}

const sb = createClient(URL, KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

/**
 * Lista TODAS las rutas de archivo bajo `prefijo`, recursivamente. En Storage,
 * una entrada con `id === null` es una "carpeta" (p.ej. la del `auth.uid()` de
 * cada clienta); con `id` no nulo es un archivo. Paginamos de 100 en 100.
 */
async function listarArchivos(prefijo = "") {
  const rutas = [];
  let desplazamiento = 0;
  const LOTE = 100;
  for (;;) {
    const { data, error } = await sb.storage
      .from(BUCKET)
      .list(prefijo, { limit: LOTE, offset: desplazamiento, sortBy: { column: "name", order: "asc" } });
    if (error) throw new Error(`list('${prefijo}'): ${error.message}`);
    if (!data || data.length === 0) break;
    for (const entrada of data) {
      const ruta = prefijo ? `${prefijo}/${entrada.name}` : entrada.name;
      if (entrada.id === null) {
        // Carpeta: recursión.
        rutas.push(...(await listarArchivos(ruta)));
      } else {
        rutas.push(ruta);
      }
    }
    if (data.length < LOTE) break;
    desplazamiento += LOTE;
  }
  return rutas;
}

async function main() {
  const host = URL.replace(/^https?:\/\//, "").split(".")[0];
  console.log(`Respaldando bucket '${BUCKET}' de ${host} → ${DESTINO}/`);

  const rutas = await listarArchivos();
  console.log(`Archivos encontrados: ${rutas.length}`);

  let bajados = 0;
  for (const ruta of rutas) {
    const { data, error } = await sb.storage.from(BUCKET).download(ruta);
    if (error || !data) {
      // Un fallo al bajar un archivo NO debe abortar todo el respaldo en
      // silencio: lo registramos y seguimos, pero marcamos salida con error.
      console.error(`  ✗ ${ruta}: ${error?.message ?? "sin datos"}`);
      continue;
    }
    const destino = join(DESTINO, ruta);
    await mkdir(dirname(destino), { recursive: true });
    await writeFile(destino, Buffer.from(await data.arrayBuffer()));
    bajados += 1;
  }

  console.log(`Bajados ${bajados}/${rutas.length}.`);
  if (bajados < rutas.length) {
    console.error("Algunos comprobantes no se pudieron bajar: revisa el log.");
    process.exit(2);
  }
  // Un bucket vacío (0 archivos) es válido (tienda sin comprobantes aún): no falla.
}

main().catch((e) => {
  console.error("Falló el respaldo de comprobantes:", e.message);
  process.exit(1);
});
