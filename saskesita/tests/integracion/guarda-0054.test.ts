/**
 * Parte 6 (0054) · La guarda de la 0054 (contrato 5.6) deja pasar la pila con la 0053, y también con la 0054
 * aplicada: los cuerpos nuevos de las cinco conservan las marcas que busca. Se detiene si falta algo de la 0053,
 * una de las funciones que usan los cuerpos sin redefinir, o si una de las cinco no es la de la cadena. Corre SOLO
 * el bloque `do $$` de la guarda, dentro de una transacción que se deshace. Renombrar una función no toma candados
 * de tablas; renombrar una tabla, redefinir una función o aplicar la 0054 completa sí: eso corre solo con
 * PRUEBA_ENCENDIDO=1 y sin otras suites:
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/guarda-0054.test.ts
 */
import { describe, expect, it } from "vitest";
import { leerSql, sinTransaccion } from "../helpers/encendido-bd";
import { credencialesPresentes } from "../helpers/entorno";
import { enTransaccion, errorSql } from "../helpers/pedido-confiable";

const MIGRACION = leerSql("supabase/migrations/0054_constancia_chat.sql");
const HAY_DB = credencialesPresentes();
const ACTIVA = HAY_DB && process.env.PRUEBA_ENCENDIDO === "1";

/** El primer bloque `do $$ begin … end $$;` de la migración: la guarda. */
function guarda(): string {
  const bloque = /^do \$\$ begin\n[\s\S]*?\nend \$\$;$/m.exec(MIGRACION);
  if (!bloque) throw new Error("La 0054 no tiene su bloque de guarda");
  return bloque[0];
}

/** Lo que usan los cuerpos de §4 sin redefinirlo (GUARDA_0054: falta …). */
const QUE_USAN = [
  "public._bloquear_pedido(uuid)",
  "public._cancelacion_clienta(uuid,timestamptz,uuid[],jsonb)",
  "public._cancelacion_ya_hecha(uuid,uuid[])",
  "public._crear_cargo_envio_extra(uuid)",
  "public._devolver_hasta(timestamptz)",
  "public.aprobar_revision(uuid,uuid[],numeric,text,text,date)",
];
const TABLAS_0053 = ["public.conversaciones", "public.mensajes", "public.mensajes_fotos"];

/** Cada una de las cinco con un cuerpo que no es el de la cadena: misma firma, mismos nombres y valores por omisión. */
const OTRA_VERSION: [string, string][] = [
  [
    "cancelar_pedido_panel",
    "public.cancelar_pedido_panel(p_pedido_id uuid, p_motivo text, p_destino text default 'ofrecer_eleccion', p_constancia jsonb default null, p_nota_interna text default null)",
  ],
  [
    "cancelar_solo_preventa_panel",
    "public.cancelar_solo_preventa_panel(p_pedido_id uuid, p_origen text, p_avisado_en timestamptz, p_telefono_coincide boolean, p_nota text, p_monto_recibido numeric default null, p_referencia text default null, p_fecha_transferencia date default null)",
  ],
  [
    "cancelar_por_clienta_panel",
    "public.cancelar_por_clienta_panel(p_pedido_id uuid, p_origen text, p_avisado_en timestamptz, p_telefono_coincide boolean, p_nota text, p_item_ids uuid[] default null)",
  ],
  [
    "enviar_existencia_mixto",
    "public.enviar_existencia_mixto(p_pedido_id uuid, p_origen text, p_avisado_en timestamptz, p_nota text)",
  ],
  [
    "registrar_devolucion_panel",
    "public.registrar_devolucion_panel(p_pedido_id uuid, p_tipo text, p_origen text, p_avisado_en timestamptz, p_item_ids uuid[], p_nota text)",
  ],
];

describe.skipIf(!HAY_DB)("0054 · guarda", () => {
  it("deja pasar la pila con la 0054 aplicada: las cinco conservan sus marcas", async () => {
    await enTransaccion(async (c) => {
      expect(await errorSql(c, guarda())).toBeNull();
    });
  });

  it.each([
    ...QUE_USAN.map((firma) => [firma, /^GUARDA_0054: falta _bloquear_pedido/] as const),
    ["public.mensajes_de_pedido_panel(uuid,integer)", /^Falta la 0053 \(chat\): aplícala antes$/] as const,
  ])("se detiene si falta %s", async (firma, motivo) => {
    await enTransaccion(async (c) => {
      await c.query(`alter function ${firma} rename to t0_guarda_0054_oculta`);
      expect(await errorSql(c, guarda())).toMatch(motivo);
    });
  });
});

// Candados fuertes: solo con PRUEBA_ENCENDIDO=1, sola (ver arriba).
describe.skipIf(!ACTIVA)("0054 · guarda (renombra tablas y redefine funciones)", () => {
  it.each(TABLAS_0053)("se detiene si falta la tabla %s", async (tabla) => {
    await enTransaccion(async (c) => {
      await c.query(`alter table ${tabla} rename to t0_guarda_0054_oculta`);
      expect(await errorSql(c, guarda())).toMatch(/^Falta la 0053 \(chat\): aplícala antes$/);
    });
  });

  it.each(OTRA_VERSION)("se detiene si %s no es la de la cadena", async (_nombre, cabecera) => {
    await enTransaccion(async (c) => {
      await c.query(
        `create or replace function ${cabecera} returns jsonb language plpgsql security definer set search_path = ''
           as $f$ begin return '{}'::jsonb; end $f$`,
      );
      expect(await errorSql(c, guarda())).toMatch(
        /^GUARDA_0054: alguna de las cinco funciones de dinero no es la de la cadena \(0048 y 0049\)$/,
      );
    });
  });

  it(
    "la 0054 completa se aplica dos veces seguidas sin error (re-ejecutable, R2)",
    async () => {
      const completa = sinTransaccion(MIGRACION);
      await enTransaccion(async (c) => {
        expect(await errorSql(c, completa)).toBeNull();
        expect(await errorSql(c, completa)).toBeNull();
      });
    },
    60_000,
  );
});
