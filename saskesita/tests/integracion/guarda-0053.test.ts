/**
 * P2·T6 · La guarda de la 0053 (contrato 5.1, diseño 16.5) deja pasar la pila y se detiene si falta
 * la 0052, si falta algo de lo que la 0053 usa sin redefinir o si alguna de las cuatro que redefine no
 * es la de la cadena. Corre SOLO el bloque `do $$` de la guarda, dentro de una transacción que se
 * deshace: para simular que algo falta lo renombra, y para simular otra versión la reemplaza.
 * `extensions.unaccent` y su diccionario son de supabase_admin: postgres no los puede renombrar, así
 * que esa rama no tiene prueba aquí (la cubre la previa a del runbook §0053).
 *
 * La 0053 completa dos veces seguidas toma candados fuertes: solo con PRUEBA_ENCENDIDO=1, sola:
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/guarda-0053.test.ts
 */
import { describe, expect, it } from "vitest";
import { leerSql, sinTransaccion } from "../helpers/encendido-bd";
import { credencialesPresentes } from "../helpers/entorno";
import { enTransaccion, errorSql } from "../helpers/pedido-confiable";

const MIGRACION = leerSql("supabase/migrations/0053_chat.sql");

/** El primer bloque `do $$ begin … end $$;` de la migración: la guarda. */
function guarda(): string {
  const bloque = /^do \$\$ begin\n[\s\S]*?\nend \$\$;$/m.exec(MIGRACION);
  if (!bloque) throw new Error("La 0053 no tiene su bloque de guarda");
  return bloque[0];
}

/** Lo que la 0053 usa sin redefinir (0036). */
const USADAS = [
  "public.es_personal(public.rol_admin[])",
  "public._encolar_aviso(uuid,text,text,jsonb,text,timestamptz,timestamptz)",
  "public._acceso_pedido(text,text,uuid)",
  "public.consumir_rate_limit(text,integer,integer)",
  "public._solo_servidor()",
];
/** Las cuatro que la 0053 redefine. */
const REDEFINIDAS = [
  "public.tareas_hoy()",
  "public.mantenimiento_diario()",
  "public._premisa_aviso(public.avisos)",
  "public._render_aviso(public.avisos)",
];

/** Otra versión de cada una, sin la marca que pide la guarda (mismos argumentos y mismo tipo de regreso). */
const OTRA_VERSION = [
  [
    "public.tareas_hoy()",
    `create or replace function public.tareas_hoy() returns jsonb language sql
       as $f$ select '{}'::jsonb $f$`,
    /GUARDA_0053: tareas_hoy no es la de la 0051 \(sin _enviados_sin_entregar\)/,
  ],
  [
    "public.mantenimiento_diario()",
    `create or replace function public.mantenimiento_diario() returns jsonb language sql
       as $f$ select '{}'::jsonb $f$`,
    /GUARDA_0053: mantenimiento_diario no es la de la 0046 \(sin rate_limits\)/,
  ],
  [
    "public._premisa_aviso(public.avisos)",
    `create or replace function public._premisa_aviso(p_aviso public.avisos) returns boolean language sql
       as $f$ select true $f$`,
    /GUARDA_0053: _premisa_aviso no es la de la 0039 \(sin avisame_disponible\)/,
  ],
  [
    "public._render_aviso(public.avisos)",
    `create or replace function public._render_aviso(p_aviso public.avisos) returns jsonb language sql
       as $f$ select '{}'::jsonb $f$`,
    /GUARDA_0053: _render_aviso no es la de la 0039 \(sin avisame_disponible\)/,
  ],
] as const;

describe.skipIf(!credencialesPresentes())("0053 · guarda", () => {
  it("deja pasar la pila (con la 0053 ya puesta: sus cuatro versiones conservan las marcas)", async () => {
    await enTransaccion(async (c) => {
      expect(await errorSql(c, guarda())).toBeNull();
    });
  });

  it("se detiene sin la 0052: «Falta la 0052 (corregir_envio_pedido)»", async () => {
    await enTransaccion(async (c) => {
      await c.query("alter function public.corregir_envio_pedido(uuid,jsonb,text) rename to t6_guarda_0053_oculta");
      expect(await errorSql(c, guarda())).toMatch(/Falta la 0052 \(corregir_envio_pedido\): aplícala antes/);
    });
  });

  it.each([
    ...USADAS.map((firma) => [firma, /GUARDA_0053: falta es_personal, _encolar_aviso/] as const),
    ...REDEFINIDAS.map((firma) => [firma, /GUARDA_0053: falta tareas_hoy, mantenimiento_diario, _premisa_aviso o _render_aviso/] as const),
  ])("se detiene si falta %s", async (firma, motivo) => {
    await enTransaccion(async (c) => {
      await c.query(`alter function ${firma} rename to t6_guarda_0053_oculta`);
      expect(await errorSql(c, guarda())).toMatch(motivo);
    });
  });

  it.each(OTRA_VERSION)("se detiene si %s es otra versión", async (_firma, otra, motivo) => {
    await enTransaccion(async (c) => {
      await c.query(otra);
      expect(await errorSql(c, guarda())).toMatch(motivo);
    });
  });

  // Candados fuertes: solo con PRUEBA_ENCENDIDO=1, sola (ver arriba).
  it.skipIf(process.env.PRUEBA_ENCENDIDO !== "1")(
    "la 0053 completa se aplica dos veces seguidas sin error (re-ejecutable, R2)",
    async () => {
      const completa = sinTransaccion(MIGRACION);
      await enTransaccion(async (c) => {
        expect(await errorSql(c, completa)).toBeNull();
        expect(await errorSql(c, completa)).toBeNull();
      });
    },
    120_000,
  );
});
