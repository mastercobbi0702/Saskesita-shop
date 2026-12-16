/**
 * RLS · buscar_catalogo (M2, Sección 6 §4.1) contra la Supabase LOCAL.
 * - anon la ejecuta; es SECURITY INVOKER (aplica la RLS de quien llama),
 *   STABLE y con search_path vacío;
 * - una entrada basura nunca da error: toma los valores por omisión;
 * - una serie oculta no se resuelve en el contexto ni filtra nada.
 * Se SALTA sin Supabase local.
 */
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, anonimo } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { DB_URL, limpiarPorMarca } from "../helpers/limpieza";

const HAY_DB = credencialesPresentes();

describe.skipIf(!HAY_DB)("RLS · buscar_catalogo (M2)", () => {
  const oculta = `${MARCA}-serie-oculta-m2`;

  beforeAll(async () => {
    const { error } = await admin()
      .from("franquicias")
      .insert({ nombre: `${MARCA} Serie oculta M2`, slug: oculta, activo: false });
    if (error) throw new Error(`siembra: ${error.message}`);
  });

  afterAll(async () => {
    await limpiarPorMarca();
  });

  it("anon la ejecuta y es SECURITY INVOKER, STABLE y con search_path vacío", async () => {
    const r = await anonimo().rpc("buscar_catalogo", { p_filtros: { por_pagina: 1 } });
    expect(r.error, r.error?.message).toBeNull();
    const pg = new Client({ connectionString: DB_URL });
    await pg.connect();
    try {
      const { rows } = await pg.query(
        `select prosecdef, provolatile, proconfig,
                has_function_privilege('anon', oid, 'execute') as anon,
                has_function_privilege('authenticated', oid, 'execute') as autenticado
           from pg_proc where oid = 'public.buscar_catalogo(jsonb)'::regprocedure`,
      );
      expect(rows[0]).toEqual({
        prosecdef: false,
        provolatile: "s",
        proconfig: ['search_path=""'],
        anon: true,
        autenticado: true,
      });
    } finally {
      await pg.end();
    }
  });

  it("una entrada basura no da error: toma los valores por omisión", async () => {
    const basura: unknown[] = [
      null,
      [],
      "x",
      5,
      {
        q: 123,
        pagina: "abc",
        por_pagina: -5,
        excluir_id: "no-es-uuid",
        categoria: "DROP TABLE productos",
        orden: "cualquiera",
        stock_max: "x",
        tipo: "otro",
      },
    ];
    for (const p of basura) {
      const r = await anonimo().rpc("buscar_catalogo", { p_filtros: p as never });
      expect(r.error, JSON.stringify(p)).toBeNull();
      expect(r.data, JSON.stringify(p)).toMatchObject({
        pagina: 1,
        por_pagina: 24,
        orden: "nuevos",
        modo: null,
      });
    }
  });

  it("una serie oculta no se resuelve ni deja ver productos", async () => {
    const r = await anonimo().rpc("buscar_catalogo", { p_filtros: { franquicia: oculta } });
    expect(r.error).toBeNull();
    expect(r.data).toMatchObject({ total: 0, contexto: { franquicia: null } });
  });
});
