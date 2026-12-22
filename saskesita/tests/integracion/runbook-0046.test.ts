/**
 * B2 T14 · Las previas y la verificación del runbook §0046
 * (docs/runbooks/antes-de-encender.md) dan lo esperado en la pila con la 0046 y
 * ven lo que se sale de lo esperado: un permiso de más o una función con otra
 * definición. La huella por función (md5 del cuerpo) es la del archivo de la
 * 0046. La verificación tras la reversa da lo esperado después de correr
 * reversa-0046.sql: cada función con el md5 y los permisos de su definición de
 * antes. La previa b ve la última migración registrada. El saldo vencido
 * expira con la tienda apagada, porque el cron de la 0036 ya corre en
 * producción, y el runbook lo dice así. Corre el SQL tal como está escrito en
 * el runbook; lo que cambia el esquema va en una transacción que se deshace.
 * El caso que corre la reversa toma candados fuertes y solo corre con
 * PRUEBA_ENCENDIDO=1, solo:
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/runbook-0046.test.ts
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { fijarActivo } from "../helpers/avisos-sql";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { leerSql, sinTransaccion } from "../helpers/encendido-bd";
import { historialComoProduccion, registrarFueraDeLaCadena, VERSION_0033 } from "../helpers/historial";
import {
  consultaPg,
  enTransaccion,
  errorSql,
} from "../helpers/pedido-confiable";
import { sin0047 } from "../helpers/reversas";

const RUNBOOK = readFileSync(
  fileURLToPath(
    new URL("../../../docs/runbooks/antes-de-encender.md", import.meta.url),
  ),
  "utf8",
);

/** La sección §0046 del runbook. */
function seccion0046(): string {
  if (!RUNBOOK.includes("## §0046"))
    throw new Error("El runbook no tiene la sección §0046");
  const desde = RUNBOOK.slice(RUNBOOK.indexOf("## §0046"));
  const fin = desde.indexOf("\n## ", 1);
  return fin < 0 ? desde : desde.slice(0, fin);
}

/** El texto de §0046 desde `marca` hasta donde termina (`hasta`, o el final de la sección). */
function texto(marca: string, hasta = "\n### "): string {
  const seccion = seccion0046();
  const i = seccion.indexOf(marca);
  if (i < 0) throw new Error(`El runbook §0046 no tiene «${marca}»`);
  const fin = seccion.indexOf(hasta, i + marca.length);
  return seccion.slice(i, fin < 0 ? undefined : fin);
}

/** El bloque ```sql que sigue a `marca` dentro de la sección §0046. */
function consulta(marca: string): string {
  const bloque = /```sql\n([\s\S]*?)```/.exec(texto(marca, "\n## "));
  if (!bloque) throw new Error(`«${marca}» no trae su consulta`);
  return bloque[1];
}

const MIGRACIONES = fileURLToPath(
  new URL("../../supabase/migrations/", import.meta.url),
);
const definicion = (nombre: string) =>
  new RegExp(`create (or replace )?function public\\.${nombre}\\(`, "g");

/** El cuerpo (prosrc) de la última definición de `nombre` en `archivo`. */
function cuerpo(archivo: string, nombre: string): string {
  const sql = leerSql(`supabase/migrations/${archivo}`);
  const todas = [...sql.matchAll(definicion(nombre))];
  if (todas.length === 0) throw new Error(`${archivo} no define ${nombre}`);
  const desde = sql.indexOf("$$", todas[todas.length - 1].index) + 2;
  return sql.slice(desde, sql.indexOf("$$", desde));
}
const md5 = (texto: string) => createHash("md5").update(texto).digest("hex");
/** Normalizado como en la previa d: sin espacios, tabuladores ni saltos de línea. */
const sinEspacios = (texto: string) => texto.replace(/[ \t\n\r]+/g, "");

/** md5 del cuerpo (prosrc) de la última definición de `nombre` en `archivo`. */
const md5Cuerpo = (archivo: string, nombre: string) =>
  md5(cuerpo(archivo, nombre));

