/**
 * B7-bis T2 (7) · Guardas de la suite con la tienda encendida (`TIENDA_ENCENDIDA=1`): el
 * globalSetup (tests/global-encendida.ts) enciende con el activar real y el apagado desactiva
 * triggers para devolver lo respaldado, así que:
 *  - `exigirBaseLocal`: solo la base de la pila local (127.0.0.1 o localhost con el puerto [db] de
 *    supabase/config.toml); otra SUPABASE_DB_URL se rechaza antes de conectarse;
 *  - `revisarOrdenEncendida`: lo que la orden debe traer (`--workers 1`, `PRUEBA_ENCENDIDO=1`, un
 *    `CRON_SECRET` desechable y `RESEND_API_KEY` vacía);
 *  - `vive(pid, arranque)`: la corrida que encendió sigue viva solo si su pid existe Y arrancó a la
 *    misma hora (un pid que el sistema le dio a otro programa no es la corrida).
 * Sin la base ni Playwright: la prueba unitaria tests/unit/guardas-encendida.test.ts la importa, y
 * tests/helpers/limpieza.ts toma de aquí el puerto de la pila.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// __dirname y no process.cwd() ni import.meta.url: la orden puede lanzarse desde otra carpeta (antes
// caía en el 54322 por defecto, que en esta Mac es la base de otro proyecto), y Playwright compila
// este archivo a CommonJS (como encendido-bd.ts). Vitest también da __dirname.
const CONFIG_TOML = join(__dirname, "..", "..", "supabase", "config.toml");

/**
 * Puerto de la base según `supabase/config.toml` de saskesita (la fuente de verdad local). Sin ese
 * archivo o sin `port` en su [db], lanza: no adivina un puerto que podría ser de otro proyecto.
 */
export function puertoDbLocal(ruta: string = CONFIG_TOML): number {
  let toml: string;
  try {
    toml = readFileSync(ruta, "utf8");
  } catch (e) {
    throw new Error(
      `No pude leer el puerto [db] de supabase/config.toml (${ruta}): ${(e as Error).message}. ` +
        "No se supone ninguno; revisa que el archivo exista en saskesita/supabase/.",
    );
  }
  // El primer `port = N` dentro de la sección [db], antes de la siguiente sección.
  const seccion = toml.split(/^\[db\]\s*$/m)[1]?.split(/^\[/m)[0] ?? "";
  const m = seccion.match(/^\s*port\s*=\s*(\d+)/m);
  if (!m) {
    throw new Error(
      `supabase/config.toml (${ruta}) no trae \`port\` en su sección [db]: no se supone ninguno.`,
    );
  }
  return Number(m[1]);
}

/** La URL sin la contraseña, para los mensajes. */
const sinClave = (url: string) => url.replace(/:[^:@/]*@/, ":***@");

const HOSTS_LOCALES = new Set(["127.0.0.1", "localhost"]);

/** Lanza si `url` no es la base de la pila local (127.0.0.1 o localhost, puerto `puerto`). */
export function exigirBaseLocal(
  url: string,
  puerto: number = puertoDbLocal(),
): void {
  let local = false;
  try {
    const u = new URL(url);
    local =
      HOSTS_LOCALES.has(u.hostname) &&
      u.port !== "" &&
      Number(u.port) === puerto;
  } catch {
    local = false;
  }
  if (!local) {
    throw new Error(
      `La suite con la tienda encendida solo enciende la base de la pila local (127.0.0.1:${puerto}, el ` +
        `puerto [db] de supabase/config.toml), no ${sinClave(url)}. No se tocó nada: quita SUPABASE_DB_URL ` +
        "de la orden o apúntala a la pila local, y vuelve a correr la suite.",
    );
  }
}

/** Lo que le falta a la orden de la pasada encendida; vacío si está completa. */
export function revisarOrdenEncendida({
  workers,
  env,
}: {
  workers: number;
  env: Record<string, string | undefined>;
}): string[] {
  const faltas: string[] = [];
  if (workers !== 1) {
    faltas.push(
      `TIENDA_ENCENDIDA=1 corre con un solo worker (--workers 1), no ${workers}: con la tienda encendida ` +
        "crear_pedido exige las casillas en todo pedido y las specs se pisarían la configuración.",
    );
  }
  if (env.PRUEBA_ENCENDIDO !== "1") {
    faltas.push(
      "TIENDA_ENCENDIDA=1 necesita PRUEBA_ENCENDIDO=1 en la orden: así los avisos salen al Mailpit de la pila " +
        "y corren las specs *.encendido.",
    );
  }
  if (!env.CRON_SECRET) {
    faltas.push(
      "TIENDA_ENCENDIDA=1 necesita CRON_SECRET (cualquier valor desechable) en la orden.",
    );
  }
  // Con la tienda encendida los avisos se encolan de verdad: sin Resend, los que salgan van al
  // Mailpit de la pila (playwright.config.ts). Nunca un correo real a una dirección de prueba.
  if (env.RESEND_API_KEY !== "") {
    faltas.push(
      "TIENDA_ENCENDIDA=1 necesita RESEND_API_KEY vacía en la orden (RESEND_API_KEY= npx playwright …).",
    );
  }
  return faltas;
}

/** La hora de arranque de un proceso según `ps` (macOS y Linux), o null si no existe. */
export function arranqueDe(pid: number): string | null {
  const r = spawnSync("ps", ["-o", "lstart=", "-p", String(pid)], {
    encoding: "utf8",
    env: { ...process.env, LC_ALL: "C" },
  });
  if (r.status !== 0) return null;
  const hora = r.stdout.trim().replace(/\s+/g, " ");
  return hora || null;
}

function existe(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * ¿Sigue viva la corrida que encendió? Su pid existe y arrancó a la hora que anotó. Sin hora (un
 * respaldo de antes de B7-bis), solo se mira el pid.
 */
export function vive(
  pid: number,
  arranque: string | null | undefined,
): boolean {
  if (!existe(pid)) return false;
  if (!arranque) return true;
  return arranqueDe(pid) === arranque.trim().replace(/\s+/g, " ");
}
