/**
 * M1 · Modelo de descubrimiento (Sección 6 §1.2, fase 7a) contra la Supabase
 * LOCAL: normalizar_busqueda, la columna generada `busqueda`, los CHECK, el
 * destacado único, los nombres únicos normalizados y el bloque de datos
 * (fabricantes desde `marca`, especificaciones desde `atributos`).
 *
 * El bloque de datos se lee del archivo de la migración (entre `-- <datos>` y
 * `-- </datos>`) y se corre DOS veces dentro de una transacción que se
 * deshace: así se prueba contra filas sembradas y se prueba que es idempotente
 * sin dejar nada en la base.
 *
 * Se SALTA sin Supabase local.
 */
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { DB_URL } from "../helpers/limpieza";
import { crearVariante, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

/** Lee M1 sin depender de su número (es provisional; maestro §9). */
function leerM1(): string {
  const dir = resolve(process.cwd(), "supabase/migrations");
  const archivo = readdirSync(dir).find((f) =>
    /^\d{4}_descubrimiento_modelo\.sql$/.test(f),
  );
  if (!archivo) throw new Error("No está la migración *_descubrimiento_modelo.sql");
  return readFileSync(resolve(dir, archivo), "utf8");
}

/** El bloque de datos de M1, entre `-- <datos>` y `-- </datos>`. */
function bloqueDatos(): string {
  const m = /-- <datos>\n([\s\S]*?)-- <\/datos>/.exec(leerM1());
  if (!m) throw new Error("M1 no trae las marcas -- <datos> / -- </datos>");
  return m[1];
}

describe.skipIf(!HAY_DB)("M1 · modelo de descubrimiento", () => {
  const pg = new Client({ connectionString: DB_URL });

  beforeAll(async () => {
    await pg.connect();
  });

  afterAll(async () => {
    await pg.end();
    await limpiarTodo();
  }, 120_000);

  async function normalizar(texto: string | null): Promise<string | null> {
    const { rows } = await pg.query<{ n: string | null }>(
      "select public.normalizar_busqueda($1::text) as n",
      [texto],
    );
    return rows[0].n;
  }

  it.each([
    ["Pokémon", "pokemon"],
    ["Figura Scale 1/7 Rem", "figura scale 1x7 rem"],
    ["Barco Yamato 1/700", "barco yamato 1x700"],
    ["Peluche Pikachu 30cm", "peluche pikachu 30 cm"],
    ["Gundam HG 1/144 RX-78", "gundam hg 1x144 rx 78"],
    ["Manga Vol. 1 (ESP)", "manga vol 1 esp"],
    ["Yu-Gi-Oh!", "yu gi oh"],
    ["Pokémon: ¡Figura 1/7 de 25cm!", "pokemon figura 1x7 de 25 cm"],
    ["ねんどろいど", ""],
  ])("normalizar_busqueda(%j) = %j", async (texto, esperado) => {
    expect(await normalizar(texto)).toBe(esperado);
  });

  it("normalizar_busqueda es IMMUTABLE y STRICT, con search_path vacío, y recorta a 500 caracteres", async () => {
    const { rows } = await pg.query(
      `select provolatile, proisstrict, prosecdef, proconfig
         from pg_proc where oid = 'public.normalizar_busqueda(text)'::regprocedure`,
    );
    expect(rows[0].provolatile).toBe("i");
    expect(rows[0].proisstrict).toBe(true);
    expect(rows[0].prosecdef).toBe(false);
    expect(rows[0].proconfig).toEqual(['search_path=""']);
    expect(await normalizar(null)).toBeNull();
    expect((await normalizar("a".repeat(800)))!.length).toBe(500);
  });

  it("busqueda junta nombre, escala y la marca heredada; con fabricante ya no usa la marca", async () => {
    const a = admin();
    const { productoId } = await crearVariante({ precio: 100 });
    const leer = async () =>
      (
        await a
          .from("productos")
          .select("busqueda")
          .eq("id", productoId)
          .single()
      ).data!.busqueda as string;

    const upd = await a
      .from("productos")
      .update({
        nombre: `${MARCA} Figura Nezuko`,
        escala: "1/7",
        marca: "Good Smile",
      })
      .eq("id", productoId);
    expect(upd.error, upd.error?.message).toBeNull();
    expect(await leer()).toBe(`${MARCA} figura nezuko 1x7 good smile`);

    const fab = await a
      .from("fabricantes")
      .insert({ nombre: `${MARCA} Good Smile`, slug: `${MARCA}-good-smile-b` })
      .select("id")
      .single();
    expect(fab.error, fab.error?.message).toBeNull();
    await a
      .from("productos")
      .update({ fabricante_id: fab.data!.id })
      .eq("id", productoId);
    expect(await leer()).toBe(`${MARCA} figura nezuko 1x7`);
  });

  it("los CHECK rechazan especificaciones fuera de rango y aceptan las válidas", async () => {
    const a = admin();
    const { productoId } = await crearVariante({ precio: 100 });
    for (const cambio of [
      { altura_cm: 0 },
      { altura_cm: 1000 },
      { escala: " " },
      { escala: "x".repeat(21) },
      { material: "" },
      { pais_origen: "J" },
      { pais_origen: "x".repeat(61) },
    ]) {
      const { error } = await a
        .from("productos")
        .update(cambio)
        .eq("id", productoId);
      expect(error?.code, JSON.stringify(cambio)).toBe("23514");
    }
    const { error } = await a
      .from("productos")
      .update({
        altura_cm: 15.5,
        escala: "1/7",
        material: "PVC",
        pais_origen: "Japón",
      })
      .eq("id", productoId);
    expect(error, error?.message).toBeNull();
  });

  it("pais_origen no tiene valor por omisión y admite nulo (A.6)", async () => {
    const { rows } = await pg.query(
      `select column_default, is_nullable from information_schema.columns
        where table_schema = 'public' and table_name = 'productos' and column_name = 'pais_origen'`,
    );
    expect(rows).toEqual([{ column_default: null, is_nullable: "YES" }]);
  });

  it("solo un producto puede estar en destacado_portada", async () => {
    const p1 = await crearVariante({ precio: 100 });
    const p2 = await crearVariante({ precio: 100 });
    await pg.query("begin");
    try {
      await pg.query(
        "update public.productos set destacado_portada = false where destacado_portada",
      );
      await pg.query(
        "update public.productos set destacado_portada = true where id = $1",
        [p1.productoId],
      );
      await expect(
        pg.query(
          "update public.productos set destacado_portada = true where id = $1",
          [p2.productoId],
        ),
      ).rejects.toMatchObject({ code: "23505" });
    } finally {
      await pg.query("rollback");
    }
  });

  it("el nombre normalizado es único; dos nombres no latinos (normalizan a '') no chocan", async () => {
    const a = admin();
    const ok = await a
      .from("fabricantes")
      .insert({ nombre: `${MARCA} Bandai`, slug: `${MARCA}-bandai` });
    expect(ok.error, ok.error?.message).toBeNull();
    const dup = await a
      .from("fabricantes")
      .insert({ nombre: `${MARCA} BANDÁI`, slug: `${MARCA}-bandai-2` });
    expect(dup.error?.code).toBe("23505");
    for (const slug of [`${MARCA}-jp-1`, `${MARCA}-jp-2`]) {
      const jp = await a.from("fabricantes").insert({ nombre: "バンダイ", slug });
      expect(jp.error, jp.error?.message).toBeNull();
    }
  });

  it("el bloque de datos crea fabricantes desde marca y llena escala, altura y material sin tocar marca ni atributos; es idempotente", async () => {
    const datos = bloqueDatos();
    const ins = `insert into public.productos (nombre, slug, precio_base, estado, marca, atributos)
                 values ($1, $2, 100, 'borrador', $3, $4::jsonb) returning id`;
    await pg.query("begin");
    try {
      const atr = JSON.stringify([
        { etiqueta: "Escala", valor: "1/7" },
        { etiqueta: "Altura", valor: "25,5 cm" },
        { etiqueta: "Materiales", valor: "PVC y ABS" },
      ]);
      const p1 = (
        await pg.query(ins, [`${MARCA} B1`, `${MARCA}-b1`, ` ${MARCA} Max Factory `, atr])
      ).rows[0].id as string;
      const p2 = (
        await pg.query(ins, [
          `${MARCA} B2`,
          `${MARCA}-b2`,
          `${MARCA} MAX FACTORY`,
          // «0 cm» no pasa el CHECK altura_cm > 0: debe quedar null, no abortar.
          JSON.stringify([{ etiqueta: "Alto", valor: "0 cm" }]),
        ])
      ).rows[0].id as string;
      const p3 = (
        await pg.query(ins, [
          `${MARCA} B3`,
          `${MARCA}-b3`,
          "マックスファクトリー",
          JSON.stringify([{ etiqueta: "Tamaño", valor: "aprox 15cm" }]),
        ])
      ).rows[0].id as string;
      // Una etiqueta de medida que no dice «NN cm» no tapa a la que sí.
      const p4 = (
        await pg.query(ins, [
          `${MARCA} B4`,
          `${MARCA}-b4`,
          null,
          JSON.stringify([
            { etiqueta: "Medida", valor: "grande" },
            { etiqueta: "Altura", valor: "25 cm" },
          ]),
        ])
      ).rows[0].id as string;
      // El fabricante toma el nombre del producto más antiguo con esa marca.
      await pg.query(
        "update public.productos set creado_en = now() - interval '1 day' where id = $1",
        [p1],
      );

      await pg.query(datos);
      await pg.query(datos); // idempotente

      const fab = await pg.query(
        "select id, nombre, slug from public.fabricantes where slug like $1",
        [`${MARCA}-max-factory%`],
      );
      expect(fab.rows).toHaveLength(1);
      expect(fab.rows[0]).toMatchObject({
        nombre: `${MARCA} Max Factory`,
        slug: `${MARCA}-max-factory`,
      });

      const { rows } = await pg.query(
        `select id, marca, atributos, fabricante_id, escala, altura_cm::text as altura, material
           from public.productos where id = any($1::uuid[]) order by slug`,
        [[p1, p2, p3, p4]],
      );
      expect(rows[0]).toMatchObject({
        fabricante_id: fab.rows[0].id,
        escala: "1/7",
        altura: "25.5",
        material: "PVC y ABS",
        marca: ` ${MARCA} Max Factory `,
      });
      expect(rows[0].atributos).toHaveLength(3);
      expect(rows[1]).toMatchObject({ fabricante_id: fab.rows[0].id, altura: null });
      expect(rows[2]).toMatchObject({ fabricante_id: null, altura: null });
      expect(rows[3]).toMatchObject({ fabricante_id: null, altura: "25.0" });
    } finally {
      await pg.query("rollback");
    }
  });
});