const md5En0046 = (nombre: string) =>
  md5Cuerpo("0046_checkout_precios_saldo.sql", nombre);

/** El archivo de la definición vigente de `nombre` antes de la 0046 (R1): la que restaura la reversa. */
function archivoAntesDe0046(nombre: string): string {
  const archivo = readdirSync(MIGRACIONES)
    .filter((f) => /^\d{4}_.*\.sql$/.test(f) && f < "0046")
    .sort()
    .filter((f) =>
      definicion(nombre).test(readFileSync(MIGRACIONES + f, "utf8")),
    )
    .pop();
  if (!archivo) throw new Error(`Nadie define ${nombre} antes de la 0046`);
  return archivo;
}
/** md5 del cuerpo de la definición vigente de `nombre` antes de la 0046 (R1): lo que restaura la reversa. */
const md5AntesDe0046 = (nombre: string) =>
  md5Cuerpo(archivoAntesDe0046(nombre), nombre);
/** El mismo cuerpo, normalizado (previa d, B7 T10). */
const md5NormalizadoAntesDe0046 = (nombre: string) =>
  md5(sinEspacios(cuerpo(archivoAntesDe0046(nombre), nombre)));

/** Las firmas de la huella que una migración posterior a la 0046 vuelve a definir. */
function redefinidasDespues(firmas: string[]): string[] {
  const despues = readdirSync(MIGRACIONES)
    .filter((f) => /^\d{4}_.*\.sql$/.test(f) && f.slice(0, 4) > "0046")
    .map((f) => readFileSync(MIGRACIONES + f, "utf8"));
  return firmas
    .filter((f) => despues.some((sql) => definicion(nombreDe(f)).test(sql)))
    .sort();
}

const nombreDe = (firma: string) =>
  firma.slice("public.".length, firma.indexOf("("));

const PREVIA_A = "**a) Lo que la 0046 necesita.**";
const PREVIA_B = "**b) Todavía no se aplicó.**";
const PREVIA_C = "**c) Informativos.**";
const PREVIA_D =
  "**d) Las funciones que la 0046 redefine, como las dejó la cadena.**";
const TABLA = "**1. La tabla `saldo_consumos`.**";
const TRIGGER = "**2. El trigger del país.**";
const PERMISOS = "**3. Permisos de las funciones.**";
const CREAR_PEDIDO = "**4. Permisos de `crear_pedido`.**";
const HUELLA = "**5. Huella por función.**";
const VERSION = "**6. Nada se encendió.**";
const TRAS_REVERSA = "**Verificación tras la reversa.**";
const TRAS_REVERSA_FUNCIONES = "**ii) Cada función, como antes de la 0046.**";

/** Las 7 que la 0046 redefine: la reversa las regresa a su definición de antes. */
const REDEFINIDAS = [
  "public._aplicar_eleccion(uuid,text,text,text,text,text,timestamp with time zone)",
  "public._caida_total(uuid,text,text)",
  "public._cancelar_pedido_interno(uuid,text,text)",
  "public._emitir_credito(uuid)",
  "public.crear_pedido(jsonb)",
  "public.mantenimiento_diario()",
  "public.reponer_credito_pedido(uuid)",
];

/** Los pares (firma, md5) de una consulta de huella del runbook. */
const huellas = (sql: string) =>
  [...sql.matchAll(/\('(public\.[^']+)', '([0-9a-f]{32})'/g)].map((m) => [
    m[1],
    m[2],
  ]);

