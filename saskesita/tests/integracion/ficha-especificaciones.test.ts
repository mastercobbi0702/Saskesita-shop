/**
 * P8 · la ficha lee el modelo de M1 de verdad (Supabase LOCAL, cliente anon):
 * fabricante y serie embebidos, escala, altura, material y país de origen. Una
 * serie inactiva no se ve como anon (RLS de franquicias), así que el embed
 * llega en null. Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));

import { obtenerProductoPorSlug } from "@/lib/datos/catalogo";
import { admin } from "../helpers/clientes";
import { credencialesPresentes, entorno, MARCA } from "../helpers/entorno";
import { crearVariante, limpiarTodo } from "../helpers/siembra";

process.env.NEXT_PUBLIC_SUPABASE_URL = entorno.url;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = entorno.anonKey;

const HAY_DB = credencialesPresentes();

describe.skipIf(!HAY_DB)("Integración · ficha con especificaciones (M1)", () => {
  let slugCompleto = "";
  let slugSerieOculta = "";

  async function insertar(tabla: "fabricantes" | "franquicias", fila: object) {
    const { data, error } = await admin()
      .from(tabla)
      .insert(fila)
      .select("id")
      .single();
    if (error || !data) throw new Error(`siembra ${tabla}: ${error?.message}`);
    return (data as { id: string }).id;
  }

  async function slugDe(productoId: string, cambios: object): Promise<string> {
    const { data, error } = await admin()
      .from("productos")
      .update(cambios)
      .eq("id", productoId)
      .select("slug")
      .single();
    if (error || !data) throw new Error(`siembra producto: ${error?.message}`);
    return (data as { slug: string }).slug;
  }

  beforeAll(async () => {
    const fabricanteId = await insertar("fabricantes", {
      nombre: `${MARCA} Good Smile Company`,
      slug: `${MARCA}-good-smile-company`,
      alias: ["GSC"],
    });
    const serieId = await insertar("franquicias", {
      nombre: `${MARCA} Kimetsu no Yaiba`,
      slug: `${MARCA}-kimetsu-no-yaiba`,
      alias: ["Demon Slayer"],
    });
    const ocultaId = await insertar("franquicias", {
      nombre: `${MARCA} Serie oculta`,
      slug: `${MARCA}-serie-oculta-ficha`,
      activo: false,
    });
    const v1 = await crearVariante({ precio: 900 });
    const v2 = await crearVariante({ precio: 900, paisOrigen: null });
    slugCompleto = await slugDe(v1.productoId, {
      fabricante_id: fabricanteId,
      franquicia_id: serieId,
      marca: `${MARCA} Good Smile Company`,
      escala: "1/7",
      altura_cm: 25.5,
      material: "PVC",
      pais_origen: "Japón",
    });
    slugSerieOculta = await slugDe(v2.productoId, { franquicia_id: ocultaId });
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("trae fabricante, serie y especificaciones", async () => {
    const p = await obtenerProductoPorSlug(slugCompleto);
    expect(p).toMatchObject({
      fabricante: {
        nombre: `${MARCA} Good Smile Company`,
        slug: `${MARCA}-good-smile-company`,
      },
      franquicia: {
        nombre: `${MARCA} Kimetsu no Yaiba`,
        slug: `${MARCA}-kimetsu-no-yaiba`,
      },
      escala: "1/7",
      alturaCm: 25.5,
      material: "PVC",
      paisOrigen: "Japón",
    });
  });

  it("una serie inactiva no se ve como anon y lo que falta llega en null", async () => {
    const p = await obtenerProductoPorSlug(slugSerieOculta);
    expect(p).toMatchObject({
      fabricante: null,
      franquicia: null,
      escala: null,
      alturaCm: null,
      material: null,
      paisOrigen: null,
    });
  });

  it("un slug que no existe devuelve null", async () => {
    expect(await obtenerProductoPorSlug(`${MARCA}-no-existe`)).toBeNull();
  });
});
