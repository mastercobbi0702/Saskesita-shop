/**
 * RLS · fabricantes y series (M1, Sección 6 §4.1) contra la Supabase LOCAL.
 *
 * - anon y la clienta leen fabricantes y SOLO las series activas, y no escriben;
 * - la administradora ve también las series ocultas y escribe;
 * - anon no tiene privilegio de escritura (pg_default_acl le daba arwdDxtm);
 * - anon ejecuta normalizar_busqueda (la usará buscar_catalogo, SECURITY INVOKER)
 *   y lee las columnas nuevas de productos.
 *
 * Se SALTA sin Supabase local.
 */
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  admin,
  anonimo,
  crearAdmin,
  crearUsuario,
  type UsuarioPrueba,
} from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { DB_URL, limpiarPorMarca } from "../helpers/limpieza";

const HAY_DB = credencialesPresentes();

describe.skipIf(!HAY_DB)("RLS · fabricantes y series (M1)", () => {
  let jefa: UsuarioPrueba;
  let clienta: UsuarioPrueba;
  const activa = { nombre: `${MARCA} Serie activa`, slug: `${MARCA}-serie-activa` };
  const oculta = {
    nombre: `${MARCA} Serie oculta`,
    slug: `${MARCA}-serie-oculta`,
    activo: false,
  };
  const fab = { nombre: `${MARCA} Fabricante`, slug: `${MARCA}-fabricante` };

  beforeAll(async () => {
    jefa = await crearAdmin();
    clienta = await crearUsuario();
    const a = admin();
    for (const [tabla, fila] of [
      ["franquicias", activa],
      ["franquicias", oculta],
      ["fabricantes", fab],
    ] as const) {
      const { error } = await a.from(tabla).insert(fila);
      if (error) throw new Error(`siembra ${tabla}: ${error.message}`);
    }
  }, 120_000);

  afterAll(async () => {
    await limpiarPorMarca();
  }, 120_000);

  it("anon y la clienta leen los fabricantes y solo las series activas", async () => {
    for (const sb of [anonimo(), clienta.sb]) {
      const series = await sb
        .from("franquicias")
        .select("slug")
        .like("slug", `${MARCA}-%`);
      expect(series.error, series.error?.message).toBeNull();
      expect(series.data!.map((s) => s.slug)).toEqual([activa.slug]);
      const fabs = await sb
        .from("fabricantes")
        .select("slug")
        .like("slug", `${MARCA}-%`);
      expect(fabs.error, fabs.error?.message).toBeNull();
      expect(fabs.data!.map((f) => f.slug)).toEqual([fab.slug]);
    }
  });

  it("la administradora ve también las series ocultas", async () => {
    const { data, error } = await jefa.sb
      .from("franquicias")
      .select("slug")
      .like("slug", `${MARCA}-serie-%`)
      .order("slug");
    expect(error, error?.message).toBeNull();
    expect(data!.map((s) => s.slug)).toEqual([activa.slug, oculta.slug]);
  });

  it("anon y la clienta no crean, no editan y no borran", async () => {
    for (const sb of [anonimo(), clienta.sb]) {
      for (const [tabla, slug] of [
        ["fabricantes", fab.slug],
        ["franquicias", activa.slug],
      ] as const) {
        const ins = await sb
          .from(tabla)
          .insert({ nombre: `${MARCA} intruso ${tabla}`, slug: `${MARCA}-intruso-${tabla}` });
        expect(ins.error, `insert ${tabla}`).not.toBeNull();
        // Sin privilegio (anon) da error; sin política (clienta) afecta 0 filas.
        const upd = await sb.from(tabla).update({ nombre: "x" }).eq("slug", slug).select("id");
        expect(upd.error !== null || upd.data!.length === 0, `update ${tabla}`).toBe(true);
        const del = await sb.from(tabla).delete().eq("slug", slug).select("id");
        expect(del.error !== null || del.data!.length === 0, `delete ${tabla}`).toBe(true);
      }
    }
    const { data } = await admin()
      .from("fabricantes")
      .select("nombre")
      .eq("slug", fab.slug)
      .single();
    expect(data!.nombre).toBe(fab.nombre);
  });

  it("la administradora crea, edita y borra", async () => {
    const slug = `${MARCA}-fab-admin`;
    const ins = await jefa.sb
      .from("fabricantes")
      .insert({ nombre: `${MARCA} Fab admin`, slug, alias: ["FA"] });
    expect(ins.error, ins.error?.message).toBeNull();
    const upd = await jefa.sb
      .from("fabricantes")
      .update({ alias: ["FA", "Fab"] })
      .eq("slug", slug)
      .select("id");
    expect(upd.data).toHaveLength(1);
    const del = await jefa.sb.from("fabricantes").delete().eq("slug", slug).select("id");
    expect(del.data).toHaveLength(1);
  });

  it("RLS activa, seis políticas (la 0045 agrega la escritura de la administradora) y anon sin privilegios de escritura", async () => {
    const pg = new Client({ connectionString: DB_URL });
    await pg.connect();
    try {
      const rls = await pg.query(
        `select relname, relrowsecurity from pg_class
          where oid in ('public.fabricantes'::regclass, 'public.franquicias'::regclass) order by 1`,
      );
      expect(rls.rows).toEqual([
        { relname: "fabricantes", relrowsecurity: true },
        { relname: "franquicias", relrowsecurity: true },
      ]);
      const pol = await pg.query(
        `select policyname from pg_policies
          where schemaname = 'public' and tablename in ('fabricantes','franquicias') order by 1`,
      );
      expect(pol.rows.map((r) => r.policyname)).toEqual([
        "fabricantes_admin_all",
        "fabricantes_escribe_administradora",
        "fabricantes_select_publico",
        "franquicias_admin_all",
        "franquicias_escribe_administradora",
        "franquicias_select_publico",
      ]);
      const priv = await pg.query(
        `select t, p, has_table_privilege('anon', 'public.' || t, p) as tiene
           from unnest(array['fabricantes','franquicias']) t,
                unnest(array['select','insert','update','delete','truncate']) p
          order by 1, 2`,
      );
      for (const r of priv.rows) {
        expect(r.tiene, `${r.t} ${r.p}`).toBe(r.p === "select");
      }
    } finally {
      await pg.end();
    }
  });

  it("anon ejecuta normalizar_busqueda y lee las columnas nuevas de productos", async () => {
    const anon = anonimo();
    const n = await anon.rpc("normalizar_busqueda", { p_texto: "Pokémon 1/7" });
    expect(n.error, n.error?.message).toBeNull();
    expect(n.data).toBe("pokemon 1x7");
    const p = await anon
      .from("productos")
      .select("id,fabricante_id,franquicia_id,escala,altura_cm,material,pais_origen,destacado_portada")
      .limit(1);
    expect(p.error, p.error?.message).toBeNull();
  });
});
