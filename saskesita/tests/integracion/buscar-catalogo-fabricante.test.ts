/**
 * B7 T7 (inv: Catálogo 9) · El filtro por Fabricante de `buscar_catalogo` (M2/M3, 0044) contra
 * la Supabase LOCAL. Es el destino del enlace «Fabricante» de las Especificaciones de la ficha
 * (`/catalogo?fabricante=<slug>`): si se rompe, ese enlace lleva a un catálogo vacío o
 * equivocado. Se llama como ANÓNIMO, igual que la tienda web.
 *
 * Los fabricantes llevan la MARCA en el slug: solo los productos de esta corrida los tienen, así
 * que el filtro sin `q` ya está aislado de otras corridas. Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, anonimo } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { crearVariante, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

interface Item {
  id: string;
  comprable: boolean;
  motivo_no_comprable: string | null;
  fabricante: { slug: string | null; nombre: string } | null;
}
interface Resultado {
  total: number;
  contexto: { fabricante: { slug: string; nombre: string } | null };
  items: Item[];
  facetas: { fabricantes: { slug: string; n: number }[] } | null;
}

async function buscar(filtros: Record<string, unknown>): Promise<Resultado> {
  const { data, error } = await anonimo().rpc("buscar_catalogo", { p_filtros: { por_pagina: 48, ...filtros } });
  if (error) throw new Error(`buscar_catalogo: ${error.code} ${error.message}`);
  return data as unknown as Resultado;
}

describe.skipIf(!HAY_DB)("B7 T7 · buscar_catalogo filtra por fabricante", () => {
  const slugUno = `${MARCA}-fab-uno`;
  const slugDos = `${MARCA}-fab-dos`;
  const nombreUno = `${MARCA} Fabricante Uno`;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    const a = admin();
    const uno = await a.from("fabricantes").insert({ nombre: nombreUno, slug: slugUno }).select("id").single();
    const dos = await a
      .from("fabricantes")
      .insert({ nombre: `${MARCA} Fabricante Dos`, slug: slugDos })
      .select("id")
      .single();
    const figuras = await a.from("categorias").select("id").eq("slug", "figuras").single();
    for (const r of [uno, dos, figuras]) {
      if (r.error || !r.data) throw new Error(`siembra: ${r.error?.message}`);
    }
    const fabUno = uno.data!.id;
    const sembrar = async (clave: string, extra: Partial<Parameters<typeof crearVariante>[0]>) => {
      const v = await crearVariante({ precio: 500, nombre: `${MARCA} Fab ${clave}`, ...extra });
      ids[clave] = v.productoId;
    };
    // Del fabricante Uno: dos de contado (una agotada), una preventa, una en borrador.
    await sembrar("figura", { fabricanteId: fabUno, categoriaId: figuras.data!.id, stock: 4 });
    await sembrar("peluche", { fabricanteId: fabUno, stock: 2 });
    await sembrar("agotada", { fabricanteId: fabUno, stock: 0 });
    await sembrar("preventa", { fabricanteId: fabUno, stock: 0, esPreventa: true });
    await sembrar("borrador", { fabricanteId: fabUno, estado: "borrador" });
    // Del fabricante Dos y sin fabricante: el filtro no los trae.
    await sembrar("otro", { fabricanteId: dos.data!.id, stock: 3 });
    await sembrar("sin", { stock: 3 });
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  const idsDe = (r: Resultado) => r.items.map((i) => i.id).sort();
  const esperados = (...claves: string[]) => claves.map((k) => ids[k]).sort();

  it("trae solo los productos activos del fabricante, con su total y su nombre en el contexto", async () => {
    const r = await buscar({ fabricante: slugUno });
    expect(r.total).toBe(4);
    expect(idsDe(r)).toEqual(esperados("figura", "peluche", "agotada", "preventa"));
    expect(r.contexto.fabricante).toEqual({ slug: slugUno, nombre: nombreUno });
    for (const item of r.items) expect(item.fabricante).toEqual({ slug: slugUno, nombre: nombreUno });
  });

  it("lo agotado del fabricante se lista al final, marcado (Anexo A.4)", async () => {
    const r = await buscar({ fabricante: slugUno });
    expect(r.items.at(-1)).toEqual(
      expect.objectContaining({ id: ids.agotada, comprable: false, motivo_no_comprable: "agotado" }),
    );
    expect(r.items.slice(0, -1).every((i) => i.comprable)).toBe(true);
  });

  it("con «Mostrar agotados» apagado (incluir_agotados = false) el agotado ya no sale", async () => {
    const r = await buscar({ fabricante: slugUno, incluir_agotados: false });
    expect(idsDe(r)).toEqual(esperados("figura", "peluche", "preventa"));
  });

  it("se combina con la pestaña, la categoría y la búsqueda", async () => {
    expect(idsDe(await buscar({ fabricante: slugUno, tipo: "existencia" }))).toEqual(esperados("figura", "peluche"));
    expect(idsDe(await buscar({ fabricante: slugUno, tipo: "preventa" }))).toEqual(esperados("preventa"));
    expect(idsDe(await buscar({ fabricante: slugUno, categoria: "figuras" }))).toEqual(esperados("figura"));
    expect(idsDe(await buscar({ fabricante: slugUno, q: `${MARCA} peluche` }))).toEqual(esperados("peluche"));
  });

  it("un fabricante que no existe no trae nada: el filtro nunca se ignora", async () => {
    const r = await buscar({ fabricante: `${MARCA}-fab-no-existe` });
    expect(r.total).toBe(0);
    expect(r.items).toEqual([]);
    expect(r.contexto.fabricante).toBeNull();
  });

  it("la faceta de fabricantes cuenta lo de la búsqueda sin su propio filtro", async () => {
    const r = await buscar({ q: MARCA, fabricante: slugUno, facetas: true });
    expect(r.facetas!.fabricantes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ slug: slugUno, n: 4 }),
        expect.objectContaining({ slug: slugDos, n: 1 }),
      ]),
    );
  });
});
