/**
 * B7 T2 (decisión M11, §1.3-15) · Los ayudantes que encienden la tienda en la base LOCAL.
 *
 * - `encenderTienda()` / `apagarTienda()` (tests/helpers/encendido.ts), de las specs
 *   `*.encendido.spec.ts`: con la tienda ya encendida (la pasada `TIENDA_ENCENDIDA=1`)
 *   `apagarTienda()` regresa lo que había, no la apaga a la fuerza; y cada `apagarTienda()`
 *   regresa lo de su `encenderTienda()`, aunque vayan anidados.
 * - `encenderSuite()` / `apagarSuite()` (tests/helpers/suite-encendida.ts), el globalSetup y el
 *   globalTeardown de Playwright con `TIENDA_ENCENDIDA=1`: encienden con el activar real
 *   (`0036_activar.sql`, los mismos permisos que producción encendida) y al terminar dejan la
 *   huella y la configuración como estaban. Una corrida a medias se detecta.
 *   B7-quater T2: mientras corre, los jobs de pg_cron de la tienda quedan en pausa (en la pila local
 *   liberar-reservas corre a los :00 y los recordatorios a los :15, a media corrida) y al apagar,
 *   también tras una corrida cortada, vuelven como estaban.
 *
 * Confirma cambios en la configuración global y enciende la base de verdad: corre SOLA.
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/encendido-ayudantes.test.ts
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import { afterEach, describe, expect, it } from "vitest";
import { credencialesPresentes } from "../helpers/entorno";
import { apagarTienda, encenderTienda } from "../helpers/encendido";
import { huella, JOBS_ENCENDIDO } from "../helpers/encendido-bd";
import { DB_URL } from "../helpers/limpieza";
import { arranqueDe, puertoDbLocal } from "../helpers/guardas-encendida";
import { apagarSuite, CLAVES_ENCENDIDO, encenderSuite, VERSION_SUITE } from "../helpers/suite-encendida";

const ACTIVA = credencialesPresentes() && process.env.PRUEBA_ENCENDIDO === "1";
const SASKESITA = fileURLToPath(new URL("../../", import.meta.url));
const ARCHIVO = join(SASKESITA, "node_modules", ".cache", "suite-encendida-prueba.json");
/** Sin servidor de la tienda en Vitest: no hay etiqueta `config` que invalidar. */
const sinServidor = async () => {};
const CLAVES_TIENDA = ["pedido_confiable", "proveedor", "tiempos_entrega", "tarifas_envio_desde_4", "avisos"];

async function conPg<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

type Fila = { clave: string; valor: unknown };

const leer = (claves: string[]) =>
  conPg(async (c) =>
    (
      await c.query<Fila>("select clave, valor from public.configuracion where clave = any($1) order by clave", [claves])
    ).rows,
  );

async function escribir(filas: Fila[]): Promise<void> {
  await conPg(async (c) => {
    for (const { clave, valor } of filas) {
      await c.query("update public.configuracion set valor = $2::jsonb where clave = $1", [clave, JSON.stringify(valor)]);
    }
  });
}

