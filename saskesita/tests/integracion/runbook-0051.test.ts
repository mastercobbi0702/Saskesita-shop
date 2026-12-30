/**
 * Parte 1 (0051) · Las previas y la verificación del runbook §0051 (docs/runbooks/antes-de-encender.md) dan
 * lo esperado en la pila con la 0051 y ven lo que se sale de lo esperado: algo que falta, un permiso de más
 * o de menos, una función con otra definición u otros atributos. La huella por función (md5 del cuerpo) es
 * la del archivo de la 0051, también la de tareas_hoy (D3: la 0051 la redefine; la previa c y la verificación
 * tras la reversa miran que sea la de la 0049). Corre el SQL tal como está escrito en el runbook; lo que cambia el esquema va
 * en una transacción que se deshace. El caso que corre la reversa solo corre con PRUEBA_ENCENDIDO=1, solo:
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/runbook-0051.test.ts
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { leerSql, sinTransaccion } from "../helpers/encendido-bd";
import { credencialesPresentes } from "../helpers/entorno";
import { historialComoProduccion, registrarFueraDeLaCadena, VERSION_0033 } from "../helpers/historial";
import { consultaPg, enTransaccion, errorSql } from "../helpers/pedido-confiable";

const RUNBOOK = readFileSync(
  fileURLToPath(new URL("../../../docs/runbooks/antes-de-encender.md", import.meta.url)),
  "utf8",
);
const CON_REVERSA = process.env.PRUEBA_ENCENDIDO === "1";
const A0051 = "0051_buscador_panel.sql";

/** La sección §0051 del runbook. */
function seccion0051(): string {
  if (!RUNBOOK.includes("## §0051")) throw new Error("El runbook no tiene la sección §0051");
  const desde = RUNBOOK.slice(RUNBOOK.indexOf("## §0051"));
  const fin = desde.indexOf("\n## ", 1);
  return fin < 0 ? desde : desde.slice(0, fin);
}

/** El bloque ```sql que sigue a `marca` dentro de la sección §0051. */
function consulta(marca: string): string {
  const seccion = seccion0051();
  const i = seccion.indexOf(marca);
  if (i < 0) throw new Error(`El runbook §0051 no tiene «${marca}»`);
  const bloque = /```sql\n([\s\S]*?)```/.exec(seccion.slice(i));
  if (!bloque) throw new Error(`«${marca}» no trae su consulta`);
  return bloque[1];
}

const definicion = (nombre: string) => new RegExp(`create (or replace )?function public\\.${nombre}\\(`, "g");
/** El cuerpo (prosrc) de la última definición de `nombre` en la 0051. */
function cuerpo(nombre: string): string {
  const sql = leerSql(`supabase/migrations/${A0051}`);
  const todas = [...sql.matchAll(definicion(nombre))];
  if (todas.length === 0) throw new Error(`${A0051} no define ${nombre}`);
  const desde = sql.indexOf("$$", todas[todas.length - 1].index) + 2;
  return sql.slice(desde, sql.indexOf("$$", desde));
}
const md5 = (texto: string) => createHash("md5").update(texto).digest("hex");
const nombreDe = (firma: string) => firma.slice("public.".length, firma.indexOf("("));
/** Los pares (firma, md5) de la consulta de huella del runbook. */
const huellas = (sql: string) => [...sql.matchAll(/\('(public\.[^']+)', '([0-9a-f]{32})'/g)].map((m) => [m[1], m[2]]);
const MIGRACIONES = fileURLToPath(new URL("../../supabase/migrations/", import.meta.url));
/**
 * D9 (contrato): las firmas de la huella que una migración posterior a la 0051 vuelve a definir (la 0053
 * redefine tareas_hoy). Copia de runbook-0046.test.ts:108-115, con la 0051 como corte.
 */
function redefinidasDespues(firmas: string[]): string[] {
  const despues = readdirSync(MIGRACIONES)
    .filter((f) => /^\d{4}_.*\.sql$/.test(f) && f.slice(0, 4) > "0051")
    .map((f) => readFileSync(MIGRACIONES + f, "utf8"));
  return firmas.filter((f) => despues.some((sql) => definicion(nombreDe(f)).test(sql))).sort();
}

const PREVIA_A = "**a) Lo que la 0051 necesita.**";
const PREVIA_B = "**b) Todavía no se aplicó.**";
const PREVIA_C = "**c) tareas_hoy es la de la 0049.**";
const FUNCIONES = "**1. Las funciones nuevas.**";
const PERMISOS = "**2. Permisos de las funciones.**";
const HUELLA = "**3. Huella por función.**";
const APAGADA = "**4. Nada se encendió.**";
const TRAS_REVERSA = "**i) Lo nuevo ya no está.**";
const NUEVAS = [
  "public._enviados_sin_entregar()",
  "public.buscar_clientas_panel(text,integer)",
  "public.buscar_pedidos_panel(text,integer)",
  "public.enviados_sin_entregar_panel()",
  "public.pedidos_de_clienta_panel(uuid)",
];
/** D3: la 0051 redefine tareas_hoy; su huella también es la del archivo. */
const CON_HUELLA = [...NUEVAS, "public.tareas_hoy()"].sort();
/** Las filas de una consulta, ordenadas en JS (el orden de `order by 1` depende de la intercalación). */
const ordenadas = <T extends object>(filas: T[]) =>
  [...filas].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));

