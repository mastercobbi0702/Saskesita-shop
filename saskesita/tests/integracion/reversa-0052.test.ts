/**
 * Parte 2 (0052) · reversa-0052.sql deja la base como estaba antes de la 0052:
 * quita corregir_envio_pedido y regresa el comentario de pedidos.direccion_envio al
 * de la 0001 (copia literal). Lo que la 0052 dejó en los datos (direcciones ya
 * corregidas, filas CORREGIR_ENVIO, avisos envio_corregido) se queda.
 * Huella: md5 de pg_get_functiondef y permisos de la función, y el comentario.
 * Reversa → H0; otra vez → H0; 0052 → H1; otra vez → H1; reversa → H0. Corre DENTRO
 * de una transacción que se deshace y toma candados sobre `pedidos`, así que corre SOLA:
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/reversa-0052.test.ts
 */
import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import { leerSql, sinTransaccion } from "../helpers/encendido-bd";
import { credencialesPresentes } from "../helpers/entorno";
import { enTransaccion, errorSql } from "../helpers/pedido-confiable";

const ACTIVA = credencialesPresentes() && process.env.PRUEBA_ENCENDIDO === "1";
const A0052 = "supabase/migrations/0052_corregir_envio.sql";
const REVERSA = "supabase/reversa/reversa-0052.sql";
const COMENTARIO_0001 = "Snapshot JSON de la dirección de envío (inmutable).";

interface Huella {
  funcion: string | null;
  comentario: string | null;
}

async function huella(c: Client): Promise<Huella> {
  const { rows } = await c.query<Huella>(
    `select (select md5(pg_get_functiondef(p.oid)) || '|' || coalesce(array_to_string(p.proacl, ','), '')
               from pg_proc p where p.oid = to_regprocedure('public.corregir_envio_pedido(uuid,jsonb,text)')) as funcion,
            col_description('public.pedidos'::regclass,
                            (select attnum from pg_attribute
                              where attrelid = 'public.pedidos'::regclass and attname = 'direccion_envio')::int) as comentario`,
  );
  return rows[0];
}

async function correr(c: Client, archivo: string): Promise<void> {
  const error = await errorSql(c, sinTransaccion(leerSql(archivo)));
  expect(error, `${archivo}: ${error}`).toBeNull();
}

describe("reversa-0052.sql · texto", () => {
  it("solo quita la función y devuelve el comentario de la 0001, copiado literal", () => {
    const reversa = leerSql(REVERSA);
    expect(reversa).toContain("drop function if exists public.corregir_envio_pedido(uuid, jsonb, text);");
    expect(reversa).toContain(`comment on column public.pedidos.direccion_envio is '${COMENTARIO_0001}';`);
    expect(leerSql("supabase/migrations/0001_schema.sql")).toContain(
      `comment on column pedidos.direccion_envio is '${COMENTARIO_0001}';`,
    );
    expect(reversa).toMatch(/^begin;$/m);
    expect(reversa).toMatch(/^commit;$/m);
    // La 0052 no crea ni redefine ninguna otra función.
    expect([...leerSql(A0052).matchAll(/create (or replace )?function public\.(\w+)\(/g)].map((m) => m[2])).toEqual([
      "corregir_envio_pedido",
    ]);
  });
});

describe.skipIf(!ACTIVA)("reversa-0052.sql · en la pila (transacción que se deshace)", () => {
  it("reversa → H0 dos veces; 0052 → H1 dos veces; reversa → H0", async () => {
    await enTransaccion(async (c) => {
      const h1 = await huella(c);
      expect(h1.funcion).not.toBeNull();
      expect(h1.comentario).toMatch(/^Snapshot JSON de la dirección de envío\. Solo cambia con corregir_envio_pedido \(0052\)/);

      await correr(c, REVERSA);
      const h0 = await huella(c);
      expect(h0).toEqual({ funcion: null, comentario: COMENTARIO_0001 });
      await correr(c, REVERSA);
      expect(await huella(c)).toEqual(h0);

      await correr(c, A0052);
      expect(await huella(c)).toEqual(h1);
      await correr(c, A0052);
      expect(await huella(c)).toEqual(h1);

      await correr(c, REVERSA);
      expect(await huella(c)).toEqual(h0);
    });
  }, 120_000);

  it("la 0052 no aplica sin la 0051", async () => {
    await enTransaccion(async (c) => {
      await c.query("drop function public.buscar_pedidos_panel(text, integer)");
      expect(await errorSql(c, sinTransaccion(leerSql(A0052)))).toContain("Falta la 0051");
    });
  }, 60_000);
});
