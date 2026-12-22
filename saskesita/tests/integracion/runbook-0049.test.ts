/**
 * B5 T11 · Las previas y la verificación del runbook §0049
 * (docs/runbooks/antes-de-encender.md) dan lo esperado en la pila con la 0049 y
 * ven lo que se sale de lo esperado: algo que falta, un permiso de más o de
 * menos, una función con otra definición. La huella por función (md5 del
 * cuerpo) es la del archivo de la 0049; la previa c compara el md5 normalizado
 * (sin espacios) con la definición de antes (0036, 0039, 0042 y 0048), por la
 * deriva de formato de producción. La consulta de lo que detiene la reversa lista
 * lo devuelto «sin pena». La verificación tras la reversa da lo esperado después
 * de correr reversa-0049.sql (antes, reversa-0050.sql: la cadena se revierte de la
 * 0050 hacia atrás, B6 T9). Corre el SQL tal como está escrito en el runbook;
 * lo que cambia el esquema va en una transacción que se deshace. Los casos que
 * corren la reversa (y el que quita un trigger y cambia el CHECK) toman candados
 * fuertes y solo corren con PRUEBA_ENCENDIDO=1, solos:
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/runbook-0049.test.ts
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { sembrarPedido } from "../helpers/avisos-sql";
import { leerSql, sinTransaccion } from "../helpers/encendido-bd";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { historialComoProduccion, registrarFueraDeLaCadena, VERSION_0033 } from "../helpers/historial";
import {
  consultaPg,
  enTransaccion,
  errorSql,
} from "../helpers/pedido-confiable";
import { sin0050, sinDatosDe0049 } from "../helpers/reversas";

const RUNBOOK = readFileSync(
  fileURLToPath(
    new URL("../../../docs/runbooks/antes-de-encender.md", import.meta.url),
  ),
  "utf8",
);
const CON_REVERSA = process.env.PRUEBA_ENCENDIDO === "1";

/** La sección §0049 del runbook. */
function seccion0049(): string {
  if (!RUNBOOK.includes("## §0049"))
    throw new Error("El runbook no tiene la sección §0049");
  const desde = RUNBOOK.slice(RUNBOOK.indexOf("## §0049"));
  const fin = desde.indexOf("\n## ", 1);
  return fin < 0 ? desde : desde.slice(0, fin);
}