describe.skipIf(!ACTIVA)("Integración · ayudantes del encendido (B7 T2)", () => {
  afterEach(async () => {
    // Si una prueba se cae con la suite encendida, la base local no se queda así.
    if (existsSync(ARCHIVO)) {
      const r = JSON.parse(readFileSync(ARCHIVO, "utf8")) as { pid: number };
      writeFileSync(ARCHIVO, JSON.stringify({ ...r, pid: process.pid }));
      await apagarSuite({ archivo: ARCHIVO, revalidar: sinServidor });
    }
  });

  it("con la tienda ya encendida, encenderTienda() y luego apagarTienda() la dejan encendida tal cual", async () => {
    const original = await leer(CLAVES_TIENDA);
    try {
      await conPg(async (c) => {
        await c.query(
          `update public.configuracion set valor = '{"activo": true, "activado_en": "2027-01-15T16:00:00.000Z"}'
            where clave = 'pedido_confiable'`,
        );
        await c.query(
          `update public.configuracion set valor = '{"pausado": true, "correos_tienda": ["tienda-qa@saskesita.test"]}'
            where clave = 'avisos'`,
        );
      });
      const encendida = await leer(CLAVES_TIENDA);

      await encenderTienda({ revalidar: sinServidor });
      await apagarTienda({ revalidar: sinServidor });

      expect(await leer(CLAVES_TIENDA)).toEqual(encendida);
    } finally {
      await escribir(original);
    }
  });

  it("anidados: cada apagarTienda() regresa lo de su encenderTienda()", async () => {
    const original = await leer(CLAVES_TIENDA);
    try {
      await encenderTienda({ revalidar: sinServidor });
      const encendida = await leer(CLAVES_TIENDA);
      await encenderTienda({ revalidar: sinServidor });
      await apagarTienda({ revalidar: sinServidor });
      expect(await leer(CLAVES_TIENDA), "el apagado de dentro regresa a la encendida de fuera").toEqual(encendida);
      await apagarTienda({ revalidar: sinServidor });
      expect(await leer(CLAVES_TIENDA), "el de fuera regresa a como estaba").toEqual(original);
    } finally {
      await escribir(original);
    }
  });

  it("encenderSuite() enciende con el activar real y apagarSuite() deja la huella y la configuración como estaban", async () => {
    const antes = await conPg(huella);
    expect(antes.activo, "la base local debe empezar apagada").toBe(false);
    const config = await leer(CLAVES_ENCENDIDO);

    await encenderSuite({ archivo: ARCHIVO, revalidar: sinServidor });
    expect(existsSync(ARCHIVO)).toBe(true);
    const h = await conPg(huella);
    expect(h.activo).toBe(true);
    expect(Object.values(h.permisos), "los permisos de producción encendida").toEqual(Array(8).fill(false));
    expect(h.politicas).toEqual({});

    await apagarSuite({ archivo: ARCHIVO, revalidar: sinServidor });
    expect(existsSync(ARCHIVO)).toBe(false);
    expect(await conPg(huella)).toEqual(antes);
    expect(await leer(CLAVES_ENCENDIDO)).toEqual(config);
    const quedan = await conPg(
      async (c) =>
        (await c.query("select 1 from public.terminos_versiones where version = $1", [VERSION_SUITE])).rowCount,
    );
    expect(quedan, "la versión de Términos de la suite se borra").toBe(0);
  }, 60_000);

  it("una corrida a medias de otro proceso: aborta sin tocar nada; si su proceso ya no vive, la apaga y aborta", async () => {
    const antes = await conPg(huella);
    await encenderSuite({ archivo: ARCHIVO, revalidar: sinServidor });
    const r = JSON.parse(readFileSync(ARCHIVO, "utf8")) as { pid: number; arranque?: string };
    expect(r.pid).toBe(process.pid);
    // B7-bis T2: anota también cuándo arrancó el proceso que encendió.
    expect(r.arranque).toBe(arranqueDe(process.pid));

    // El globalTeardown de otra corrida no apaga lo que no encendió.
    writeFileSync(ARCHIVO, JSON.stringify({ ...r, pid: process.ppid, arranque: arranqueDe(process.ppid) }));
    await apagarSuite({ archivo: ARCHIVO, revalidar: sinServidor });
    expect((await conPg(huella)).activo, "sigue encendida: es de otra corrida").toBe(true);

    // Con su proceso vivo (otra corrida en curso), aborta sin tocar nada y dice cómo salir.
    await expect(encenderSuite({ archivo: ARCHIVO, revalidar: sinServidor })).rejects.toThrow(
      new RegExp(`en curso[\\s\\S]*kill ${process.ppid}`),
    );
    expect((await conPg(huella)).activo).toBe(true);
    expect(existsSync(ARCHIVO)).toBe(true);

    // B7-bis T2: el mismo pid con otra hora de arranque es otro programa (el sistema reusó el
    // número, p. ej. tras reiniciar): la corrida se cortó; la apaga con su respaldo y aborta.
    writeFileSync(ARCHIVO, JSON.stringify({ ...r, pid: process.ppid, arranque: "Thu Jan  1 00:00:00 1970" }));
    await expect(encenderSuite({ archivo: ARCHIVO, revalidar: sinServidor })).rejects.toThrow(/a medias/);
    expect(existsSync(ARCHIVO)).toBe(false);
    expect(await conPg(huella)).toEqual(antes);

    // Con su proceso muerto (una corrida cortada), igual.
    await encenderSuite({ archivo: ARCHIVO, revalidar: sinServidor });
    writeFileSync(ARCHIVO, JSON.stringify({ ...r, pid: 2 ** 22 + 7 }));
    await expect(encenderSuite({ archivo: ARCHIVO, revalidar: sinServidor })).rejects.toThrow(/a medias/);
    expect(existsSync(ARCHIVO)).toBe(false);
    expect(await conPg(huella)).toEqual(antes);
  }, 120_000);

  it("B7-quater T2: con la suite encendida los jobs de pg_cron de la tienda no corren; al apagar (aun tras una corrida cortada) vuelven como estaban", async () => {
    const jobs = () =>
      conPg(
        async (c) =>
          (
            await c.query<{ jobname: string; active: boolean }>(
              "select jobname, active from cron.job where jobname like '%-saskesita' order by jobname",
            )
          ).rows,
      );
    const antes = await jobs();
    expect(antes.length, "la pila local trae los jobs de las migraciones").toBeGreaterThan(0);

    await encenderSuite({ archivo: ARCHIVO, revalidar: sinServidor });
    const encendida = await jobs();
    // Existen (el activar los exige y programa el de los avisos), pero ninguno se lanza.
    expect(encendida.map((j) => j.jobname)).toEqual([...JOBS_ENCENDIDO].sort());
    expect(encendida.filter((j) => j.active), "ningún job activo mientras corre la suite").toEqual([]);
    // Lo anotado en el respaldo es lo que se pausó: con eso se devuelven aunque la corrida se corte.
    const r = JSON.parse(readFileSync(ARCHIVO, "utf8")) as { jobsPausados?: string[] };
    expect([...(r.jobsPausados ?? [])].sort()).toEqual([...JOBS_ENCENDIDO].sort());

    await apagarSuite({ archivo: ARCHIVO, revalidar: sinServidor });
    expect(await jobs()).toEqual(antes);

    // Una corrida cortada (su proceso ya no vive): la siguiente apaga con el respaldo y los devuelve.
    await encenderSuite({ archivo: ARCHIVO, revalidar: sinServidor });
    const cortada = JSON.parse(readFileSync(ARCHIVO, "utf8")) as Record<string, unknown>;
    writeFileSync(ARCHIVO, JSON.stringify({ ...cortada, pid: 2 ** 22 + 7 }));
    await expect(encenderSuite({ archivo: ARCHIVO, revalidar: sinServidor })).rejects.toThrow(/a medias/);
    expect(await jobs()).toEqual(antes);
  }, 120_000);

  it("con una SUPABASE_DB_URL que no es la pila local, ni enciende ni apaga (B7-bis T2)", async () => {
    const antes = await conPg(huella);
    // Otro puerto que el [db] de supabase/config.toml (en el CI la pila usa el 54322; en la Mac de
    // la fase 7a, el 54332 y el 54322 es de otro proyecto). La guarda la rechaza sin conectarse.
    const ajena = `postgresql://postgres:postgres@127.0.0.1:${puertoDbLocal() + 10}/postgres`;
    await expect(encenderSuite({ archivo: ARCHIVO, revalidar: sinServidor, dbUrl: ajena })).rejects.toThrow(
      /solo enciende la base de la pila local/,
    );
    expect(existsSync(ARCHIVO)).toBe(false);
    writeFileSync(ARCHIVO, JSON.stringify({ pid: process.pid }));
    try {
      await expect(apagarSuite({ archivo: ARCHIVO, revalidar: sinServidor, dbUrl: ajena })).rejects.toThrow(
        /solo enciende la base de la pila local/,
      );
      expect(existsSync(ARCHIVO), "no tocó el respaldo").toBe(true);
    } finally {
      rmSync(ARCHIVO, { force: true });
    }
    expect(await conPg(huella)).toEqual(antes);
  });

  it("si la versión de Términos de la suite ya existe, encenderSuite() aborta sin tocarla", async () => {
    // Fixtures como terminosConL2 (tests/helpers/preventas-bd.ts) dejan versiones fijas y
    // reusables en la base: la de la suite no debe chocar con ellas ni borrar una que no creó.
    const antes = await conPg(huella);
    await conPg((c) =>
      c.query(
        `insert into public.terminos_versiones (version, publicado_en, texto, sha256, incluye_pena_l2)
         values ($1, '1999-06-30', 'Términos ajenos a la suite', repeat('b', 64), false)`,
        [VERSION_SUITE],
      ),
    );
    try {
      await expect(encenderSuite({ archivo: ARCHIVO, revalidar: sinServidor })).rejects.toThrow(
        new RegExp(`versión ${VERSION_SUITE.replace(".", "\\.")} de Términos ya existe`),
      );
      expect(existsSync(ARCHIVO)).toBe(false);
      expect(await conPg(huella)).toEqual(antes);
      const [fila] = await conPg(
        async (c) =>
          (await c.query<{ texto: string }>("select texto from public.terminos_versiones where version = $1", [VERSION_SUITE]))
            .rows,
      );
      expect(fila?.texto, "la versión ajena sigue ahí").toBe("Términos ajenos a la suite");
    } finally {
      // terminos_versiones es inmutable (trigger): se borra con los triggers apagados.
      await conPg(async (c) => {
        await c.query("begin");
        await c.query("set local session_replication_role = replica");
        await c.query("delete from public.terminos_versiones where version = $1 and texto = 'Términos ajenos a la suite'", [
          VERSION_SUITE,
        ]);
        await c.query("commit");
      });
    }
  }, 60_000);

  it("si la base ya está encendida (un ensayo a medias), encenderSuite() aborta sin respaldar", async () => {
    const original = await leer(["pedido_confiable"]);
    try {
      await conPg((c) =>
        c.query(`update public.configuracion set valor = valor || '{"activo": true}' where clave = 'pedido_confiable'`),
      );
      // B7-bis T2: sin el respaldo del ensayo, dice cómo dejarla como al principio de verdad.
      await expect(encenderSuite({ archivo: ARCHIVO, revalidar: sinServidor })).rejects.toThrow(
        /npx supabase db reset[\s\S]*sembrar-qa/,
      );
      expect(existsSync(ARCHIVO)).toBe(false);
    } finally {
      await escribir(original);
      rmSync(ARCHIVO, { force: true });
    }
  });
});
