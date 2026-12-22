/**
 * B3 T18 · Las previas y la verificación del runbook §0047
 * (docs/runbooks/antes-de-encender.md) dan lo esperado en la pila con la 0047 y
 * ven lo que se sale de lo esperado: algo que falta, un permiso de más o de
 * menos, una función con otra definición. La huella por función (md5 del
 * cuerpo) es la del archivo de la 0047. La verificación tras la reversa da lo
 * esperado después de correr reversa-0047.sql: cada función con el md5 de su
 * definición de la 0036 y sus permisos de antes. La previa b ve la última
 * migración registrada. Corre el SQL tal como está escrito en el runbook; lo
 * que cambia el esquema va en una transacción que se deshace. El caso que
 * corre la reversa toma candados fuertes y solo corre con PRUEBA_ENCENDIDO=1,
 * solo:
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/runbook-0047.test.ts
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { sembrarPedido } from "../helpers/avisos-sql";
import { credencialesPresentes } from "../helpers/entorno";
import { leerSql, sinTransaccion } from "../helpers/encendido-bd";
import { historialComoProduccion, registrarFueraDeLaCadena, VERSION_0033 } from "../helpers/historial";
import {
  consultaPg,
  enTransaccion,
  errorSql,
} from "../helpers/pedido-confiable";
import { sin0048 } from "../helpers/reversas";

const RUNBOOK = readFileSync(
  fileURLToPath(
    new URL("../../../docs/runbooks/antes-de-encender.md", import.meta.url),
  ),
  "utf8",
);

/** La sección §0047 del runbook. */
function seccion0047(): string {
  if (!RUNBOOK.includes("## §0047"))
    throw new Error("El runbook no tiene la sección §0047");
  const desde = RUNBOOK.slice(RUNBOOK.indexOf("## §0047"));
  const fin = desde.indexOf("\n## ", 1);
  return fin < 0 ? desde : desde.slice(0, fin);
}

/** El texto de §0047 desde `marca` hasta donde termina (`hasta`, o el final de la sección). */
function texto(marca: string, hasta = "\n### "): string {
  const seccion = seccion0047();
  const i = seccion.indexOf(marca);
  if (i < 0) throw new Error(`El runbook §0047 no tiene «${marca}»`);
  const fin = seccion.indexOf(hasta, i + marca.length);
  return seccion.slice(i, fin < 0 ? undefined : fin);
}

/** El bloque ```sql que sigue a `marca` dentro de la sección §0047. */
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

const md5En0047 = (nombre: string) =>
  md5Cuerpo("0047_pagos_comprobantes.sql", nombre);

/**
 * El cuerpo de la definición vigente antes de la 0047 (R1): lo que restaura la
 * reversa. Todas están en la 0036; _premisa_aviso_pedido es el cuerpo de
 * _premisa_aviso, que la 0039 renombró.
 */
const cuerpoAntesDe0047 = (nombre: string) =>
  cuerpo(
    "0036_pedido_confiable.sql",
    nombre === "_premisa_aviso_pedido" ? "_premisa_aviso" : nombre,
  );
const md5AntesDe0047 = (nombre: string) => md5(cuerpoAntesDe0047(nombre));
/** El mismo cuerpo, normalizado (previa d, B7 T10). */
const md5NormalizadoAntesDe0047 = (nombre: string) =>
  md5(sinEspacios(cuerpoAntesDe0047(nombre)));

const nombreDe = (firma: string) =>
  firma.slice("public.".length, firma.indexOf("("));

/** Las firmas de la huella que una migración posterior a la 0047 vuelve a definir. */
function redefinidasDespues(firmas: string[]): string[] {
  const despues = readdirSync(MIGRACIONES)
    .filter((f) => /^\d{4}_.*\.sql$/.test(f) && f.slice(0, 4) > "0047")
    .map((f) => readFileSync(MIGRACIONES + f, "utf8"));
  return firmas
    .filter((f) => despues.some((sql) => definicion(nombreDe(f)).test(sql)))
    .sort();
}

const PREVIA_A = "**a) Lo que la 0047 necesita.**";
const PREVIA_B = "**b) Todavía no se aplicó.**";
const PREVIA_C = "**c) Informativos.**";
const PREVIA_D =
  "**d) Las funciones que la 0047 redefine, como las dejó la cadena.**";