/** El bloque ```sql que sigue a `marca` dentro de la sección §0049. */
function consulta(marca: string): string {
  const seccion = seccion0049();
  const i = seccion.indexOf(marca);
  if (i < 0) throw new Error(`El runbook §0049 no tiene «${marca}»`);
  const bloque = /```sql\n([\s\S]*?)```/.exec(seccion.slice(i));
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
/** Normalizado como en la previa c: sin espacios, tabuladores ni saltos de línea. */
const sinEspacios = (texto: string) => texto.replace(/[ \t\n\r]+/g, "");

/** Dónde estaba la definición vigente antes de la 0049 (R1). */
const ANTES: Record<string, string> = {
  _aplicar_eleccion: "0048_postventa_dinero.sql",
  _avisame_encolar: "0039_avisame.sql",
  _avisame_por_inventario: "0039_avisame.sql",
  _bolsa_caida: "0036_pedido_confiable.sql",
  _cancelacion_clienta: "0036_pedido_confiable.sql",
  // B7 T0 (2): en orden de id.
  _disparar_avisame_preventa: "0039_avisame.sql",
  _cancelar_renglones_preventa: "0048_postventa_dinero.sql",
  _compensar_recibido: "0048_postventa_dinero.sql",
  _mi_pedido_cancelacion: "0048_postventa_dinero.sql",
  _mi_pedido_compensaciones: "0048_postventa_dinero.sql",
  _render_aviso_pedido: "0048_postventa_dinero.sql",
  _revertir_pena_preventa: "0036_pedido_confiable.sql",
  _vencer_preventa: "0048_postventa_dinero.sql",
  aprobar_revision: "0048_postventa_dinero.sql",
  cancelar_pedido_panel: "0048_postventa_dinero.sql",
  cancelar_por_clienta_panel: "0036_pedido_confiable.sql",
  descartar_oferta_retraso: "0036_pedido_confiable.sql",
  disparar_avisos: "0036_pedido_confiable.sql",
  // B7-quater T1 ([7]): «Cuándo lo pidió» vacío lo pone la base.
  enviar_existencia_mixto: "0036_pedido_confiable.sql",
  paquetes_por_volver: "0048_postventa_dinero.sql",
  registrar_regreso_paquete: "0048_postventa_dinero.sql",
  tareas_hoy: "0042_panel_hoy.sql",
  // B7-bis T1 (5; FX-07/3): con el cupón y solo lo vendido.
  ventas_por_mes: "0042_panel_hoy.sql",
};

const nombreDe = (firma: string) =>
  firma.slice("public.".length, firma.indexOf("("));

/** Las firmas de la huella que una migración posterior a la 0049 vuelve a definir. */
function redefinidasDespues(firmas: string[]): string[] {
  const despues = readdirSync(MIGRACIONES)
    .filter((f) => /^\d{4}_.*\.sql$/.test(f) && f.slice(0, 4) > "0049")
    .map((f) => readFileSync(MIGRACIONES + f, "utf8"));
  return firmas
    .filter((f) => despues.some((sql) => definicion(nombreDe(f)).test(sql)))
    .sort();
}

const PREVIA_A = "**a) Lo que la 0049 necesita.**";
const PREVIA_B = "**b) Todavía no se aplicó.**";
const PREVIA_C =
  "**c) Las funciones que la 0049 redefine, como las dejó la cadena.**";
const PREVIA_D = "**d) Lo que la 0049 cambia de sentido.**";
const OBJETOS = "**1. Los objetos nuevos.**";
const PERMISOS = "**2. Permisos de las funciones.**";
const HUELLA = "**3. Huella por función.**";
const VERSION = "**4. Nada se encendió.**";
const SIN_PENA = "**Lo devuelto «sin pena».**";
const POR_VOLVER = "**El paquete de la preventa por volver.**";
const TRAS_REVERSA = "**i) Lo nuevo ya no está.**";
const TRAS_REVERSA_FUNCIONES = "**ii) Cada función, como antes de la 0049.**";

/** Las 23 que la 0049 redefine con la misma firma. */
const REDEFINIDAS = [
  "public._aplicar_eleccion(uuid,text,text,text,text,text,timestamptz)",
  "public._avisame_encolar(uuid)",
  "public._avisame_por_inventario()",
  "public._bolsa_caida(uuid)",
  "public._cancelacion_clienta(uuid,timestamptz,uuid[],jsonb)",
  "public._cancelar_renglones_preventa(uuid,uuid[],text,text)",
  "public._compensar_recibido(uuid,uuid,text,boolean)",
  "public._disparar_avisame_preventa(uuid)",
  "public._mi_pedido_cancelacion(uuid)",
  "public._mi_pedido_compensaciones(uuid,boolean)",
  "public._render_aviso_pedido(public.avisos)",
  "public._revertir_pena_preventa(uuid,date)",
  "public._vencer_preventa(uuid,uuid)",
  "public.aprobar_revision(uuid,uuid[],numeric,text,text,date)",
  "public.cancelar_pedido_panel(uuid,text,text,jsonb,text)",
  "public.cancelar_por_clienta_panel(uuid,text,timestamptz,boolean,text,uuid[])",
  "public.descartar_oferta_retraso(uuid,text,text)",
  "public.disparar_avisos()",
  "public.enviar_existencia_mixto(uuid,text,timestamptz,text)",
  "public.paquetes_por_volver()",
  "public.registrar_regreso_paquete(uuid,boolean,text)",
  "public.tareas_hoy()",
  "public.ventas_por_mes(integer)",
];
/** Las 5 que la 0049 crea. */
const NUEVAS = [
  "public._avisame_por_producto()",
  "public._avisame_por_variante()",
  "public._productos_fecha_con_pedidos()",
  "public.cancelar_solo_preventa_panel(uuid,text,timestamptz,boolean,text,numeric,text,date)",
  "public.dar_plazo_nuevo_preventa(uuid,text,text)",
];

const CHECK_0036 =
  "CHECK ((descarte_motivo = ANY (ARRAY['ya_llego'::text, 'si_viene_con_fecha'::text])))";

/** Los pares (firma, md5) de una consulta de huella del runbook. */
const huellas = (sql: string) =>
  [...sql.matchAll(/\('(public\.[^']+)', '([0-9a-f]{32})'/g)].map((m) => [
    m[1],
    m[2],
  ]);
