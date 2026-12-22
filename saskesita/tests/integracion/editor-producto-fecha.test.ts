/**
 * B5 T3 · B/PV-02 en el editor (T&C 6.1): con pedidos por llegar, el editor de
 * productos no mueve la fecha estimada de llegada; eso se hace con «Cambiar
 * fecha y avisar» en Preventas, que les avisa por correo. Lo demás se sigue
 * guardando (D5), y cambiar el precio o el anticipo no toca los pedidos que ya
 * existen (inv:preventas/PV-02/5).
 *
 * Ejercita la Server Action REAL contra la Supabase local con una sesión real
 * de administradora; solo se sustituye lo que exige el runtime de Next (el
 * cliente con cookies → cliente ya autenticado, `updateTag`, `server-only`),
 * igual que `editor-producto-stock.test.ts`. Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const sesion = vi.hoisted(() => ({ cliente: null as unknown }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ updateTag: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => sesion.cliente,
}));

import { actualizarProductoAction, type ProductoInput } from "@/lib/datos/acciones-productos";
import { admin, crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, entorno } from "../helpers/entorno";
import { sql } from "../helpers/pedido-y-pago";
import { crearPreventa, fechaCentro, preventaVerificada } from "../helpers/preventas";
import { asegurarConfig, crearVariante, inventarioDe, limpiarTodo } from "../helpers/siembra";

const DB = admin();

describe.skipIf(!credencialesPresentes())("B5 T3 · el editor no mueve la fecha de una preventa con pedidos por llegar", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    // `obtenerUsuario` exige estas variables en process.env (las pruebas las
    // leen de .env.local sin exportarlas).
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

  /** Lo que el editor tenía cargado al abrirse (como lo arma la página de edición). */
  async function formularioAlAbrir(productoId: string): Promise<ProductoInput> {
    const { data: p } = await DB.from("productos")
      .select(
        "nombre, slug, precio_base, estado, es_preventa, anticipo_pct, anticipo_minimo_monto, fecha_estimada_llegada, pais_origen",
      )
      .eq("id", productoId)
      .single();
    const { data: vs } = await DB.from("variantes")
      .select("id, talla, color, sku, precio_override")
      .eq("producto_id", productoId);
    const variantes = [];
    for (const va of vs!) {
      const { stock_actual } = await inventarioDe(va.id);
      variantes.push({
        id: va.id,
        talla: va.talla,
        color: va.color,
        sku: va.sku,
        precioOverride: va.precio_override,
        stock: stock_actual,
        stockOriginal: stock_actual,
        detallesEmpaque: null,
      });
    }
    return {
      nombre: p!.nombre,
      slug: p!.slug,
      descripcion: null,
      clasificacion: { fabricanteId: null, franquiciaId: null, escala: null, alturaCm: null, material: null },
      atributos: [],
      categoriaId: null,
      precioBase: Number(p!.precio_base),
      estado: p!.estado,
      esPreventa: p!.es_preventa,
      anticipoPct: p!.anticipo_pct,
      anticipoMinimoMonto: p!.anticipo_minimo_monto === null ? null : Number(p!.anticipo_minimo_monto),
      fechaEstimadaLlegada: p!.fecha_estimada_llegada,
      paisOrigen: p!.pais_origen,
      imagenes: [],
      variantes,
    };
  }

  const leerProducto = async (id: string) =>
    (
      await DB.from("productos")
        .select("nombre, fecha_estimada_llegada, precio_base, anticipo_pct")
        .eq("id", id)
        .single()
    ).data!;

  it("con un pedido verificado, cambiar la fecha se rechaza y manda a «Cambiar fecha y avisar»; la fecha no cambia", async () => {
    const p = await preventaVerificada(jefa, [{ precio: 400, preventa: true }]);
    const producto = p.productoIds[0];
    const datos = await formularioAlAbrir(producto);
    const antes = datos.fechaEstimadaLlegada;

    const r = await actualizarProductoAction(producto, { ...datos, fechaEstimadaLlegada: fechaCentro(120) });

    expect(r.ok).toBe(false);
    expect(r.ok === false && r.error).toContain("Cambiar fecha y avisar");
    expect(r.ok === false && r.error).toContain("1 pieza(s) en preventa por llegar");
    expect((await leerProducto(producto)).fecha_estimada_llegada).toBe(antes);
  });

  it("con un pedido sin pagar (pendiente_pago) también se rechaza", async () => {
    const p = await crearPreventa([{ precio: 410, preventa: true, cantidad: 2 }]);
    const producto = p.productoIds[0];
    const datos = await formularioAlAbrir(producto);

    const r = await actualizarProductoAction(producto, { ...datos, fechaEstimadaLlegada: fechaCentro(121) });

    expect(r.ok === false && r.error).toContain("2 pieza(s) en preventa por llegar");
    expect((await leerProducto(producto)).fecha_estimada_llegada).toBe(datos.fechaEstimadaLlegada);
  });

  it("con la misma fecha guarda lo demás, aunque esa fecha ya haya pasado (D5)", async () => {
    const p = await preventaVerificada(jefa, [{ precio: 420, preventa: true }]);
    const producto = p.productoIds[0];
    // La fecha se venció con pedidos por llegar (postgres pasa el candado, como un script).
    await sql("update public.productos set fecha_estimada_llegada = $2::date where id = $1", [
      producto,
      fechaCentro(-1),
    ]);
    const datos = await formularioAlAbrir(producto);
    expect(datos.fechaEstimadaLlegada).toBe(fechaCentro(-1));

    const r = await actualizarProductoAction(producto, { ...datos, nombre: `${datos.nombre} (editado)` });

    expect(r).toEqual({ ok: true });
    const despues = await leerProducto(producto);
    expect(despues.nombre).toBe(`${datos.nombre} (editado)`);
    expect(despues.fecha_estimada_llegada).toBe(fechaCentro(-1));
  });

  // B5-bis T15 (3): el bloqueo solo perdona la fecha vencida de una preventa que ya estaba activa.
  it("de inactivo a activo con la fecha vencida y piezas por llegar: no se activa y manda a «Cambiar fecha y avisar»", async () => {
    const p = await preventaVerificada(jefa, [{ precio: 425, preventa: true }]);
    const producto = p.productoIds[0];
    await sql("update public.productos set estado = 'inactivo', fecha_estimada_llegada = $2::date where id = $1", [
      producto,
      fechaCentro(-1),
    ]);
    const datos = await formularioAlAbrir(producto);
    expect(datos.estado).toBe("inactivo");

    // Con foto y país: lo único que falta para publicarla es una fecha futura.
    const r = await actualizarProductoAction(producto, {
      ...datos,
      estado: "activo",
      imagenes: [`${entorno.url}/storage/v1/object/public/productos/prueba-t15.jpg`],
      paisOrigen: datos.paisOrigen ?? "Japón",
      fechaBloqueadaAlAbrir: true,
    });

    expect(r.ok).toBe(false);
    expect(r.ok === false && r.error).toBe(
      "Para activar esta preventa necesita una fecha estimada de llegada futura. Como tiene piezas por llegar, cámbiala primero con «Cambiar fecha y avisar» en Preventas (les avisa por correo) y después actívala.",
    );
    const { data } = await DB.from("productos").select("estado").eq("id", producto).single();
    expect(data!.estado).toBe("inactivo");
  });

  it("el editor se abrió con la fecha bloqueada y al guardar ya no hay piezas por llegar: pide recargar la página", async () => {
    const p = await preventaVerificada(jefa, [{ precio: 435, preventa: true }]);
    const producto = p.productoIds[0];
    await sql("update public.productos set fecha_estimada_llegada = $2::date where id = $1", [producto, fechaCentro(-1)]);
    const datos = await formularioAlAbrir(producto);
    // Mientras el editor estaba abierto llegó la pieza: ya no hay nada por llegar.
    expect((await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null })).error).toBeNull();

    const r = await actualizarProductoAction(producto, {
      ...datos,
      nombre: `${datos.nombre} (editado)`,
      fechaBloqueadaAlAbrir: true,
    });

    expect(r.ok === false && r.error).toBe(
      "Esta preventa ya no tiene piezas por llegar y su fecha estimada ya pasó: recarga la página para poder cambiar la fecha aquí.",
    );
    expect((await leerProducto(producto)).nombre).toBe(datos.nombre);
    // Si el editor no venía bloqueado, la fecha se cambia ahí mismo: el aviso de siempre.
    const libre = await actualizarProductoAction(producto, datos);
    expect(libre.ok === false && libre.error).toBe("Una preventa activa necesita una fecha estimada de llegada futura.");
  });

  it("sin pedidos por llegar la fecha se cambia en el editor", async () => {
    const v = await crearVariante({ precio: 430, esPreventa: true });
    const datos = await formularioAlAbrir(v.productoId);

    const r = await actualizarProductoAction(v.productoId, { ...datos, fechaEstimadaLlegada: fechaCentro(122) });

    expect(r).toEqual({ ok: true });
    expect((await leerProducto(v.productoId)).fecha_estimada_llegada).toBe(fechaCentro(122));
  });

  it("PV-02/5: cambiar el precio y el anticipo no toca los montos de los pedidos ya hechos", async () => {
    const p = await preventaVerificada(jefa, [{ precio: 500, preventa: true, anticipoPct: 30 }]);
    const producto = p.productoIds[0];
    const montos = async () =>
      sql<{ precio: string; anticipo: string; saldo: string }>(
        `select precio_unitario::text as precio, anticipo_monto::text as anticipo, saldo_monto::text as saldo
           from public.pedido_items where pedido_id = $1 order by id`,
        [p.id],
      );
    const antes = await montos();
    const datos = await formularioAlAbrir(producto);

    const r = await actualizarProductoAction(producto, { ...datos, precioBase: 650, anticipoPct: 50 });

    expect(r).toEqual({ ok: true });
    const ficha = await leerProducto(producto);
    expect(Number(ficha.precio_base)).toBe(650);
    expect(ficha.anticipo_pct).toBe(50);
    expect(await montos()).toEqual(antes);
  });
});
