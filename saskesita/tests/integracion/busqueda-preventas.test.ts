/**
 * M3 · buscar_catalogo con preventas (Sección 6 §1.5 y Anexo A.4) contra la
 * Supabase LOCAL:
 * - una preventa cerrada o con el cupo lleno se lista marcada y al final;
 * - el orden «cierre» y la ventana cierre_dias (solo abiertas).
 * Llama como ANÓNIMO. Necesita la fase 5 y M3. Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anonimo } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { apartar } from "../helpers/fila";
import { consultaPg } from "../helpers/pedido-confiable";
import { crearVariante, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

interface Item {
  id: string;
  comprable: boolean;
  motivo_no_comprable: string | null;
  cierre_en: string | null;
  lugares_restantes: number | null;
}
interface Resultado {
  total: number;
  orden: string;
  items: Item[];
}

async function buscar(filtros: Record<string, unknown>): Promise<Resultado> {
  const { data, error } = await anonimo().rpc("buscar_catalogo", { p_filtros: filtros });
  if (error) throw new Error(`buscar_catalogo: ${error.code} ${error.message}`);
  return data as unknown as Resultado;
}

const HORA = 3_600_000;
const enHoras = (n: number) => new Date(Date.now() + n * HORA).toISOString();

describe.skipIf(!HAY_DB)("M3 · buscar_catalogo con preventas", () => {
  const ids: Record<string, string> = {};
  const cierres: Record<string, string> = {};
  const Q = `${MARCA} cierre`;

  async function preventa(clave: string, nombre: string, o: { cupo?: number; cierreEn?: string } = {}) {
    const v = await crearVariante({ precio: 1000, stock: 0, esPreventa: true, nombre: `${MARCA} ${nombre}` });
    await consultaPg(
      "update public.productos set preventa_cupo = $2, preventa_cierre_en = $3 where id = $1",
      [v.productoId, o.cupo ?? null, o.cierreEn ?? null],
    );
    ids[clave] = v.productoId;
    if (o.cierreEn) cierres[clave] = o.cierreEn;
    return v;
  }

  beforeAll(async () => {
    await preventa("cerrada", "Cierre Cerrada", { cierreEn: enHoras(-24) });
    const llena = await preventa("llena", "Cierre Llena", { cupo: 1, cierreEn: enHoras(72) });
    await apartar(llena.varianteId, 1); // ocupa el único lugar
    await preventa("pronto", "Cierre Pronto", { cupo: 3, cierreEn: enHoras(48) });
    await preventa("medio", "Cierre Medio", { cierreEn: enHoras(120) });
    await preventa("lejos", "Cierre Lejos", { cierreEn: enHoras(480) });
    await preventa("sin", "Cierre Sin");
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  const idsDe = (r: Resultado) => r.items.map((i) => i.id);
  const de = (r: Resultado, clave: string) => r.items.find((i) => i.id === ids[clave])!;

  it("cerrada y con cupo lleno se listan al final, marcadas (Anexo A.4)", async () => {
    const r = await buscar({ q: Q });
    expect(r.total).toBe(6);
    expect(de(r, "cerrada")).toMatchObject({ comprable: false, motivo_no_comprable: "preventa_cerrada" });
    expect(de(r, "llena")).toMatchObject({
      comprable: false,
      motivo_no_comprable: "cupo_lleno",
      lugares_restantes: 0,
    });
    expect(r.items.slice(0, 4).every((i) => i.comprable)).toBe(true);
    expect(idsDe(r).slice(4).sort()).toEqual([ids.cerrada, ids.llena].sort());
  });

  it("una preventa abierta trae sus lugares y su cierre; sin cupo ni cierre, null", async () => {
    const r = await buscar({ q: Q });
    expect(de(r, "pronto")).toMatchObject({ comprable: true, motivo_no_comprable: null, lugares_restantes: 3 });
    expect(Date.parse(de(r, "pronto").cierre_en!)).toBe(Date.parse(cierres.pronto));
    expect(de(r, "sin")).toMatchObject({ comprable: true, cierre_en: null, lugares_restantes: null });
  });

  it("orden «cierre» en Preventas: el más cercano primero y sin cierre al final", async () => {
    const r = await buscar({ q: Q, tipo: "preventa", orden: "cierre" });
    expect(r.orden).toBe("cierre");
    expect(idsDe(r)).toEqual([ids.pronto, ids.medio, ids.lejos, ids.sin, ids.cerrada, ids.llena]);
  });

  it("cierre_dias 7: solo las abiertas que cierran en esa ventana", async () => {
    const r = await buscar({ q: Q, tipo: "preventa", orden: "cierre", cierre_dias: 7 });
    expect(idsDe(r)).toEqual([ids.pronto, ids.medio]);
  });

  it("con el interruptor apagado no se listan las cerradas ni las llenas (Supuesto 3)", async () => {
    const r = await buscar({ q: Q, incluir_agotados: false });
    expect(idsDe(r).sort()).toEqual([ids.pronto, ids.medio, ids.lejos, ids.sin].sort());
  });

  it("«cierre» fuera de Preventas cae al orden por omisión y un cierre_dias basura se ignora", async () => {
    expect((await buscar({ q: Q, orden: "cierre" })).orden).toBe("relevancia");
    expect((await buscar({ q: Q, cierre_dias: "x" })).total).toBe(6);
  });
});
