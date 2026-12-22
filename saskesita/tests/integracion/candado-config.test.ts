/**
 * B7 T5 · El candado de la configuración global de las E2E (tests/helpers/candado.ts), contra la
 * base local. Lo que necesitan tests/fixtures.ts y las specs que cambian la configuración por el
 * panel (config-dinero.dinero.spec.ts, el CRUD de categorías):
 *  - con pruebas en curso (compartido), el exclusivo espera a que acaben;
 *  - con un exclusivo esperando, un compartido nuevo de OTRA conexión espera detrás (no lo deja
 *    esperando para siempre);
 *  - la misma conexión que ya lo tiene lo vuelve a tomar sin esperar (`conCandadoConfig()` dentro
 *    de una prueba no se traba con el exclusivo que espera);
 *  - fuera de una prueba (`asegurarConfig()` en un beforeAll) no se le acaba el tiempo al gancho:
 *    antes de esperar detrás de un exclusivo le pide 10 minutos más (revisión de T5: el gancho
 *    tiene 30 s y el exclusivo espera a la prueba más larga en curso, hasta 200 s);
 *  - sin conexión del worker (Vitest), `conCandadoConfig()` corre sin candado.
 * Usa una clave propia de la corrida: no estorba a una suite de Playwright que corra a la vez.
 */
import { Client } from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";
import { conCandadoConfig, fijarConexionCandados, tomarCandadoConfig } from "../helpers/candado";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { DB_URL } from "../helpers/limpieza";

const HAY_DB = credencialesPresentes();
const CLAVE = `e2e:prueba-candado-${MARCA}`;
const abiertas: Client[] = [];

async function conexion(): Promise<Client> {
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  abiertas.push(c);
  return c;
}

/** ¿La promesa ya se resolvió? (le da 300 ms a Postgres para conceder el candado). */
async function resuelta(p: Promise<unknown>): Promise<boolean> {
  return Promise.race([p.then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), 300))]);
}

/** Lo que tests/fixtures.ts le pasa de Playwright: el gancho en curso, con sus 30 s. */
function gancho(timeout = 30_000) {
  const info = { timeout, setTimeout: vi.fn((ms: number) => void (info.timeout = ms)) };
  return info;
}

describe.skipIf(!HAY_DB)("Integración · candado de la configuración global de las E2E (B7 T5)", () => {
  afterEach(async () => {
    fijarConexionCandados(null);
    while (abiertas.length) await abiertas.pop()!.end();
  });

  it("el exclusivo espera a las pruebas en curso y un compartido nuevo espera detrás de él", async () => {
    const [prueba, panel, otra] = [await conexion(), await conexion(), await conexion()];
    const soltarPrueba = await tomarCandadoConfig(prueba, "compartido", CLAVE);

    const exclusivo = tomarCandadoConfig(panel, "exclusivo", CLAVE);
    expect(await resuelta(exclusivo)).toBe(false);
    const nueva = tomarCandadoConfig(otra, "compartido", CLAVE);
    expect(await resuelta(nueva)).toBe(false);

    await soltarPrueba();
    const soltarPanel = await exclusivo;
    expect(await resuelta(nueva)).toBe(false);

    await soltarPanel();
    await (await nueva)();
  });

  it("la conexión que ya lo tiene lo vuelve a tomar aunque un exclusivo espere (conCandadoConfig dentro de una prueba)", async () => {
    const [worker, panel] = [await conexion(), await conexion()];
    const soltarPrueba = await tomarCandadoConfig(worker, "compartido", CLAVE);
    const exclusivo = tomarCandadoConfig(panel, "exclusivo", CLAVE);
    expect(await resuelta(exclusivo)).toBe(false);

    const info = gancho();
    fijarConexionCandados(worker, () => info);
    expect(await conCandadoConfig(async () => "escrito", CLAVE)).toBe("escrito");
    // No esperó: no le pidió más tiempo a nadie.
    expect(info.setTimeout).not.toHaveBeenCalled();
    // Lo devolvió: el worker sigue con el de su prueba y el exclusivo sigue esperando.
    expect(await resuelta(exclusivo)).toBe(false);

    await soltarPrueba();
    await (await exclusivo)();
  });

  it("fuera de una prueba no se le acaba el tiempo al gancho: con un exclusivo delante, pide 10 minutos más y espera", async () => {
    const [worker, panel] = [await conexion(), await conexion()];
    const info = gancho();
    fijarConexionCandados(worker, () => info);

    // Libre: lo toma sin esperar y el gancho se queda con sus 30 s.
    expect(await conCandadoConfig(async () => "libre", CLAVE)).toBe("libre");
    expect(info.setTimeout).not.toHaveBeenCalled();

    const soltarPanel = await tomarCandadoConfig(panel, "exclusivo", CLAVE);
    const escrito = conCandadoConfig(async () => "escrito", CLAVE);
    expect(await resuelta(escrito)).toBe(false);
    // Antes de ponerse a esperar ya le pidió el tiempo al gancho, una sola vez.
    expect(info.setTimeout).toHaveBeenCalledExactlyOnceWith(30_000 + 600_000);
    await soltarPanel();
    expect(await escrito).toBe("escrito");
    // Y lo soltó: el exclusivo vuelve a entrar sin esperar.
    const otraVez = tomarCandadoConfig(panel, "exclusivo", CLAVE);
    expect(await resuelta(otraVez)).toBe(true);
    await (await otraVez)();
  });

  it("sin tiempo límite en el gancho, o fuera de un gancho, espera igual sin tocar nada", async () => {
    const [worker, panel] = [await conexion(), await conexion()];
    const sinLimite = gancho(0);
    for (const info of [
      () => sinLimite,
      () => {
        throw new Error("test.info() can only be called while test is running");
      },
    ]) {
      fijarConexionCandados(worker, info);
      const soltarPanel = await tomarCandadoConfig(panel, "exclusivo", CLAVE);
      const escrito = conCandadoConfig(async () => "escrito", CLAVE);
      expect(await resuelta(escrito)).toBe(false);
      await soltarPanel();
      expect(await escrito).toBe("escrito");
    }
    // Un tiempo de 0 es «sin límite»: sumarle algo le pondría uno.
    expect(sinLimite.setTimeout).not.toHaveBeenCalled();
  });

  it("sin conexión del worker (Vitest) corre sin candado", async () => {
    const panel = await conexion();
    const soltarPanel = await tomarCandadoConfig(panel, "exclusivo", CLAVE);
    fijarConexionCandados(null);
    expect(await conCandadoConfig(async () => "escrito", CLAVE)).toBe("escrito");
    await soltarPanel();
  });
});
