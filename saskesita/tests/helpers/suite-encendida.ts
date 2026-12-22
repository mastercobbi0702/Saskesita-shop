/**
 * B7 T2 (decisión M11, §1.3-15) · Toda la suite de Playwright con la tienda encendida y los
 * permisos reales del activar. Con `TIENDA_ENCENDIDA=1`, playwright.config.ts registra
 * tests/global-encendida.ts (globalSetup → `encenderSuite`) y tests/global-encendida-fin.ts
 * (globalTeardown → `apagarSuite`).
 *
 * - `encenderSuite`: guarda en `node_modules/.cache/suite-encendida.json` lo que va a tocar
 *   (`respaldarEncendido`), siembra las compuertas con valores de prueba (`prepararCompuertas`,
 *   nunca datos reales de la dueña) con la bandeja de avisos en pausa, corre el activar real
 *   (`supabase/snippets/0036_activar.sql`, el mismo del ensayo y de producción: quita a anon y
 *   authenticated `crear_pedido` y compañía, y la subida vieja de comprobantes) e invalida `config` y `legales`.
 * - `apagarSuite`: corre `supabase/reversa/0036_desactivar.sql` (devuelve los grants y las
 *   políticas), restaura las claves guardadas y borra las que no existían (`restaurarEncendido`),
 *   borra el archivo e invalida `config` y `legales`. Solo apaga lo que encendió su propio proceso.
 *
 * Una corrida cortada deja la base encendida y el archivo. La siguiente lo detecta y aborta: si el
 * proceso que la encendió ya no vive, antes la apaga con su respaldo (vuelve a correr la suite);
 * si vive, no toca nada (otra corrida está en curso). Con la base ya encendida sin archivo (un
 * ensayo a medias) aborta: se apaga con `PRUEBA_ENSAYO=desactivar` (tests/integracion/ensayo-encendido.test.ts).
 *
 * B7-quater T2: después del activar (que los exige activos), los jobs `*-saskesita` de pg_cron quedan en
 * PAUSA mientras corre la suite (`cron.alter_job(…, active := false)`): en la pila local liberar-reservas
 * corre a los :00 y los recordatorios a los :15, y a media corrida podían cancelar o recorrer plazos de
 * pedidos que otras pruebas estaban revisando. Los que se pausan quedan anotados en el respaldo ANTES de pausarlos
 * (`jobsPausados`) y `apagarSuite` los reactiva antes de restaurar, también la corrida que limpia una cortada.
 *
 * B7-bis T2: solo la base de la pila local (`exigirBaseLocal`, tests/helpers/guardas-encendida.ts);
 * «vive» compara el pid Y su hora de arranque (un pid que el sistema le dio a otro programa no es la
 * corrida), y cada mensaje dice cómo salir de verdad.
 *
 * `respaldarEncendido` y `restaurarEncendido` también los usa el ensayo con commit.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { Client } from "pg";
import { huella, JOBS_ENCENDIDO, leerSql, prepararCompuertas, type Huella } from "./encendido-bd";
import { arranqueDe, exigirBaseLocal, vive } from "./guardas-encendida";
import { DB_URL } from "./limpieza";

// __dirname: Playwright carga este archivo como CommonJS (ver encendido-bd.ts).
const SASKESITA = join(__dirname, "..", "..");
export const ARCHIVO_SUITE = join(SASKESITA, "node_modules", ".cache", "suite-encendida.json");
/** El respaldo del ensayo con commit (tests/integracion/ensayo-encendido.test.ts). */
const ARCHIVO_ENSAYO = join(SASKESITA, "node_modules", ".cache", "ensayo-0036.json");

/** Las claves que tocan `prepararCompuertas` y el activar; el apagado regresa su valor. */
export const CLAVES_ENCENDIDO = [
  "pedido_confiable",
  "compensaciones_preventa",
  "proveedor",
  "tiempos_entrega",
  "tarifas_envio_desde_4",
  "avisos",
  "datos_bancarios",
  // El encendido borra textos_legales.politica_preventa y la desactivación no lo devuelve.
  "textos_legales",
  // prepararCompuertas los siembra (B6 T7): el correo y el WhatsApp iguales al proveedor (D/H05)
  // y el Aviso de privacidad publicado. Si el aviso no existía, el apagado lo borra.
  "contacto",
  "legal_aviso_privacidad",
];

