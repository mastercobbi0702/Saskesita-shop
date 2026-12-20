/**
 * B7 T5 (inv: Panel 6) · Editor de productos: quitar una variante que ya vendió la DESACTIVA
 * (C-011) y no borra su bitácora ni la liga de sus pedidos; una sin historial se borra.
 *
 * Y lo que encontró la E2E (admin-variantes.dinero.spec.ts): el editor volvía a cargar la variante
 * retirada como si estuviera a la venta. La dueña la quitaba, guardaba y al abrir otra vez ahí
 * estaba, sin nada que dijera que ya no se vende. Ahora el editor solo carga las variantes
 * activas y guardar no toca las retiradas.
 *
 * Ejercita la página de edición (`obtenerProductoParaEditar`) y la Server Action REAL contra la
 * Supabase local con una sesión real de administradora; solo se sustituye lo que exige el runtime
 * de Next. Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const sesion = vi.hoisted(() => ({ cliente: null as unknown }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ updateTag: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => sesion.cliente,
}));

import { actualizarProductoAction, type ProductoInput } from "@/lib/datos/acciones-productos";
import { obtenerProductoParaEditar } from "@/lib/datos/productos-admin";
import { admin, crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, entorno } from "../helpers/entorno";
import { aprobarPorRpc } from "../helpers/panel-cobro";
import { pedir, sql } from "../helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const DB = admin();

describe.skipIf(!HAY_DB)("Editor de productos: quitar variantes con y sin historial (B7 T5)", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", entorno.url);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", entorno.anonKey);
    await asegurarConfig();
    jefa = await crearAdmin();
    sesion.cliente = jefa.sb;
  }, 120_000);

  afterAll(async () => {
    vi.unstubAllEnvs();
    await limpiarTodo();
  }, 120_000);

  /** Un producto con tres colores (Rosa, Azul, Verde), 5 piezas de cada uno. */
  async function tresVariantes() {
    const rosa = await crearVariante({ precio: 300, stock: 5 });
    const { data: slug } = await DB.from("productos").select("slug").eq("id", rosa.productoId).single();
    const otras: Record<string, string> = {};
    for (const color of ["Azul", "Verde"]) {
      const { data, error } = await DB.from("variantes")
        .insert({ producto_id: rosa.productoId, talla: "U", color, sku: `${slug!.slug}-${color.toLowerCase()}`, activo: true })
        .select("id")
        .single();
      expect(error, error?.message).toBeNull();
      await DB.from("inventario").insert({ variante_id: data!.id, stock_actual: 5, stock_reservado: 0 });
      otras[color] = data!.id;
    }
    return {
      productoId: rosa.productoId,
      rosa: rosa.varianteId,
      azul: otras.Azul,
      verde: otras.Verde,
      skuAzul: `${slug!.slug}-azul`,
    };
  }

  /** Lo que el editor manda al guardar, armado con lo que cargó la página de edición. */
  async function alAbrir(productoId: string) {
    const p = await obtenerProductoParaEditar(productoId);
    expect(p).not.toBeNull();
    const datos: ProductoInput = {
      nombre: p!.nombre,
      slug: p!.slug,
      descripcion: p!.descripcion,
      clasificacion: p!.clasificacion,
      atributos: p!.atributos,
      categoriaId: p!.categoriaId,
      precioBase: Number(p!.precioBase),
      estado: p!.estado,
      esPreventa: p!.esPreventa,
      anticipoPct: p!.anticipoPct,
      anticipoMinimoMonto: p!.anticipoMinimoMonto,
      fechaEstimadaLlegada: p!.fechaEstimadaLlegada,
      paisOrigen: p!.paisOrigen,
      imagenes: p!.imagenes,
      variantes: p!.variantes.map((v) => ({
        id: v.id,
        talla: v.talla,
        color: v.color,
        sku: v.sku,
        precioOverride: v.precioOverride,
        stock: v.stock,
        stockOriginal: v.stock,
        detallesEmpaque: v.detallesEmpaque,
      })),
    };
    return datos;
  }

  const historial = async (varianteId: string) => ({
    movimientos: Number(
      (await sql<{ n: string }>("select count(*) as n from public.movimientos_inventario where variante_id = $1", [varianteId]))[0].n,
    ),
    renglones: Number(
      (await sql<{ n: string }>("select count(*) as n from public.pedido_items where variante_id = $1", [varianteId]))[0].n,
    ),
  });

  it("la que ya vendió se desactiva con su bitácora; la sin historial se borra; la retirada no vuelve al editor", async () => {
    const v = await tresVariantes();
    // La azul vendió una pieza: pedido aprobado por la dueña.
    const pedido = await pedir([{ variante_id: v.azul, cantidad: 1 }]);
    await aprobarPorRpc(jefa, pedido);
    const antes = await historial(v.azul);
    expect(antes.movimientos).toBeGreaterThan(0);
    expect(antes.renglones).toBe(1);

    const abierto = await alAbrir(v.productoId);
    expect(abierto.variantes.map((x) => x.color)).toEqual(["Rosa", "Azul", "Verde"]);

    // La dueña quita la azul (vendió) y la verde (nunca vendió) y guarda.
    const r = await actualizarProductoAction(v.productoId, {
      ...abierto,
      variantes: abierto.variantes.filter((x) => x.color === "Rosa"),
    });
    expect(r).toEqual({ ok: true });

    const filas = await sql<{ id: string; activo: boolean }>(
      "select id, activo from public.variantes where producto_id = $1 order by creado_en",
      [v.productoId],
    );
    expect(filas).toEqual([
      { id: v.rosa, activo: true },
      { id: v.azul, activo: false },
    ]);
    expect(await historial(v.azul)).toEqual(antes);

    // Al volver a abrir el editor, la retirada ya no aparece como si se vendiera.
    const otraVez = await alAbrir(v.productoId);
    expect(otraVez.variantes.map((x) => x.id)).toEqual([v.rosa]);

    // Y guardar lo que se ve no la toca: sigue retirada, con su bitácora.
    expect(await actualizarProductoAction(v.productoId, { ...otraVez, nombre: `${otraVez.nombre} (2)` })).toEqual({
      ok: true,
    });
    expect(
      await sql("select activo from public.variantes where id = $1", [v.azul]),
    ).toEqual([{ activo: false }]);
    expect(await historial(v.azul)).toEqual(antes);

    // Revisión de T5: si la dueña da de alta otra vez una variante con el SKU de la retirada, el
    // aviso le dice por qué no la ve en el editor (antes: «ya está en uso por otra variante», y en
    // el editor no había ninguna con ese SKU). Igual si se lo pone a una que ya está.
    const retirada = `El SKU "${v.skuAzul}" es de una variante que se quitó después de tener ventas: se guarda para el historial de sus pedidos y no sale en el editor. Usa otro SKU.`;
    const nueva = { talla: "U", color: "Azul", sku: v.skuAzul, precioOverride: null, stock: 3, detallesEmpaque: null };
    expect(
      await actualizarProductoAction(v.productoId, { ...otraVez, variantes: [...otraVez.variantes, nueva] }),
    ).toEqual({ ok: false, error: retirada });
    expect(
      await actualizarProductoAction(v.productoId, {
        ...otraVez,
        variantes: otraVez.variantes.map((x) => ({ ...x, sku: v.skuAzul })),
      }),
    ).toEqual({ ok: false, error: retirada });
    // Con el SKU de una variante a la venta (de otro producto), el aviso de siempre.
    const otro = await crearVariante({ precio: 100, stock: 1 });
    const [{ sku: skuOtro }] = await sql<{ sku: string }>("select sku from public.variantes where id = $1", [
      otro.varianteId,
    ]);
    expect(
      await actualizarProductoAction(v.productoId, { ...otraVez, variantes: [...otraVez.variantes, { ...nueva, sku: skuOtro }] }),
    ).toEqual({ ok: false, error: `El SKU "${skuOtro}" ya está en uso por otra variante.` });
    expect(await sql("select activo from public.variantes where id = $1", [v.azul])).toEqual([{ activo: false }]);
  }, 120_000);
});