describe.skipIf(!credencialesPresentes())(
  "Runbook §0046 · previas y verificación",
  () => {
    it("previas a, b y c: con la 0046 ya aplicada", async () => {
      expect(await consultaPg(consulta(PREVIA_A))).toEqual([]);
      const [b] = await consultaPg<{ ultima: string }>(consulta(PREVIA_B));
      expect(b).toMatchObject({
        sin_saldo_consumos: false,
        sin_trigger: false,
        tienda_encendida: false,
      });
      // db reset registró la 0046 (o una posterior, cuando la cadena siga).
      expect(b.ultima).toMatch(/^\d{4}$/);
      expect(b.ultima >= "0046", b.ultima).toBe(true);
      // Producción antes de la 0046: la última de 4 dígitos es la 0045 y la última larga, la 0033
      // (20261003004736; regla «max de 4 dígitos | max de las largas»).
      await enTransaccion(async (t) => {
        await historialComoProduccion(t, "0045");
        expect((await t.query(consulta(PREVIA_B))).rows[0]).toMatchObject({
          ultima: "0045",
          ultima_larga: VERSION_0033,
        });
        // B7 T10 (revisión): una migración registrada fuera de la cadena con versión larga, la ve.
        const nueva = await registrarFueraDeLaCadena(t);
        expect((await t.query(consulta(PREVIA_B))).rows[0].ultima_larga).toBe(nueva);
      });
      const [c] = await consultaPg<Record<string, string>>(consulta(PREVIA_C));
      expect(Object.keys(c)).toEqual([
        "activos_sin_pais",
        "saldos_por_expirar",
      ]);
    });

    it("previa d: los md5 normalizados son los de la definición de antes; con la 0046, las 7 tienen otra", async () => {
      const sql = consulta(PREVIA_D);
      const esperadas = huellas(sql);
      expect(esperadas.map(([f]) => f).sort()).toEqual(REDEFINIDAS);
      for (const [firma, h] of esperadas)
        expect(h, firma).toBe(md5NormalizadoAntesDe0046(nombreDe(firma)));
      const filas = await consultaPg<{ firma: string }>(sql);
      expect(filas.sort((a, b) => (a.firma < b.firma ? -1 : 1))).toEqual(
        REDEFINIDAS.map((firma) => ({ firma, problema: "otra definición" })),
      );
      // Normalizado: un cambio solo de formato no la mueve; uno de fondo, sí.
      await enTransaccion(async (c) => {
        await c.query("set local lock_timeout = '5s'");
        const antes = cuerpo(archivoAntesDe0046("mantenimiento_diario"), "mantenimiento_diario");
        await c.query(
          `create or replace function public.mantenimiento_diario() returns jsonb
           language plpgsql security definer set search_path = ''
           as $x$${antes.replace(/\n/g, "\n\t ")}$x$`,
        );
        const firmas = (await c.query(sql)).rows.map((r) => r.firma);
        expect(firmas).not.toContain("public.mantenimiento_diario()");
        expect(firmas).toHaveLength(REDEFINIDAS.length - 1);
      });
    });

    it("previa a: ve lo que falta", async () => {
      await enTransaccion(async (c) => {
        await c.query("set local lock_timeout = '5s'");
        await c.query("drop function public.soy_personal()");
        expect((await c.query(consulta(PREVIA_A))).rows).toEqual([
          { falta: "public.soy_personal()" },
        ]);
      });
    });

    it("saldo vencido: el cron de la 0036 ya corre con la tienda apagada; la 0046 lo hace expirar sin esperar al encendido", async () => {
      // La 0036 programó el job y en producción está activo desde la Etapa A
      // (.superpowers/prod/0036/verificar/11-jobs.esperado): no espera al encendido.
      const [job] = await consultaPg<{ command: string }>(
        "select schedule, active, command from cron.job where jobname = 'mantenimiento-saskesita'",
      );
      expect(job).toMatchObject({ schedule: "30 10 * * *", active: true });
      expect(job.command).toContain("mantenimiento_diario");
      await enTransaccion(async (t) => {
        await fijarActivo(t, false);
        const { rows: cli } = await t.query<{ id: string }>(
          "insert into public.clientes (nombre, email) values ('QA runbook 0046', $1) returning id",
          [`${MARCA}-runbook-0046@saskesita.test`],
        );
        const { rows: saldo } = await t.query<{ id: string }>(
          `insert into public.saldos_a_favor (cliente_id, monto, origen, estado, expira_en)
           values ($1, 50, 'otro', 'disponible', (now() at time zone 'America/Mexico_City')::date - 1)
           returning id`,
          [cli[0].id],
        );
        await t.query(job.command);
        const { rows } = await t.query<{ estado: string }>(
          "select estado from public.saldos_a_favor where id = $1",
          [saldo[0].id],
        );
        expect(rows[0].estado).toBe("expirado");
      });
      // Y el runbook lo dice así: empieza con la primera corrida tras aplicar la 0046.
      expect(texto("**Saldo vencido y limpieza", "\n\n**")).toContain(
        "ya corre en producción desde la 0036",
      );
      expect(texto(PREVIA_C, "```")).toContain("después de aplicar la 0046");
      expect(texto("### Etapa B")).not.toContain("expirado");
    });

    it("1 y 2 · la tabla y el trigger", async () => {
      expect(await consultaPg(consulta(TABLA))).toEqual([
        {
          existe: true,
          rls: true,
          politicas: "0",
          anon_lee: false,
          clienta_lee: false,
          servidor_lee: true,
          servidor_escribe: false,
        },
      ]);
      expect(await consultaPg(consulta(TRIGGER))).toEqual([
        { tgname: "trg_productos_pais_activo", tgenabled: "O" },
      ]);
    });

    it("3 · permisos de las funciones: nada de más, y ve un permiso de más", async () => {
      expect(await consultaPg(consulta(PERMISOS))).toEqual([]);
      await enTransaccion(async (c) => {
        await c.query(
          "grant execute on function public._reponer_saldo_usado(uuid, uuid, numeric) to authenticated",
        );
        await c.query(
          "revoke execute on function public.reponer_credito_pedido(uuid) from service_role",
        );
        expect((await c.query(consulta(PERMISOS))).rows).toEqual([
          {
            firma: "public._reponer_saldo_usado(uuid,uuid,numeric)",
            problema: "authenticated la ejecuta",
          },
          {
            firma: "public.reponer_credito_pedido(uuid)",
            problema: "service_role ya no la ejecuta",
          },
        ]);
      });
    });

    it("4 y 6 · crear_pedido conserva sus permisos (tienda apagada) y version_esquema sigue en 36", async () => {
      expect(await consultaPg(consulta(CREAR_PEDIDO))).toEqual([
        { anon: true, authenticated: true, servidor: true },
      ]);
      expect(await consultaPg(consulta(VERSION))).toEqual([
        { version_esquema: 36 },
      ]);
    });

    it("5 · la huella por función es la del archivo de la 0046 y ve una definición distinta", async () => {
      const sql = consulta(HUELLA);
      const esperadas = huellas(sql);
      expect(esperadas.map(([f]) => f).sort()).toEqual([
        "public._aplicar_eleccion(uuid,text,text,text,text,text,timestamp with time zone)",
        "public._asignar_saldo_usado(uuid,numeric)",
        "public._caida_total(uuid,text,text)",
        "public._cancelar_pedido_interno(uuid,text,text)",
        "public._emitir_credito(uuid)",
        "public._productos_pais_activo()",
        "public._reponer_saldo_usado(uuid,uuid,numeric)",
        "public.crear_pedido(jsonb)",
        "public.mantenimiento_diario()",
        "public.reponer_credito_pedido(uuid)",
      ]);
      for (const [firma, md5] of esperadas)
        expect(md5, firma).toBe(md5En0046(nombreDe(firma)));

      // En la pila, lo que ninguna migración posterior redefine cuadra con la 0046.
      const despues = redefinidasDespues(esperadas.map(([f]) => f));
      expect(
        (await consultaPg<{ firma: string }>(sql)).map((r) => r.firma),
      ).toEqual(despues);
      await enTransaccion(async (c) => {
        await c.query(
          `create or replace function public._productos_pais_activo() returns trigger
           language plpgsql security definer set search_path = '' as $$ begin return new; end $$`,
        );
        expect((await c.query(sql)).rows).toContainEqual({
          firma: "public._productos_pais_activo()",
          problema: "otra definición",
        });
      });
      // B7 T10 (revisión): con el mismo cuerpo, ve otros atributos (security definer, volatilidad, search_path).
      await enTransaccion(async (c) => {
        await c.query("set local lock_timeout = '5s'");
        await c.query("alter function public._productos_pais_activo() set search_path = public");
        expect((await c.query(sql)).rows).toContainEqual({
          firma: "public._productos_pais_activo()",
          problema: expect.stringMatching(
            /^otros atributos: (definer|invoker) (immutable|stable|volatile) search_path=public lenguaje=(sql|plpgsql) strict=false devuelve=\S.* argumentos=.*$/,
          ),
        });
      });
    });

    it("tras la reversa: con la 0046 aplicada, todo en false y las 7 con otra definición", async () => {
      expect(await consultaPg(consulta(TRAS_REVERSA))).toEqual([
        {
          sin_saldo_consumos: false,
          sin_trigger: false,
          sin_funciones_nuevas: false,
          crear_pedido_de_antes: false,
        },
      ]);
      // ii: los md5 son los de la definición vigente antes de la 0046 (lo que copia la reversa).
      const sql = consulta(TRAS_REVERSA_FUNCIONES);
      const esperadas = huellas(sql);
      expect(esperadas.map(([f]) => f).sort()).toEqual(REDEFINIDAS);
      for (const [firma, md5] of esperadas)
        expect(md5, firma).toBe(md5AntesDe0046(nombreDe(firma)));
      // Con la 0046 aplicada, las 7 tienen otra definición y ningún permiso se movió.
      const filas = await consultaPg<{ firma: string }>(sql);
      expect(filas.sort((a, b) => (a.firma < b.firma ? -1 : 1))).toEqual(
        REDEFINIDAS.map((firma) => ({ firma, problema: "otra definición" })),
      );
    });

    // La reversa toma candados fuertes (pedidos, productos y saldos): corre sola, como reversa-0046.test.ts.
    it.skipIf(process.env.PRUEBA_ENCENDIDO !== "1")(
      "tras la reversa: sin lo nuevo y cada función con su cuerpo y sus permisos de antes",
      async () => {
        await enTransaccion(async (c) => {
          // La cadena se revierte de la 0050 hacia atrás: primero la 0047.
          await sin0047(c);
          expect(
            await errorSql(
              c,
              sinTransaccion(leerSql("supabase/reversa/reversa-0046.sql")),
            ),
          ).toBeNull();
          expect((await c.query(consulta(TRAS_REVERSA))).rows).toEqual([
            {
              sin_saldo_consumos: true,
              sin_trigger: true,
              sin_funciones_nuevas: true,
              crear_pedido_de_antes: true,
            },
          ]);
          const funciones = consulta(TRAS_REVERSA_FUNCIONES);
          expect((await c.query(funciones)).rows).toEqual([]);
          // Como en producción antes de aplicar: la previa d no ve nada.
          expect((await c.query(consulta(PREVIA_D))).rows).toEqual([]);
          // crear_pedido conserva sus permisos: la 4 da lo mismo que antes (tienda apagada).
          expect((await c.query(consulta(CREAR_PEDIDO))).rows).toEqual([
            { anon: true, authenticated: true, servidor: true },
          ]);
          // ii ve un permiso de más o de menos.
          await c.query(
            "grant execute on function public._caida_total(uuid, text, text) to anon",
          );
          await c.query(
            "revoke execute on function public.reponer_credito_pedido(uuid) from service_role",
          );
          expect((await c.query(funciones)).rows).toEqual([
            {
              firma: "public._caida_total(uuid,text,text)",
              problema: "anon la ejecuta",
            },
            {
              firma: "public.reponer_credito_pedido(uuid)",
              problema: "service_role ya no la ejecuta",
            },
          ]);
        });
      },
    );
  },
);