const MARCA_ESPERA = "**1. La marca y la espera.**";
const PERMISOS = "**2. Permisos de las funciones.**";
const HUELLA = "**3. Huella por función.**";
const VISTA = "**4. La vista «Esperando pago».**";
const VERSION = "**5. Nada se encendió.**";
const JOBS = "**6. Los procesos programados.**";
const CORRIDAS = "**6b) Las corridas del último día (informativo).**";
const MARCAS_VIVAS =
  "**No corre si hay un pago pendiente con la marca «Me escribió a tiempo».**";
const TRAS_REVERSA = "**i) Lo nuevo ya no está.**";
const TRAS_REVERSA_FUNCIONES = "**ii) Cada función, como antes de la 0047.**";

/** Las 8 que la 0047 redefine: la reversa las regresa a su definición de la 0036. */
const REDEFINIDAS = [
  "public._comprobantes_antes_insertar()",
  "public._premisa_aviso_pedido(public.avisos)",
  "public.adjuntar_comprobante_panel(uuid,text,text,text,date)", // B7-ter T1 (revisión)
  "public.aprobar_revision(uuid,uuid[],numeric,text,text,date)",
  "public.cerrar_revision_sin_aviso(uuid,text,text)",
  "public.liberar_reservas_vencidas()",
  "public.mi_pedido(text,text,uuid)",
  "public.rechazar_revision(uuid,uuid[],text,text,numeric)",
];
const NUEVAS = [
  "public._limite_saldo_vencido(uuid)", // B7-ter T1 (revisión)
  "public._pago_sin_subida(uuid)",
  "public._preventa_caida(uuid)", // B7-ter T1 (revisión)
  "public._regla_vencida_aplicada(uuid)", // B7-ter T1
  "public.registrar_clienta_escribio(uuid,timestamptz,text)",
];

/** Los pares (firma, md5) de una consulta de huella del runbook. */
const huellas = (sql: string) =>
  [...sql.matchAll(/\('(public\.[^']+)', '([0-9a-f]{32})'/g)].map((m) => [
    m[1],
    m[2],
  ]);