/**
 * La versión de Términos que publica la suite. No choca con la del ensayo (0.0) ni con las
 * fijas y reusables de `terminosConL2` (0.1 y 0.2, tests/helpers/preventas-bd.ts), que la
 * pasada apagada deja en la base.
 */
export const VERSION_SUITE = "0.7";
const PRUEBA_SUITE = "prueba:suite-encendida-";

export interface RespaldoEncendido {
  /** now() de la base: su reloj no es el de la Mac (a veces va ~90 s atrás). */
  inicio: string;
  huella: Huella;
  config: { clave: string; valor: unknown }[];
  productosSinFecha: string[];
  /** Activos sin país que prepararCompuertas completa (B2 T9); el apagado los regresa a null. */
  productosSinPais?: string[];
  jobsInactivos: string[];
  jobAvisosCreado: boolean;
}

interface RespaldoSuite extends RespaldoEncendido {
  /** El proceso que encendió (el runner de Playwright): solo él apaga. */
  pid: number;
  /** B7-quater T2: los jobs de pg_cron que la suite pausó; el apagado los reactiva. */
  jobsPausados?: string[];
  /** Su hora de arranque (`ps -o lstart=`): con el pid, dice si sigue vivo (B7-bis T2). */
  arranque?: string | null;
}

/** Lo que el encendido va a tocar, leído antes de tocarlo. */
export async function respaldarEncendido(c: Client): Promise<RespaldoEncendido> {
  const lista = async (sql: string, params: unknown[] = []) =>
    (await c.query<{ v: string }>(sql, params)).rows.map((r) => r.v);
  return {
    inicio: (await c.query<{ v: string }>("select now()::text as v")).rows[0].v,
    huella: await huella(c),
    config: (
      await c.query<{ clave: string; valor: unknown }>(
        "select clave, valor from public.configuracion where clave = any($1)",
        [CLAVES_ENCENDIDO],
      )
    ).rows,
    productosSinFecha: await lista(
      "select id::text as v from public.productos where es_preventa and fecha_estimada_llegada is null",
    ),
    productosSinPais: await lista(
      "select id::text as v from public.productos where estado = 'activo' and coalesce(btrim(pais_origen), '') = ''",
    ),
    jobsInactivos: await lista("select jobname as v from cron.job where jobname = any($1) and not active", [
      JOBS_ENCENDIDO,
    ]),
    jobAvisosCreado: !(await c.query("select 1 from cron.job where jobname = 'avisos-saskesita'")).rowCount,
  };
}

/**
 * Apaga con `0036_desactivar.sql` y deja la base como estaba según `r`. `version` y `clavePrueba`
 * son las que se le pasaron a `prepararCompuertas`; `etiqueta` queda en `ultimo_error` de los
 * avisos que se encolaron mientras estuvo encendida y no salieron.
 */
export async function restaurarEncendido(
  c: Client,
  r: RespaldoEncendido,
  o: { version: string; clavePrueba: string; etiqueta: string },
): Promise<void> {
  await c.query(leerSql("supabase/reversa/0036_desactivar.sql"));

  // terminos_versiones es inmutable (trigger): la limpieza va con los triggers apagados.
  await c.query("begin");
  try {
    await c.query("set local session_replication_role = replica");
    for (const { clave, valor } of r.config) {
      await c.query("update public.configuracion set valor = $2::jsonb where clave = $1", [clave, JSON.stringify(valor)]);
    }
    // Las claves que el encendido creó (no estaban en el respaldo) se borran.
    await c.query("delete from public.configuracion where clave = any($1) and not (clave = any($2))", [
      CLAVES_ENCENDIDO,
      r.config.map((x) => x.clave),
    ]);
    await c.query("update public.productos set fecha_estimada_llegada = null where id = any($1::uuid[])", [
      r.productosSinFecha,
    ]);
    await c.query("update public.productos set pais_origen = null where id = any($1::uuid[])", [
      r.productosSinPais ?? [],
    ]);
    // Con replica tampoco se revisan las llaves foráneas: primero se sueltan los pedidos que se
    // crearon con la versión de prueba, para no dejar referencias rotas.
    await c.query("update public.pedidos set version_terminos = null where version_terminos = $1", [o.version]);
    await c.query("delete from public.terminos_versiones where version = $1", [o.version]);
    await c.query("delete from public.avisos where tipo = 'prueba' and clave_idem like $1", [`${o.clavePrueba}%`]);
    await c.query("delete from public.avisos where clave_idem like 'act:%' and creado_en >= $1", [r.inicio]);
    // Lo que se encoló con la tienda encendida no debe salir después.
    await c.query(
      `update public.avisos set descartado_en = now(), ultimo_error = $2
        where creado_en >= $1 and enviado_en is null and descartado_en is null`,
      [r.inicio, o.etiqueta],
    );
    // Si el encendido se cayó antes de programarlo, no hay job que quitar.
    if (r.jobAvisosCreado) {
      await c.query("select cron.unschedule(jobid) from cron.job where jobname = 'avisos-saskesita'");
    }
    await c.query("select cron.alter_job(jobid, active := false) from cron.job where jobname = any($1)", [
      r.jobsInactivos,
    ]);
    await c.query("commit");
  } catch (e) {
    await c.query("rollback");
    throw e;
  }
}

