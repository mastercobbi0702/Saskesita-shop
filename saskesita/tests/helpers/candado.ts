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