// Solo texto: corre siempre.
describe("Runbook §0051 · texto", () => {
  it("§0051 tiene qué hace, previas, aplicar, verificación, reversa y ensayo en local", () => {
    const s = seccion0051();
    for (const t of [
      "### Qué hace",
      "### Previas (solo lectura)",
      "### Aplicar",
      "### Verificación (solo lectura)",
      "### Textos nuevos",
      "### Reversa",
      "### Ensayo en local",
      "saskesita/supabase/migrations/0051_buscador_panel.sql",
      "saskesita/supabase/reversa/reversa-0051.sql",
      "`aplicar-0051.sh`",
      "`0050-verificada`",
      "`feat/panel-y-respaldo`",
      "tests/integracion/buscador-panel-costo.test.ts",
      "tests/integracion/enviados-sin-entregar.test.ts",
      "`_enviados_sin_entregar()`",
      "`enviados_sin_entregar_panel()`",
    ])
      expect(s, t).toContain(t);
    // Después de la §0050 y antes de la lista de la Etapa B (la Parte 2 pone su §0052 después de esta).
    const i0050 = RUNBOOK.indexOf("## §0050");
    const i0051 = RUNBOOK.indexOf("## §0051");
    expect(i0051).toBeGreaterThan(i0050);
    expect(RUNBOOK.indexOf("## Etapa B · lo que falta para encender")).toBeGreaterThan(i0051);
  });
});