async function conPg<T>(dbUrl: string, fn: (c: Client) => Promise<T>): Promise<T> {
  const c = new Client({ connectionString: dbUrl });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

const leerRespaldo = (archivo: string) => JSON.parse(readFileSync(archivo, "utf8")) as RespaldoSuite;

interface Opciones {
  /** El respaldo de la corrida; por omisión `ARCHIVO_SUITE`. */
  archivo?: string;
  /** Invalida las etiquetas `config` y `legales` del servidor de la suite. */
  revalidar: () => Promise<void>;
  /** La base; por omisión `DB_URL`. Solo la de la pila local (`exigirBaseLocal`). */
  dbUrl?: string;
}

/** Cómo apagar la base que alguien más dejó encendida (B7-bis T2: los pasos de verdad). */
function comoApagarlaSinRespaldo(): string {
  if (existsSync(ARCHIVO_ENSAYO)) {
    return (
      "Es un ensayo a medias (node_modules/.cache/ensayo-0036.json): apágala con " +
      "PRUEBA_ENSAYO=desactivar npx vitest run --project integracion tests/integracion/ensayo-encendido.test.ts " +
      "y vuelve a correr la suite."
    );
  }
  return (
    "No hay respaldo de un ensayo (node_modules/.cache/ensayo-0036.json) que diga cómo estaba: la dejó así otra " +
    "cosa (¿una spec *.encendido o un ensayo que se cortó?). Para dejarla como al principio: npx supabase db reset, " +
    "node scripts/sembrar-qa.mjs y el proyecto setup de Playwright (--project=setup); luego vuelve a correr la suite."
  );
}

/** globalSetup de `TIENDA_ENCENDIDA=1`: enciende la base local con el activar real. */
export async function encenderSuite({ archivo = ARCHIVO_SUITE, revalidar, dbUrl = DB_URL }: Opciones): Promise<void> {
  exigirBaseLocal(dbUrl);
  if (existsSync(archivo)) {
    const previo = leerRespaldo(archivo);
    if (vive(previo.pid, previo.arranque)) {
      throw new Error(
        `Otra corrida con la tienda encendida está en curso (proceso ${previo.pid}, que arrancó ` +
          `${previo.arranque ?? "a una hora que no se anotó"}; ${archivo}). No se tocó nada: espera a que ` +
          `termine o detenla (kill ${previo.pid}); la siguiente corrida verá que ya no vive, apagará la base ` +
          "con su respaldo y te pedirá volver a correr la suite.",
      );
    }
    await apagarSuite({ archivo, revalidar, dbUrl, aunqueSeaDeOtra: true });
    throw new Error(
      `Quedó a medias una corrida con la tienda encendida (${archivo}). ` +
        "Ya se apagó con su respaldo y la base quedó como estaba: vuelve a correr la suite.",
    );
  }

  await conPg(dbUrl, async (c) => {
    if ((await huella(c)).activo) {
      throw new Error(
        "La base local ya está encendida y la suite encendida empieza apagada para dejarla como estaba. " +
          "No se tocó nada. " +
          comoApagarlaSinRespaldo(),
      );
    }
    // El apagado borra la versión de la suite: si ya existe, no es suya y no se toca.
    if ((await c.query("select 1 from public.terminos_versiones where version = $1", [VERSION_SUITE])).rowCount) {
      throw new Error(
        `La versión ${VERSION_SUITE} de Términos ya existe en la base local y la suite la publica y la borra. ` +
          "No se tocó nada: quítala a mano (es de pruebas) o cambia VERSION_SUITE.",
      );
    }
    const r: RespaldoSuite = { ...(await respaldarEncendido(c)), pid: process.pid, arranque: arranqueDe(process.pid) };
    mkdirSync(dirname(archivo), { recursive: true });
    writeFileSync(archivo, JSON.stringify(r, null, 2));
  });

  try {
    await conPg(dbUrl, async (c) => {
      await c.query("begin");
      try {
        await prepararCompuertas(c, { version: VERSION_SUITE, clavePrueba: PRUEBA_SUITE });
        // Con la tienda encendida los avisos se encolan de verdad y el job de 5 minutos queda
        // activo: la bandeja va en pausa (como en el ensayo) y solo la spec que la quita manda
        // algo (al Mailpit, con RESEND_API_KEY vacía). `avisos` está en CLAVES_ENCENDIDO.
        await c.query(
          "update public.configuracion set valor = jsonb_set(valor, '{pausado}', 'true') where clave = 'avisos'",
        );
        await c.query("commit");
      } catch (e) {
        await c.query("rollback");
        throw e;
      }
      await c.query(leerSql("supabase/snippets/0036_activar.sql"));
      const h = await huella(c);
      if (!h.activo || Object.values(h.permisos).some(Boolean) || Object.keys(h.politicas).length > 0) {
        throw new Error(`El activar no dejó la tienda encendida con los permisos reales: ${JSON.stringify(h)}`);
      }
      // B7-quater T2: pg_cron en pausa mientras corre la suite. Primero se anota qué se pausa (si la
      // corrida se corta, la siguiente los reactiva con el respaldo) y luego se pausa.
      const activos = (
        await c.query<{ jobname: string }>("select jobname from cron.job where jobname like '%-saskesita' and active")
      ).rows.map((j) => j.jobname);
      writeFileSync(archivo, JSON.stringify({ ...leerRespaldo(archivo), jobsPausados: activos }, null, 2));
      await c.query("select cron.alter_job(jobid, active := false) from cron.job where jobname = any($1)", [activos]);
    });
    await revalidar();
  } catch (e) {
    // Sin dejar la base a medias: se apaga aquí mismo y el error sigue (el primero, que es la causa).
    await apagarSuite({ archivo, revalidar, dbUrl }).catch((otro: unknown) =>
      console.error("encenderSuite: tampoco se pudo apagar:", otro),
    );
    throw e;
  }
}

/**
 * globalTeardown de `TIENDA_ENCENDIDA=1`: apaga y deja la base como estaba. Solo si la encendió
 * este proceso, salvo `aunqueSeaDeOtra` (una corrida cortada, cuyo proceso ya no vive).
 */
export async function apagarSuite({
  archivo = ARCHIVO_SUITE,
  revalidar,
  dbUrl = DB_URL,
  aunqueSeaDeOtra = false,
}: Opciones & { aunqueSeaDeOtra?: boolean }): Promise<void> {
  exigirBaseLocal(dbUrl);
  if (!existsSync(archivo)) return;
  const r = leerRespaldo(archivo);
  if (!aunqueSeaDeOtra && r.pid !== process.pid) {
    console.warn(
      `apagarSuite: ${archivo} es de otra corrida (proceso ${r.pid}); no se apaga desde aquí. Si esa corrida ya ` +
        "no vive, la siguiente corrida de la suite encendida apaga la base con su respaldo.",
    );
    return;
  }
  const despues = await conPg(dbUrl, async (c) => {
    // B7-quater T2: primero vuelven los jobs que pausó la suite; restaurarEncendido deja luego como
    // estaban los que ya estaban apagados antes de encender y quita el de los avisos si lo creó.
    if (r.jobsPausados?.length) {
      await c.query("select cron.alter_job(jobid, active := true) from cron.job where jobname = any($1)", [
        r.jobsPausados,
      ]);
    }
    await restaurarEncendido(c, r, { version: VERSION_SUITE, clavePrueba: PRUEBA_SUITE, etiqueta: "suite encendida" });
    return huella(c);
  });
  rmSync(archivo);
  await revalidar();
  if (!isDeepStrictEqual(despues, r.huella)) {
    throw new Error(
      `La base no volvió a su huella de antes de encender.\nAntes: ${JSON.stringify(r.huella)}\nAhora: ${JSON.stringify(despues)}`,
    );
  }
}
