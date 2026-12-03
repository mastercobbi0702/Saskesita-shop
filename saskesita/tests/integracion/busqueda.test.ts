/**
 * M2 · buscar_catalogo (Sección 6 §1.4 y §4.1) contra la Supabase LOCAL.
 *
 * Siembra con la MARCA, que lleva un dígito y por eso se exige exacta: cada
 * búsqueda solo ve lo de esta corrida. Los nombres no usan palabras del seed
 * (Sakura, Totoro, Rem, Chibi, Acrílico, Edición; §4.3, regla 2). Se llama
 * como ANÓNIMO, igual que la tienda web. Se SALTA sin Supabase local.
 */
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, anonimo, crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { DB_URL } from "../helpers/limpieza";
import { crearVariante, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

interface Item {
  id: string;
  nombre: string;
  imagen: string | null;
  imagen2: string | null;
  precio_desde: number;
  anticipo_desde: number | null;
  comprable: boolean;
  motivo_no_comprable: string | null;
  llegada: string | null;
}
interface Resultado {
  total: number;
  pagina: number;
  por_pagina: number;
  orden: string;
  modo: string | null;
  contexto: { franquicia: { slug: string; nombre: string } | null };
  items: Item[];
  facetas: {
    categorias: { slug: string; n: number }[];
    franquicias: { slug: string; n: number }[];
    fabricantes: { slug: string; n: number }[];
  } | null;
  sugerencias: { tipo: string; slug: string; nombre: string; n: number }[];
}

async function buscar(
  filtros: Record<string, unknown>,
  sb = anonimo(),
): Promise<Resultado> {
  const { data, error } = await sb.rpc("buscar_catalogo", { p_filtros: filtros });
  if (error) throw new Error(`buscar_catalogo: ${error.code} ${error.message}`);
  return data as unknown as Resultado;
}

const DIAS = 86_400_000;
const enDias = (n: number) => new Date(Date.now() + n * DIAS).toISOString().slice(0, 10);

describe.skipIf(!HAY_DB)("M2 · buscar_catalogo", () => {
  const ids: Record<string, string> = {};
  const slugFab = `${MARCA}-gsc`;
  const slugKny = `${MARCA}-kny`;
  const slugSanrio = `${MARCA}-sanrio`;
  const slugOculta = `${MARCA}-oculta`;
  let jefa: UsuarioPrueba;

  async function sembrar(
    clave: string,
    nombre: string,
    extra: Partial<Parameters<typeof crearVariante>[0]> = {},
  ): Promise<void> {
    const v = await crearVariante({ precio: 500, ...extra, nombre: `${MARCA} ${nombre}` });
    ids[clave] = v.productoId;
  }

  beforeAll(async () => {
    const a = admin();
    const fab = await a
      .from("fabricantes")
      .insert({ nombre: `${MARCA} Good Smile Company`, slug: slugFab, alias: ["GSC"] })
      .select("id")
      .single();
    const kny = await a
      .from("franquicias")
      .insert({ nombre: `${MARCA} Kimetsu no Yaiba`, slug: slugKny, alias: ["Demon Slayer"] })
      .select("id")
      .single();
    const sanrio = await a
      .from("franquicias")
      .insert({ nombre: `${MARCA} Sanrio`, slug: slugSanrio })
      .select("id")
      .single();
    const oculta = await a
      .from("categorias")
      .insert({ nombre: `${MARCA} Oculta`, slug: slugOculta, activo: false })
      .select("id")
      .single();
    for (const r of [fab, kny, sanrio, oculta]) {
      if (r.error || !r.data) throw new Error(`siembra: ${r.error?.message}`);
    }

    // Búsqueda (§4.1).
    await sembrar("gengar", "Peluche Pokémon Gengar 25cm");
    await sembrar("kuromi", "Peluche Kuromi");
    await sembrar("nezuko", "Figura Nendoroid Nezuko", {
      fabricanteId: fab.data!.id,
      franquiciaId: kny.data!.id,
    });
    await sembrar("rengoku", "Figura 1/7 Rengoku", { franquiciaId: kny.data!.id });
    await sembrar("yamato", "Barco 1/700 Yamato");
    await sembrar("kirby", "Figura 1/8 Kirby 7th");
    await sembrar("gundam", "Gundam HG 1/144 RX-78");
    await sembrar("mikasa", "Figura Mikasa", { fabricanteId: fab.data!.id });
    await sembrar("melody", "Peluche My Melody", {
      franquiciaId: sanrio.data!.id,
      categoriaId: oculta.data!.id,
    });

    // Guardia de aislamiento: MARCA hermana del mismo largo y MARCA más larga.
    const hermana = MARCA.slice(0, -1) + (MARCA.endsWith("a") ? "b" : "a");
    const v1 = await crearVariante({ precio: 500, nombre: `${hermana} Peluche Pokémon` });
    const v2 = await crearVariante({ precio: 500, nombre: `${MARCA}9 Peluche Pokémon` });
    ids.hermana = v1.productoId;
    ids.larga = v2.productoId;

    // Orden, páginas y visibilidad.
    await sembrar("o1", "Orden Uno", { precio: 900, precioOverride: 200 });
    await sembrar("o2", "Orden Dos", { precio: 300 });
    await sembrar("o3", "Orden Tres", { precio: 900 });
    await sembrar("oAgotada", "Orden Agotada", { precio: 100, stock: 0 });
    await sembrar("pvCon", "Tipo Preventa Con", { stock: 5, esPreventa: true });
    await sembrar("pvSin", "Tipo Preventa Sin", { stock: 0, esPreventa: true });
    await sembrar("contado", "Tipo Contado", { stock: 2 });
    await sembrar("borrador", "Tipo Borrador", { estado: "borrador" });
    await sembrar("llTarde", "Llega Tarde", { stock: 0, esPreventa: true, fechaEstimada: enDias(200) });
    await sembrar("llPronto", "Llega Pronto", { stock: 0, esPreventa: true, fechaEstimada: enDias(40) });
    await sembrar("monto", "Anticipo Monto", { precio: 1000, stock: 0, esPreventa: true, anticipoMinimoMonto: 120 });
    // Monto mínimo capturado MAYOR que el precio (nada lo impide): la tarjeta no debe anunciar más de lo que se cobra.
    await sembrar("tope", "Anticipo Tope", { precio: 100, stock: 0, esPreventa: true, anticipoMinimoMonto: 150 });

    jefa = await crearAdmin();
  }, 180_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  const idsDe = (r: Resultado) => r.items.map((i) => i.id).sort();
  const esperados = (...claves: string[]) => claves.map((k) => ids[k]).sort();

  it.each([
    ["pokemon", ["gengar"]],
    ["nezuko nendoroid", ["nezuko"]],
    ["nendoroid nezuko", ["nezuko"]],
    ["peluches", ["gengar", "kuromi", "melody"]],
    ["1/7", ["rengoku"]],
    ["25cm", ["gengar"]],
    ["25 cm", ["gengar"]],
    ["rx-78", ["gundam"]],
    ["kimetsu no yaiba", ["nezuko", "rengoku"]],
    ["demon slayer", ["nezuko", "rengoku"]],
    ["gsc", ["mikasa", "nezuko"]],
  ])("estricta: «%s»", async (q, claves) => {
    const r = await buscar({ q: `${MARCA} ${q}` });
    expect(r.modo).toBe("estricta");
    expect(r.total).toBe(claves.length);
    expect(idsDe(r)).toEqual(esperados(...claves));
  });

  it("parecida: «kuromy» encuentra Kuromi y lo dice", async () => {
    const r = await buscar({ q: `${MARCA} kuromy` });
    expect(r.modo).toBe("parecida");
    expect(idsDe(r)).toEqual(esperados("kuromi"));
  });

  it("parecida: «miku» trae Mikasa (falso parecido aceptado, spec §6.3)", async () => {
    const r = await buscar({ q: `${MARCA} miku` });
    expect(r.modo).toBe("parecida");
    expect(idsDe(r)).toEqual(esperados("mikasa"));
  });

  it("parcial: «peluche gengar grande» deja solo a Gengar", async () => {
    const r = await buscar({ q: `${MARCA} peluche gengar grande` });
    expect(r.modo).toBe("parcial");
    expect(idsDe(r)).toEqual(esperados("gengar"));
  });

  it("exacta: la frase contigua «peluche kuromi»", async () => {
    const r = await buscar({ q: `${MARCA} peluche kuromi`, exacto: true });
    expect(r.modo).toBe("exacta");
    expect(idsDe(r)).toEqual(esperados("kuromi"));
  });

  it("sin resultados: «sanji» da 0 y sugiere la serie Sanrio", async () => {
    const r = await buscar({ q: `${MARCA} sanji` });
    expect(r.total).toBe(0);
    expect(r.items).toEqual([]);
    expect(r.sugerencias).toContainEqual(
      expect.objectContaining({ tipo: "franquicia", slug: slugSanrio, n: 1 }),
    );
  });

  it("sugerencias de respaldo: sin entidad parecida, las categorías con más piezas", async () => {
    const r = await buscar({ q: `${MARCA} zzzzqx` });
    expect(r.total).toBe(0);
    expect(r.sugerencias.length).toBeGreaterThan(0);
    expect(r.sugerencias.length).toBeLessThanOrEqual(4);
    expect(r.sugerencias.every((s) => s.tipo === "categoria" && s.n > 0)).toBe(true);
  });

  it("aislamiento: una MARCA hermana y otra más larga quedan fuera", async () => {
    const r = await buscar({ q: `${MARCA} pokemon` });
    expect(idsDe(r)).toEqual(esperados("gengar"));
    expect(r.items.map((i) => i.id)).not.toContain(ids.hermana);
    expect(r.items.map((i) => i.id)).not.toContain(ids.larga);
  });

  it("precio_asc ordena por el precio que muestra la tarjeta (override) y deja al agotado al final", async () => {
    const r = await buscar({ q: `${MARCA} orden`, orden: "precio_asc" });
    expect(r.items.map((i) => Number(i.precio_desde))).toEqual([200, 300, 900, 100]);
    expect(r.items.map((i) => i.comprable)).toEqual([true, true, true, false]);
    expect(r.items[3].motivo_no_comprable).toBe("agotado");
  });

  it("precio_desc al revés, con el agotado también al final", async () => {
    const r = await buscar({ q: `${MARCA} orden`, orden: "precio_desc" });
    expect(r.items.map((i) => Number(i.precio_desde))).toEqual([900, 300, 200, 100]);
  });

  it("total y páginas con por_pagina 2", async () => {
    const r = await buscar({ q: `${MARCA} orden`, por_pagina: 2, pagina: 2 });
    expect(r.total).toBe(4);
    expect(r.pagina).toBe(2);
    expect(r.items).toHaveLength(2);
  });

  it("incluir_agotados=false (interruptor apagado) quita el agotado del conteo y de la lista", async () => {
    const r = await buscar({ q: `${MARCA} orden`, incluir_agotados: false });
    expect(r.total).toBe(3);
    expect(r.items.map((i) => i.id)).not.toContain(ids.oAgotada);
  });

  it("existencia: solo contado con piezas; excluye preventas (con y sin stock) y borradores", async () => {
    const r = await buscar({ q: `${MARCA} tipo`, tipo: "existencia" });
    expect(idsDe(r)).toEqual(esperados("contado"));
  });

  it("preventa: solo preventas", async () => {
    const r = await buscar({ q: `${MARCA} tipo`, tipo: "preventa" });
    expect(idsDe(r)).toEqual(esperados("pvCon", "pvSin"));
  });

  it("llegada: la preventa que llega antes va primero (orden por omisión de Preventas sin q)", async () => {
    const r = await buscar({ q: `${MARCA} llega`, tipo: "preventa", orden: "llegada" });
    expect(r.orden).toBe("llegada");
    expect(r.items.map((i) => i.id)).toEqual([ids.llPronto, ids.llTarde]);
    expect(r.items[0].llegada).toBe(enDias(40));
  });

  it("nunca devuelve borradores, ni con sesión de administradora", async () => {
    const r = await buscar({ q: `${MARCA} tipo` }, jefa.sb);
    expect(r.items.map((i) => i.id)).not.toContain(ids.borrador);
  });

  it("anticipo_desde: el monto mínimo si existe; si no, el porcentaje del precio", async () => {
    const monto = await buscar({ q: `${MARCA} anticipo monto` });
    expect(Number(monto.items[0].anticipo_desde)).toBe(120);
    const pct = await buscar({ q: `${MARCA} tipo preventa sin` });
    expect(Number(pct.items[0].anticipo_desde)).toBe(250); // 50 % de 500 (siembra)
  });

  it("anticipo_desde nunca pasa del precio: es lo que cobra crear_pedido (least)", async () => {
    const r = await buscar({ q: `${MARCA} anticipo tope` });
    expect(idsDe(r)).toEqual(esperados("tope"));
    expect(Number(r.items[0].precio_desde)).toBe(100);
    expect(Number(r.items[0].anticipo_desde)).toBe(100); // el monto mínimo capturado era 150
  });

  it("imagen e imagen2: la primera y la segunda foto (la tarjeta de la fase 4 usa la segunda)", async () => {
    const fotos = ["https://fotos.test/a.webp", "https://fotos.test/b.webp"];
    const { error } = await admin().from("productos").update({ imagenes: fotos }).eq("id", ids.kirby);
    if (error) throw new Error(`fotos: ${error.message}`);
    const dos = await buscar({ q: `${MARCA} kirby` });
    expect(dos.items[0]).toMatchObject({ imagen: fotos[0], imagen2: fotos[1] });
    const una = await buscar({ q: `${MARCA} gundam` });
    expect(una.items[0]).toMatchObject({ imagen: null, imagen2: null }); // sin fotos: ninguna
  });

  it("stock_max: «últimas piezas» solo contado con 1..N", async () => {
    const r = await buscar({ q: `${MARCA} tipo`, stock_max: 3 });
    expect(idsDe(r)).toEqual(esperados("contado"));
  });

  it("excluir_id deja fuera al producto de la ficha", async () => {
    const r = await buscar({ q: `${MARCA} orden`, excluir_id: ids.o1 });
    expect(r.items.map((i) => i.id)).not.toContain(ids.o1);
    expect(r.total).toBe(3);
  });

  it("por_pagina 1000 se acota a 48 y pagina 999 a 500", async () => {
    const r = await buscar({ q: `${MARCA} orden`, por_pagina: 1000, pagina: 999 });
    expect(r.por_pagina).toBe(48);
    expect(r.pagina).toBe(500);
    expect(r.items).toEqual([]);
    expect(r.total).toBe(4);
  });

  it("facetas disyuntivas: con una serie elegida siguen saliendo las demás", async () => {
    const r = await buscar({ q: MARCA, franquicia: slugKny, facetas: true });
    expect(idsDe(r)).toEqual(esperados("nezuko", "rengoku"));
    const series = r.facetas!.franquicias.map((f) => f.slug);
    expect(series).toContain(slugKny);
    expect(series).toContain(slugSanrio);
    expect(r.facetas!.fabricantes).toContainEqual(expect.objectContaining({ slug: slugFab, n: 1 }));
  });

  it("facetas: las categorías inactivas no salen", async () => {
    const r = await buscar({ q: MARCA, facetas: true, por_pagina: 0 });
    expect(r.items).toEqual([]);
    expect(r.facetas!.categorias.map((c) => c.slug)).not.toContain(slugOculta);
  });

  it("contexto: el slug pedido resuelto, o null si no existe", async () => {
    const r = await buscar({ franquicia: slugKny, por_pagina: 0 });
    expect(r.contexto.franquicia).toEqual({ slug: slugKny, nombre: `${MARCA} Kimetsu no Yaiba` });
    const nada = await buscar({ franquicia: `${MARCA}-no-existe` });
    expect(nada.contexto.franquicia).toBeNull();
    expect(nada.total).toBe(0);
  });

  it("destacado: solo el producto del héroe (en una transacción que se deshace)", async () => {
    const pg = new Client({ connectionString: DB_URL });
    await pg.connect();
    try {
      await pg.query("begin");
      await pg.query("update public.productos set destacado_portada = false where destacado_portada");
      await pg.query("update public.productos set destacado_portada = true where id = $1", [ids.o2]);
      await pg.query("set local role anon");
      const { rows } = await pg.query<{ r: Resultado }>(
        "select public.buscar_catalogo($1::jsonb) as r",
        [JSON.stringify({ destacado: true, por_pagina: 1 })],
      );
      expect(rows[0].r.items.map((i) => i.id)).toEqual([ids.o2]);
    } finally {
      await pg.query("rollback");
      await pg.end();
    }
  });
});