describe.skipIf(!credencialesPresentes())("Runbook §0051 · previas y verificación", () => {
  it("previa a: ninguna fila; y ve lo que falta", async () => {
    expect(await consultaPg(consulta(PREVIA_A))).toEqual([]);
    await enTransaccion(async (c) => {
      await c.query("set local lock_timeout = '5s'");
      await c.query("alter function public.pendientes_aviso_privacidad(boolean) rename to pendientes_aviso_privacidad_x");
      await c.query("alter function public.es_administradora() rename to es_administradora_x");
      await c.query("alter function public._mas_dias_habiles(timestamptz, integer, boolean) rename to _mas_dias_habiles_x");
      expect(ordenadas((await c.query(consulta(PREVIA_A))).rows)).toEqual([
        { falta: "public._mas_dias_habiles(timestamptz,integer,boolean)" },
        { falta: "public.es_administradora()" },
        { falta: "public.pendientes_aviso_privacidad(boolean)" },
      ]);
    });
  });

  it("previa b: con la 0051 aplicada y con el historial como el de producción (0050)", async () => {
    const [b] = await consultaPg<{ sin_funciones: boolean; tienda_encendida: boolean; ultima: string }>(
      consulta(PREVIA_B),
    );
    expect(b).toMatchObject({ sin_funciones: false, tienda_encendida: false });
    // db reset registró la 0051 (o la 0050 si la 0051 se aplicó con psql).
    expect(b.ultima >= "0050", b.ultima).toBe(true);
    await enTransaccion(async (t) => {
      await historialComoProduccion(t, "0050");
      expect((await t.query(consulta(PREVIA_B))).rows[0]).toMatchObject({ ultima: "0050", ultima_larga: VERSION_0033 });
      const nueva = await registrarFueraDeLaCadena(t);
      expect((await t.query(consulta(PREVIA_B))).rows[0].ultima_larga).toBe(nueva);
    });
  });

  it("previa c: con la 0051 aplicada, su tareas_hoy ya no es la de la 0049 (false)", async () => {
    expect(await consultaPg(consulta(PREVIA_C))).toEqual([{ tareas_hoy_de_la_0049: false }]);
  });

  it("1 · las funciones nuevas están; y ve la que falta", async () => {
    expect(await consultaPg(consulta(FUNCIONES))).toEqual([]);
    await enTransaccion(async (c) => {
      await c.query("set local lock_timeout = '5s'");
      await c.query("alter function public.buscar_clientas_panel(text, integer) rename to buscar_clientas_panel_x");
      expect((await c.query(consulta(FUNCIONES))).rows).toEqual([
        { falta: "función public.buscar_clientas_panel(text,integer)" },
      ]);
    });
  });

  it("2 · permisos: solo authenticated; y ve un permiso de más o de menos", async () => {
    expect(await consultaPg(consulta(PERMISOS))).toEqual([]);
    await enTransaccion(async (c) => {
      await c.query("set local lock_timeout = '5s'");
      await c.query("grant execute on function public.buscar_pedidos_panel(text, integer) to anon");
      await c.query("revoke execute on function public.buscar_clientas_panel(text, integer) from authenticated");
      await c.query("grant execute on function public.pedidos_de_clienta_panel(uuid) to service_role");
      await c.query("grant execute on function public._enviados_sin_entregar() to authenticated");
      await c.query("revoke execute on function public.enviados_sin_entregar_panel() from authenticated");
      expect(ordenadas((await c.query(consulta(PERMISOS))).rows)).toEqual(
        ordenadas([
          { firma: "public._enviados_sin_entregar()", problema: "authenticated la ejecuta" },
          { firma: "public.buscar_clientas_panel(text,integer)", problema: "authenticated ya no la ejecuta" },
          { firma: "public.buscar_pedidos_panel(text,integer)", problema: "anon la ejecuta" },
          { firma: "public.enviados_sin_entregar_panel()", problema: "authenticated ya no la ejecuta" },
          { firma: "public.pedidos_de_clienta_panel(uuid)", problema: "service_role la ejecuta" },
        ]),
      );
    });
  });

  it("3 · la huella por función es la del archivo de la 0051 y ve otra definición u otros atributos", async () => {
    const sql = consulta(HUELLA);
    const esperadas = huellas(sql);
    expect(esperadas.map(([f]) => f).sort()).toEqual(CON_HUELLA);
    for (const [firma, h] of esperadas) expect(h, firma).toBe(md5(cuerpo(nombreDe(firma))));
    // D9: en la pila, solo sale lo que una migración posterior redefine (la 0053: tareas_hoy).
    const despues = redefinidasDespues(esperadas.map(([f]) => f));
    expect((await consultaPg<{ firma: string }>(sql)).map((r) => r.firma)).toEqual(despues);
    const ajenas = (filas: { firma: string }[]) => filas.filter((f) => !despues.includes(f.firma));
    await enTransaccion(async (c) => {
      await c.query("set local lock_timeout = '5s'");
      const { rows } = await c.query<{ d: string }>(
        "select pg_get_functiondef('public.pedidos_de_clienta_panel(uuid)'::regprocedure) as d",
      );
      const otra = rows[0].d.replace("order by p.creado_en desc, p.id desc", () => "order by p.creado_en, p.id");
      expect(otra).not.toBe(rows[0].d);
      await c.query(otra);
      expect(ajenas((await c.query(sql)).rows)).toEqual([
        { firma: "public.pedidos_de_clienta_panel(uuid)", problema: "otra definición" },
      ]);
    });
    await enTransaccion(async (c) => {
      await c.query("set local lock_timeout = '5s'");
      await c.query("alter function public.buscar_pedidos_panel(text, integer) set search_path = public");
      expect(ajenas((await c.query(sql)).rows)).toEqual([
        {
          firma: "public.buscar_pedidos_panel(text,integer)",
          problema: expect.stringMatching(/^otros atributos: invoker stable search_path=public lenguaje=sql strict=false devuelve=TABLE\(.*\) argumentos=p_q text, p_limite integer DEFAULT 30$/),
        },
      ]);
    });
    // D3: la tareas_hoy de la 0049 (sin leer la regla) ya no es la de la 0051.
    await enTransaccion(async (c) => {
      await c.query("set local lock_timeout = '5s'");
      const m0049 = leerSql("supabase/migrations/0049_preventas_avisame.sql");
      const desde = m0049.indexOf("create or replace function public.tareas_hoy()");
      await c.query(m0049.slice(desde, m0049.indexOf("$$;", desde) + 3));
      expect((await c.query(sql)).rows).toEqual([{ firma: "public.tareas_hoy()", problema: "otra definición" }]);
    });
  });

  it("4 · nada se encendió", async () => {
    expect(await consultaPg(consulta(APAGADA))).toEqual([{ version_esquema: 36, tienda_encendida: false }]);
  });

  it("tras la reversa: con la 0051 aplicada, i en false", async () => {
    expect(await consultaPg(consulta(TRAS_REVERSA))).toEqual([
      { sin_funciones_nuevas: false, tareas_hoy_de_la_0049: false },
    ]);
  });

  // La reversa quita funciones: corre sola, como reversa-0051.test.ts.
  it.skipIf(!CON_REVERSA)("tras la reversa: lo nuevo ya no está, y la previa b dice que no se aplicó", async () => {
    await enTransaccion(async (c) => {
      await c.query("set local lock_timeout = '5s'");
      expect(await errorSql(c, sinTransaccion(leerSql("supabase/reversa/reversa-0051.sql")))).toBeNull();
      expect((await c.query(consulta(TRAS_REVERSA))).rows).toEqual([
        { sin_funciones_nuevas: true, tareas_hoy_de_la_0049: true },
      ]);
      expect((await c.query(consulta(PREVIA_B))).rows[0]).toMatchObject({ sin_funciones: true });
      expect((await c.query(consulta(PREVIA_C))).rows).toEqual([{ tareas_hoy_de_la_0049: true }]);
      expect((await c.query(consulta(FUNCIONES))).rows).toHaveLength(5);
    });
  });
});