const porFirma = <T extends { firma: string }>(filas: T[]) =>
  [...filas].sort((a, b) => (a.firma < b.firma ? -1 : 1));
const otraDefinicion = (firmas: string[]) =>
  porFirma(firmas.map((firma) => ({ firma, problema: "otra definición" })));

// B5-bis T16 (7): el punto 8 de «Qué toca en producción» de B5 (plan maestro), en el runbook. Solo texto.
describe("Runbook §0049 · datos que migrar", () => {
  it("dice que no hay datos que migrar y cuándo salen los «Avísame» pendientes de productos inactivos", () => {
    expect(seccion0049()).toContain(
      "No hay datos que migrar. Los «Avísame» pendientes de productos inactivos salen cuando la dueña reactive el producto o la variante (`trg_productos_avisame`, `trg_variantes_avisame`); con la tienda apagada quedan descartados (`inactivo`).",
    );
  });
});

describe.skipIf(!credencialesPresentes())(
  "Runbook §0049 · previas y verificación",
  () => {
    it("previas a, b y d: con la 0049 ya aplicada", async () => {
      expect(await consultaPg(consulta(PREVIA_A))).toEqual([]);
      const [b] = await consultaPg<{ ultima: string }>(consulta(PREVIA_B));
      expect(b).toMatchObject({
        sin_plazo_nuevo: false,
        sin_avisame_reactivar: false,
        tienda_encendida: false,
      });
      // db reset registró la 0049 (o la 0048 si la 0049 se aplicó con psql, o una posterior).
      expect(b.ultima).toMatch(/^\d{4}$/);
      expect(b.ultima >= "0048", b.ultima).toBe(true);
      // Producción antes de la 0049: la última de 4 dígitos es la 0048 y la última larga, la 0033
      // (20261003004736; regla «max de 4 dígitos | max de las largas»).
      await enTransaccion(async (t) => {
        await historialComoProduccion(t, "0048");
        expect((await t.query(consulta(PREVIA_B))).rows[0]).toMatchObject({
          ultima: "0048",
          ultima_larga: VERSION_0033,
        });
        // B7 T10 (revisión): una migración registrada fuera de la cadena con versión larga, la ve.
        const nueva = await registrarFueraDeLaCadena(t);
        expect((await t.query(consulta(PREVIA_B))).rows[0].ultima_larga).toBe(nueva);
      });
      const [d] = await consultaPg<Record<string, unknown>>(consulta(PREVIA_D));
      expect(Object.keys(d)).toEqual([
        "descarte_check",
        "si_viene_con_fecha",
        "preventas_por_llegar",
      ]);
      expect(d.descarte_check).toBe(
        "CHECK ((descarte_motivo = 'ya_llego'::text))",
      );
      expect(Number(d.si_viene_con_fecha)).toBe(0);
      // La d cuenta una preventa con un pedido por llegar de más (informativa).
      await enTransaccion(async (t) => {
        // B7: las dos cuentas con la misma foto de la base; si no, una preventa que otra suite
        // crea o borra en paralelo entre las dos cambia la cuenta (10 en lugar de 11).
        await t.query("set transaction isolation level repeatable read");
        const antes = Number(
          (await t.query(consulta(PREVIA_D))).rows[0].preventas_por_llegar,
        );
        // Un producto propio, dentro de la transacción (uno ajeno lo puede borrar otra prueba en paralelo).
        const { rows: v } = await t.query<{ id: string }>(
          `with pr as (insert into public.productos (nombre, slug) values ($1, $1) returning id)
           insert into public.variantes (producto_id) select id from pr returning id`,
          [`${MARCA}-runbook-0049-d`],
        );
        const p = await sembrarPedido(t, {
          estado: "preventa_anticipo",
          pagos: [{ estado: "aprobado" }],
          renglones: [{ preventa: true }],
        });
        await t.query(
          "update public.pedido_items set variante_id = $2 where pedido_id = $1",
          [p.id, v[0].id],
        );
        expect(
          Number(
            (await t.query(consulta(PREVIA_D))).rows[0].preventas_por_llegar,
          ),
        ).toBe(antes + 1);
      });
    });

    it("previa a: ve lo que falta", async () => {
      await enTransaccion(async (c) => {
        await c.query("set local lock_timeout = '5s'");
        await c.query(
          "alter function public.registrar_bonificacion_pedido(uuid, text, numeric, timestamptz, text, uuid[]) rename to registrar_bonificacion_pedido_x",
        );
        await c.query(
          "alter function public.cambiar_fecha_estimada(uuid, date, text) rename to cambiar_fecha_estimada_x",
        );
        expect((await c.query(consulta(PREVIA_A))).rows).toEqual([
          { falta: "public.cambiar_fecha_estimada(uuid,date,text)" },
          {
            falta:
              "public.registrar_bonificacion_pedido(uuid,text,numeric,timestamptz,text,uuid[])",
          },
        ]);
      });
    });

    it("previa c: los md5 normalizados son los de la definición de antes; con la 0049, las 23 tienen otra", async () => {
      const sql = consulta(PREVIA_C);
      const esperadas = huellas(sql);
      expect(esperadas.map(([f]) => f).sort()).toEqual([...REDEFINIDAS].sort());
      for (const [firma, h] of esperadas) {
        const nombre = nombreDe(firma);
        expect(h, firma).toBe(md5(sinEspacios(cuerpo(ANTES[nombre], nombre))));
      }
      expect(porFirma(await consultaPg<{ firma: string }>(sql))).toEqual(
        otraDefinicion(REDEFINIDAS),
      );
      // Normalizado: un cambio de formato no la mueve; uno de fondo, sí.
      await enTransaccion(async (c) => {
        await c.query(
          `create or replace function public._bolsa_caida(p_pedido_id uuid)
           returns table (r numeric, bp numeric, bs numeric, ks numeric, rs numeric)
           language plpgsql volatile security definer set search_path = ''
           as $x$${cuerpo(ANTES._bolsa_caida, "_bolsa_caida").replace(/\n/g, "\n\t ")}$x$`,
        );
        const filas = (await c.query(sql)).rows.map((r) => r.firma);
        expect(filas).not.toContain("public._bolsa_caida(uuid)");
      });
    });

    it.skipIf(!CON_REVERSA)(
      "previa c: tras la reversa (como en producción antes de aplicar), ninguna fila",
      async () => {
        await enTransaccion(async (c) => {
          await sin0050(c); // la cadena se revierte de la 0050 hacia atrás (B6 T9)
          await sinDatosDe0049(c);
          expect(
            await errorSql(
              c,
              sinTransaccion(leerSql("supabase/reversa/reversa-0049.sql")),
            ),
          ).toBeNull();
          expect((await c.query(consulta(PREVIA_C))).rows).toEqual([]);
          const [d] = (await c.query(consulta(PREVIA_D))).rows;
          expect(d.descarte_check).toBe(CHECK_0036);
          expect((await c.query(consulta(PREVIA_B))).rows[0]).toMatchObject({
            sin_plazo_nuevo: true,
            sin_avisame_reactivar: true,
          });
        });
      },
    );

    it("1 · los objetos nuevos están", async () => {
      expect(await consultaPg(consulta(OBJETOS))).toEqual([]);
    });

    // Quitar un trigger de variantes y cambiar el CHECK de compensaciones toma candados fuertes sobre
    // tablas que usan las demás pruebas (en paralelo, un deadlock): corre sola, con la reversa.
    it.skipIf(!CON_REVERSA)("1 · ve lo que falta", async () => {
      await enTransaccion(async (c) => {
        await c.query("set local lock_timeout = '5s'");
        await c.query("drop trigger trg_variantes_avisame on public.variantes");
        await c.query(
          `alter table public.compensaciones drop constraint compensaciones_descarte_motivo_check;
           alter table public.compensaciones add constraint compensaciones_descarte_motivo_check
             check (descarte_motivo = 'ya_llego') not valid`,
        );
        expect((await c.query(consulta(OBJETOS))).rows).toEqual([
          {
            falta:
              "CHECK compensaciones_descarte_motivo_check = 'ya_llego', validado",
          },
          { falta: "trigger trg_variantes_avisame" },
        ]);
      });
    });

    it("2 · permisos de las funciones: nada de más, y ve un permiso de más o de menos", async () => {
      expect(await consultaPg(consulta(PERMISOS))).toEqual([]);
      await enTransaccion(async (c) => {
        await c.query(
          "grant execute on function public._avisame_por_producto() to authenticated",
        );
        await c.query(
          "revoke execute on function public.dar_plazo_nuevo_preventa(uuid, text, text) from authenticated",
        );
        await c.query(
          "grant execute on function public.descartar_oferta_retraso(uuid, text, text) to anon",
        );
        expect(porFirma((await c.query(consulta(PERMISOS))).rows)).toEqual([
          {
            firma: "public._avisame_por_producto()",
            problema: "authenticated la ejecuta",
          },
          {
            firma: "public.dar_plazo_nuevo_preventa(uuid,text,text)",
            problema: "authenticated ya no la ejecuta",
          },
          {
            firma: "public.descartar_oferta_retraso(uuid,text,text)",
            problema: "anon la ejecuta",
          },
        ]);
      });
    });

    it("3 · la huella por función es la del archivo de la 0049 y ve una definición distinta", async () => {
      const sql = consulta(HUELLA);
      const esperadas = huellas(sql);
      expect(esperadas.map(([f]) => f).sort()).toEqual(
        [...REDEFINIDAS, ...NUEVAS].sort(),
      );
      for (const [firma, h] of esperadas)
        expect(h, firma).toBe(
          md5(cuerpo("0049_preventas_avisame.sql", nombreDe(firma))),
        );

      // En la pila, lo que ninguna migración posterior redefine cuadra con la 0049.
      const despues = redefinidasDespues(esperadas.map(([f]) => f));
      expect(
        (await consultaPg<{ firma: string }>(sql)).map((r) => r.firma),
      ).toEqual(despues);
      await enTransaccion(async (c) => {
        await c.query(
          `create or replace function public._avisame_por_variante() returns trigger
           language plpgsql security definer set search_path = '' as $$ begin return null; end; $$`,
        );
        expect((await c.query(sql)).rows).toContainEqual({
          firma: "public._avisame_por_variante()",
          problema: "otra definición",
        });
      });
      // B7 T10 (revisión): con el mismo cuerpo, ve otros atributos (security definer, volatilidad, search_path).
      await enTransaccion(async (c) => {
        await c.query("set local lock_timeout = '5s'");
        await c.query("alter function public._avisame_por_variante() set search_path = public");
        expect((await c.query(sql)).rows).toContainEqual({
          firma: "public._avisame_por_variante()",
          problema: expect.stringMatching(
            /^otros atributos: (definer|invoker) (immutable|stable|volatile) search_path=public lenguaje=(sql|plpgsql) strict=false devuelve=\S.* argumentos=.*$/,
          ),
        });
      });
    });

    it("4 · version_esquema sigue en 36 con la tienda apagada", async () => {
      expect(await consultaPg(consulta(VERSION))).toEqual([
        { version_esquema: 36, tienda_encendida: false },
      ]);
    });

    // Solo mira su propio pedido: las demás pruebas, en paralelo, pueden dejar otro «sin pena» a la vista.
    it("reversa: la consulta de lo que la detiene lista lo devuelto «sin pena»; ligado a sus renglones, ya no", async () => {
      await enTransaccion(async (c) => {
        const p = await sembrarPedido(c, {
          estado: "pagado",
          pagos: [{ estado: "aprobado" }],
          renglones: [{ precio: 300 }, { precio: 200, preventa: true }],
        });
        const delPedido = async () =>
          (await c.query(consulta(SIN_PENA))).rows
            .filter((r) => r.numero === p.numero)
            .map((r) => [r.numero, r.estado, Number(r.devuelto)]);
        await c.query(
          `update public.pedido_items set cancelado_en = now(), cancelacion_causa = 'no_liquidado', saldo_monto = 0
            where pedido_id = $1 and es_preventa`,
          [p.id],
        );
        expect(await delPedido()).toEqual([]);
        const { rows } = await c.query<{ id: string }>(
          `insert into public.compensaciones (pedido_id, causa, opciones, monto_de_pago, estado)
           values ($1, 'no_liquidado', '{reembolso,credito}', 100, 'esperando_eleccion')
           returning id`,
          [p.id],
        );
        expect(await delPedido()).toEqual([[p.numero, "pagado", 100]]);
        await c.query(
          `insert into public.compensacion_renglones (pedido_item_id, compensacion_id)
           select i.id, $2 from public.pedido_items i where i.pedido_id = $1 and i.es_preventa`,
          [p.id, rows[0].id],
        );
        expect(await delPedido()).toEqual([]);
      });
    });

    // B5-bis T14 (7.4): solo mira su propio pedido, como la de «sin pena».
    it("reversa: la consulta del paquete por volver lista el pedido sin cancelar; cancelado, ya no", async () => {
      await enTransaccion(async (c) => {
        const p = await sembrarPedido(c, {
          estado: "enviado",
          pagos: [{ estado: "aprobado" }],
          renglones: [{ precio: 300 }, { precio: 200, preventa: true }],
        });
        const delPedido = async () =>
          (await c.query(consulta(POR_VOLVER))).rows
            .filter((r) => r.numero === p.numero)
            .map((r) => [r.numero, r.estado]);
        expect(await delPedido()).toEqual([]);
        await c.query("set local session_replication_role = replica");
        await c.query("update public.pedidos set regreso_pendiente_desde = now() where id = $1", [p.id]);
        expect(await delPedido()).toEqual([[p.numero, "enviado"]]);
        await c.query("update public.pedidos set estado = 'cancelado' where id = $1", [p.id]);
        await c.query("set local session_replication_role = origin");
        expect(await delPedido()).toEqual([]);
      });
    });

    it("tras la reversa: con la 0049 aplicada, i en false y las 23 con otra definición", async () => {
      expect(await consultaPg(consulta(TRAS_REVERSA))).toEqual([
        {
          sin_funciones_nuevas: false,
          sin_triggers: false,
          check_de_antes: false,
        },
      ]);
      // ii: los md5 son los de la definición vigente antes de la 0049 (lo que copia la reversa).
      const sql = consulta(TRAS_REVERSA_FUNCIONES);
      const esperadas = huellas(sql);
      expect(esperadas.map(([f]) => f).sort()).toEqual([...REDEFINIDAS].sort());
      for (const [firma, h] of esperadas) {
        const nombre = nombreDe(firma);
        expect(h, firma).toBe(md5(cuerpo(ANTES[nombre], nombre)));
      }
      expect(
        porFirma(await consultaPg<{ firma: string; problema: string }>(sql)),
      ).toEqual(otraDefinicion(REDEFINIDAS));
    });

    // La reversa toma candados fuertes: corre sola, como reversa-0049.test.ts.
    it.skipIf(!CON_REVERSA)(
      "tras la reversa: sin lo nuevo y cada función con su cuerpo y sus permisos de antes",
      async () => {
        await enTransaccion(async (c) => {
          await sin0050(c); // la cadena se revierte de la 0050 hacia atrás (B6 T9)
          await sinDatosDe0049(c);
          expect(
            await errorSql(
              c,
              sinTransaccion(leerSql("supabase/reversa/reversa-0049.sql")),
            ),
          ).toBeNull();
          expect((await c.query(consulta(TRAS_REVERSA))).rows).toEqual([
            {
              sin_funciones_nuevas: true,
              sin_triggers: true,
              check_de_antes: true,
            },
          ]);
          const funciones = consulta(TRAS_REVERSA_FUNCIONES);
          expect((await c.query(funciones)).rows).toEqual([]);
          // ii ve un permiso de más o de menos.
          await c.query(
            "grant execute on function public._bolsa_caida(uuid) to service_role",
          );
          await c.query(
            "revoke execute on function public.tareas_hoy() from authenticated",
          );
          expect(porFirma((await c.query(funciones)).rows)).toEqual([
            {
              firma: "public._bolsa_caida(uuid)",
              problema: "service_role la ejecuta",
            },
            {
              firma: "public.tareas_hoy()",
              problema: "authenticated ya no la ejecuta",
            },
          ]);
        });
      },
    );
  },
);