describe.skipIf(!credencialesPresentes())(
  "Runbook §0047 · previas y verificación",
  () => {
    it("previas a, b y c: con la 0047 ya aplicada", async () => {
      expect(await consultaPg(consulta(PREVIA_A))).toEqual([]);
      const [b] = await consultaPg<{ ultima: string }>(consulta(PREVIA_B));
      expect(b).toMatchObject({
        sin_marca: false,
        sin_pago_sin_subida: false,
        tienda_encendida: false,
      });
      // db reset registró la 0047 (o una posterior, cuando la cadena siga).
      expect(b.ultima).toMatch(/^\d{4}$/);
      expect(b.ultima >= "0047", b.ultima).toBe(true);
      // Producción antes de la 0047: la última de 4 dígitos es la 0046 y la última larga, la 0033
      // (20261003004736; regla «max de 4 dígitos | max de las largas»).
      await enTransaccion(async (t) => {
        await historialComoProduccion(t, "0046");
        expect((await t.query(consulta(PREVIA_B))).rows[0]).toMatchObject({
          ultima: "0046",
          ultima_larga: VERSION_0033,
        });
        // B7 T10 (revisión): una migración registrada fuera de la cadena con versión larga, la ve.
        const nueva = await registrarFueraDeLaCadena(t);
        expect((await t.query(consulta(PREVIA_B))).rows[0].ultima_larga).toBe(nueva);
      });
      const [c] = await consultaPg<Record<string, string>>(consulta(PREVIA_C));
      expect(Object.keys(c)).toEqual([
        "pagos_pendientes",
        "comprobantes_en_revision",
      ]);
    });

    it("previa d: los md5 normalizados son los de la definición de antes; con la 0047, las 8 tienen otra", async () => {
      const sql = consulta(PREVIA_D);
      const esperadas = huellas(sql);
      expect(esperadas.map(([f]) => f).sort()).toEqual(REDEFINIDAS);
      for (const [firma, h] of esperadas)
        expect(h, firma).toBe(md5NormalizadoAntesDe0047(nombreDe(firma)));
      const filas = await consultaPg<{ firma: string }>(sql);
      expect(filas.sort((a, b) => (a.firma < b.firma ? -1 : 1))).toEqual(
        REDEFINIDAS.map((firma) => ({ firma, problema: "otra definición" })),
      );
      // Normalizado: un cambio solo de formato no la mueve; uno de fondo, sí.
      await enTransaccion(async (c) => {
        await c.query("set local lock_timeout = '5s'");
        await c.query(
          `create or replace function public.liberar_reservas_vencidas() returns int
           language plpgsql security definer set search_path = ''
           as $x$${cuerpoAntesDe0047("liberar_reservas_vencidas").replace(/\n/g, "\n\t ")}$x$`,
        );
        const firmas = (await c.query(sql)).rows.map((r) => r.firma);
        expect(firmas).not.toContain("public.liberar_reservas_vencidas()");
        expect(firmas).toHaveLength(REDEFINIDAS.length - 1);
      });
    });

    it("previa a: ve lo que falta", async () => {
      await enTransaccion(async (c) => {
        await c.query("set local lock_timeout = '5s'");
        await c.query("alter function public._plazo(text) rename to _plazo_x");
        await c.query(
          "update public.configuracion set valor = valor - 'max_rechazos' where clave = 'plazos'",
        );
        expect((await c.query(consulta(PREVIA_A))).rows).toEqual([
          { falta: "plazos.max_rechazos" },
          { falta: "public._plazo(text)" },
        ]);
      });
    });

    it("1 · la marca y la espera", async () => {
      expect(await consultaPg(consulta(MARCA_ESPERA))).toEqual([
        { marca: true, tipo: "timestamp with time zone", espera_horas: "72" },
      ]);
    });

    it("2 · permisos de las funciones: nada de más, y ve un permiso de más o de menos", async () => {
      expect(await consultaPg(consulta(PERMISOS))).toEqual([]);
      await enTransaccion(async (c) => {
        await c.query(
          "grant execute on function public._pago_sin_subida(uuid) to authenticated",
        );
        await c.query(
          "revoke execute on function public.registrar_clienta_escribio(uuid, timestamptz, text) from authenticated",
        );
        await c.query(
          "grant execute on function public.liberar_reservas_vencidas() to anon",
        );
        expect((await c.query(consulta(PERMISOS))).rows).toEqual([
          {
            firma: "public._pago_sin_subida(uuid)",
            problema: "authenticated la ejecuta",
          },
          {
            firma: "public.liberar_reservas_vencidas()",
            problema: "anon la ejecuta",
          },
          {
            firma: "public.registrar_clienta_escribio(uuid,timestamptz,text)",
            problema: "authenticated ya no la ejecuta",
          },
        ]);
      });
    });

    it("3 · la huella por función es la del archivo de la 0047 y ve una definición distinta", async () => {
      const sql = consulta(HUELLA);
      const esperadas = huellas(sql);
      expect(esperadas.map(([f]) => f).sort()).toEqual(
        [...REDEFINIDAS, ...NUEVAS].sort(),
      );
      for (const [firma, md5] of esperadas)
        expect(md5, firma).toBe(md5En0047(nombreDe(firma)));

      // En la pila, lo que ninguna migración posterior redefine cuadra con la 0047.
      const despues = redefinidasDespues(esperadas.map(([f]) => f));
      expect(
        (await consultaPg<{ firma: string }>(sql)).map((r) => r.firma),
      ).toEqual(despues);
      await enTransaccion(async (c) => {
        await c.query(
          `create or replace function public._pago_sin_subida(p_pago_id uuid) returns boolean
           language sql stable security definer set search_path = '' as $$ select false $$`,
        );
        expect((await c.query(sql)).rows).toContainEqual({
          firma: "public._pago_sin_subida(uuid)",
          problema: "otra definición",
        });
      });
      // B7 T10 (revisión): con el mismo cuerpo, ve otros atributos (security definer, volatilidad, search_path).
      await enTransaccion(async (c) => {
        await c.query("set local lock_timeout = '5s'");
        await c.query("alter function public._pago_sin_subida(uuid) set search_path = public");
        expect((await c.query(sql)).rows).toContainEqual({
          firma: "public._pago_sin_subida(uuid)",
          problema: expect.stringMatching(
            /^otros atributos: (definer|invoker) (immutable|stable|volatile) search_path=public lenguaje=(sql|plpgsql) strict=false devuelve=\S.* argumentos=.*$/,
          ),
        });
      });
    });

    it("4 y 5 · la vista lleva la marca y sin_subida con security_invoker, y version_esquema sigue en 36", async () => {
      expect(await consultaPg(consulta(VISTA))).toEqual([
        {
          security_invoker: true,
          panel_lee: true,
          anon_lee: false,
          columnas: 20,
          ultimas_columnas: "clienta_escribio_en,sin_subida",
        },
      ]);
      expect(await consultaPg(consulta(VERSION))).toEqual([
        { version_esquema: 36 },
      ]);
    });

    it("6 · el proceso de cada hora y los recordatorios, activos; 6b corre", async () => {
      expect(await consultaPg(consulta(JOBS))).toEqual([
        {
          jobname: "liberar-reservas-saskesita",
          schedule: "0 * * * *",
          active: true,
        },
        {
          jobname: "recordatorios-saskesita",
          schedule: "15 * * * *",
          active: true,
        },
      ]);
      await enTransaccion(async (c) => {
        const r = await c.query(consulta(CORRIDAS));
        expect(r.fields.map((f) => f.name)).toEqual([
          "jobname",
          "status",
          "start_time",
        ]);
      });
    });

    it("reversa: la consulta de marcas vivas lista el pago pendiente con la marca, y no el aprobado", async () => {
      await enTransaccion(async (c) => {
        const marcar = (id: string) =>
          c.query(
            "update public.pagos set clienta_escribio_en = now() - interval '1 hour' where id = $1",
            [id],
          );
        const pendiente = await sembrarPedido(c);
        const aprobado = await sembrarPedido(c, {
          estado: "pagado",
          pagos: [{ estado: "aprobado" }],
        });
        await marcar(pendiente.pagoIds[0]);
        await marcar(aprobado.pagoIds[0]);
        const { rows } = await c.query<{ numero: string; pago_id: string }>(
          consulta(MARCAS_VIVAS),
        );
        expect(rows.map((r) => [r.numero, r.pago_id])).toContainEqual([
          pendiente.numero,
          pendiente.pagoIds[0],
        ]);
        expect(rows.map((r) => r.numero)).not.toContain(aprobado.numero);
      });
    });

    it("tras la reversa: con la 0047 aplicada, todo en false y las 8 con otra definición", async () => {
      expect(await consultaPg(consulta(TRAS_REVERSA))).toEqual([
        {
          sin_marca: false,
          sin_funciones_nuevas: false,
          sin_espera: false,
          vista_de_antes: false,
        },
      ]);
      // ii: los md5 son los de la definición vigente antes de la 0047 (lo que copia la reversa).
      const sql = consulta(TRAS_REVERSA_FUNCIONES);
      const esperadas = huellas(sql);
      expect(esperadas.map(([f]) => f).sort()).toEqual(REDEFINIDAS);
      for (const [firma, md5] of esperadas)
        expect(md5, firma).toBe(md5AntesDe0047(nombreDe(firma)));
      // Con la 0047 aplicada, las 8 tienen otra definición y ningún permiso se movió.
      const filas = await consultaPg<{ firma: string }>(sql);
      expect(filas.sort((a, b) => (a.firma < b.firma ? -1 : 1))).toEqual(
        REDEFINIDAS.map((firma) => ({ firma, problema: "otra definición" })),
      );
    });

    // La reversa toma candados fuertes (pagos, configuración y la vista): corre sola, como reversa-0047.test.ts.
    it.skipIf(process.env.PRUEBA_ENCENDIDO !== "1")(
      "tras la reversa: sin lo nuevo y cada función con su cuerpo y sus permisos de antes",
      async () => {
        await enTransaccion(async (c) => {
          // La cadena se revierte de la 0050 hacia atrás: con la 0048 en la pila, antes reversa-0048.sql.
          await sin0048(c);
          expect(
            await errorSql(
              c,
              sinTransaccion(leerSql("supabase/reversa/reversa-0047.sql")),
            ),
          ).toBeNull();
          expect((await c.query(consulta(TRAS_REVERSA))).rows).toEqual([
            {
              sin_marca: true,
              sin_funciones_nuevas: true,
              sin_espera: true,
              vista_de_antes: true,
            },
          ]);
          const funciones = consulta(TRAS_REVERSA_FUNCIONES);
          expect((await c.query(funciones)).rows).toEqual([]);
          // Como en producción antes de aplicar: la previa d no ve nada.
          expect((await c.query(consulta(PREVIA_D))).rows).toEqual([]);
          // ii ve un permiso de más o de menos.
          await c.query(
            "grant execute on function public._premisa_aviso_pedido(public.avisos) to service_role",
          );
          await c.query(
            "revoke execute on function public.aprobar_revision(uuid, uuid[], numeric, text, text, date) from authenticated",
          );
          expect((await c.query(funciones)).rows).toEqual([
            {
              firma: "public._premisa_aviso_pedido(public.avisos)",
              problema: "service_role la ejecuta",
            },
            {
              firma:
                "public.aprobar_revision(uuid,uuid[],numeric,text,text,date)",
              problema: "authenticated ya no la ejecuta",
            },
          ]);
        });
      },
    );
  },
);
