/**
 * Candado entre specs que cambian la misma fila GLOBAL (B7 T1).
 *
 * `test.describe.configure({ mode: "serial" })` solo ordena las pruebas de un archivo. Dos
 * archivos que cambian lo mismo corren en workers distintos y se pisan: portada.dinero.spec.ts
 * y portada-panel.dinero.spec.ts cambian el destacado del héroe, y cada una regresa el suyo al
 * terminar en medio de la otra. Con un candado consultivo de Postgres, en una conexión propia,
 * la segunda espera a que la primera lo suelte. Se suelta en el `finally` del afterAll
 * (tests/unit/candado-e2e.test.ts): si la limpieza lanza, la otra spec no espera de más.
 */
import { Client } from "pg";
import { DB_URL } from "./limpieza";

/** Toma el candado `nombre` (espera si otro lo tiene) y devuelve con qué soltarlo. */
export async function tomarCandado(nombre: string): Promise<() => Promise<void>> {
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  await c.query("select pg_advisory_lock(hashtext($1))", [`e2e:${nombre}`]);
  // Al cerrar la conexión, Postgres suelta el candado aunque la prueba haya fallado.
  return () => c.end();
}

/**
 * B7 T5 · Candado de la configuración GLOBAL que leen casi todas las E2E: tarifas de envío, envío
 * gratis, datos bancarios y las categorías del menú de la tienda. Un candado entre dos specs no
 * alcanza: decenas de specs compran con Estafeta y esperan $200, o pintan el menú y la CLABE.
 *
 * - tests/fixtures.ts lo toma COMPARTIDO alrededor de cada prueba (con sus beforeEach y afterEach),
 *   en una sola conexión por worker.
 * - La spec que cambia esa configuración por el panel lo toma EXCLUSIVO con
 *   `test.use({ configGlobal: "exclusivo" })`: espera a que acaben las pruebas en curso de los
 *   otros workers, y las que empiezan después esperan a que ella acabe (Postgres no deja pasar un
 *   compartido nuevo por delante de un exclusivo que espera). Lo que cambia lo devuelve dentro de
 *   la misma prueba.
 * - Los ayudantes que escriben esa configuración también fuera de una prueba (`asegurarConfig()`
 *   en un beforeAll) la escriben dentro de `conCandadoConfig()`, en la MISMA conexión del worker:
 *   dentro de una prueba ese worker ya tiene el candado y Postgres se lo vuelve a dar sin esperar.
 *   En otra conexión se trabaría: su compartido esperaría detrás del exclusivo en la cola, el
 *   exclusivo esperaría a la prueba y la prueba a su ayudante, sin que Postgres lo vea.
 *
 * En Vitest no hay conexión del worker: `conCandadoConfig()` corre sin candado.
 */
export type ModoCandado = "compartido" | "exclusivo";

export const CANDADO_CONFIG = "e2e:configuracion-global";

/** Toma el candado de la configuración en `c` y devuelve con qué soltarlo. `clave`, para sus pruebas. */
export async function tomarCandadoConfig(
  c: Client,
  modo: ModoCandado,
  clave: string = CANDADO_CONFIG,
): Promise<() => Promise<void>> {
  const [tomar, soltar] =
    modo === "exclusivo"
      ? ["pg_advisory_lock", "pg_advisory_unlock"]
      : ["pg_advisory_lock_shared", "pg_advisory_unlock_shared"];
  await c.query(`select ${tomar}(hashtext($1))`, [clave]);
  return async () => {
    await c.query(`select ${soltar}(hashtext($1))`, [clave]);
  };
}

let conexionDelWorker: Client | null = null;

/** La conexión de los candados de este worker: la abre y la cierra tests/fixtures.ts. */
export function fijarConexionCandados(c: Client | null): void {
  conexionDelWorker = c;
}

/** Corre `fn` con el candado de la configuración compartido (sin conexión del worker, sin candado). */
export async function conCandadoConfig<T>(fn: () => Promise<T>, clave: string = CANDADO_CONFIG): Promise<T> {
  const c = conexionDelWorker;
  if (!c) return fn();
  const soltar = await tomarCandadoConfig(c, "compartido", clave);
  try {
    return await fn();
  } finally {
    await soltar();
  }
}
