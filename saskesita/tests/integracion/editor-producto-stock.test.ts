/**
 * Editor de productos del panel: guardar NO debe pisar las ventas ocurridas
 * mientras el formulario estaba abierto.
 *
 * El editor enviaba el stock ABSOLUTO que leyó al abrirse y el servidor lo
 * escribía tal cual. Si entre abrir y guardar se aprobaba una venta (stock
 * 10 → 9), al guardar —aunque solo se cambiara el nombre— el stock volvía a 10:
 * una pieza fantasma que otra clienta podía comprar (sobreventa).
 *
 * Ejercita la Server Action REAL contra la Supabase local con una sesión real
 * de administradora; solo se sustituye lo que exige el runtime de Next (el
 * cliente con cookies → cliente ya autenticado, `updateTag`, `server-only`).
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const sesion = vi.hoisted(() => ({ cliente: null as unknown }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ updateTag: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => sesion.cliente,
}));

import {
  actualizarProductoAction,
  type ProductoInput,
} from "@/lib/datos/acciones-productos";
import { mensajeDeError } from "@/lib/errores/codigos";
import { admin, anonimo, crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, entorno, MARCA } from "../helpers/entorno";
import { pedir, sql } from "../helpers/pedido-y-pago";
import {
  asegurarConfig,
  crearVariante,
  inventarioDe,
  limpiarTodo,
  pagoDePedido,
  payloadPedido,
  type Variante,
} from "../helpers/siembra";
import { conComprobante, rpcComoPersonal } from "../helpers/pedido-confiable";

const HAY_DB = credencialesPresentes();
const DB = admin();

describe.skipIf(!HAY_DB)("Editor de productos: el stock no pisa ventas intermedias", () => {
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
  async function formularioAlAbrir(v: Variante): Promise<{
    datos: ProductoInput;
    stockAlAbrir: number;
  }> {
    const { data: p } = await DB.from("productos")
      .select("nombre, slug, precio_base, estado, es_preventa, anticipo_pct, pais_origen")
      .eq("id", v.productoId)
      .single();
    const { data: va } = await DB.from("variantes")
      .select("talla, color, sku, precio_override")
      .eq("id", v.varianteId)
      .single();
    const { stock_actual } = await inventarioDe(v.varianteId);
    return {
      stockAlAbrir: stock_actual,
      datos: {
        nombre: p!.nombre,
        slug: p!.slug,
        descripcion: null,
        clasificacion: {
          fabricanteId: null,
          franquiciaId: null,
          escala: null,
          alturaCm: null,
          material: null,
        },
        atributos: [],
        categoriaId: null,
        precioBase: Number(p!.precio_base),
        estado: p!.estado,
        esPreventa: p!.es_preventa,
        anticipoPct: p!.anticipo_pct,
        anticipoMinimoMonto: null,
        fechaEstimadaLlegada: null,
        // Como la página de edición: el país que ya tiene (uno activo no se guarda sin país, A/H13).
        paisOrigen: p!.pais_origen,
        imagenes: [],
        variantes: [
          {
            id: v.varianteId,
            talla: va!.talla,
            color: va!.color,
            sku: va!.sku,
            precioOverride: va!.precio_override,
            stock: stock_actual,
            stockOriginal: stock_actual,
            detallesEmpaque: null,
          },
        ],
      },
    };
  }

  /** Una venta REAL: la clienta pide 1 pieza y la dueña aprueba su transferencia. */
  async function venderUna(v: Variante): Promise<void> {
    const r = await anonimo().rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }]),
    });
    expect(r.error, r.error?.message).toBeNull();
    const pago = await pagoDePedido((r.data as { numero: string }).numero);
    await conComprobante(pago!.id);
    const ok = await rpcComoPersonal(jefa, "validar_pago", { p_pago_id: pago!.id, aprobar: true });
    expect(ok.error, ok.error?.message).toBeNull();
  }

  it("guardar sin tocar el stock no revive una venta hecha con el editor abierto", async () => {
    const v = await crearVariante({ precio: 300, stock: 10 });
    const { datos } = await formularioAlAbrir(v); // la dueña abre el editor: 10 piezas
    await venderUna(v); // mientras tanto se vende una: quedan 9

    const r = await actualizarProductoAction(v.productoId, {
      ...datos,
      nombre: `${datos.nombre} (editado)`, // solo cambia el nombre
    });

    expect(r).toEqual({ ok: true });
    expect((await inventarioDe(v.varianteId)).stock_actual).toBe(9);
  });

  it("subir el stock en el editor suma sobre lo vendido y queda en la bitácora a su nombre", async () => {
    const v = await crearVariante({ precio: 300, stock: 10 });
    const { datos } = await formularioAlAbrir(v); // abre con 10
    await venderUna(v); // se vende una: quedan 9

    // Llegaron 5 piezas: la dueña escribe 15 sobre el 10 que veía.
    const r = await actualizarProductoAction(v.productoId, {
      ...datos,
      variantes: [{ ...datos.variantes[0], stock: 15 }],
    });

    expect(r).toEqual({ ok: true });
    expect((await inventarioDe(v.varianteId)).stock_actual).toBe(14);

    const { data: ajustes } = await DB.from("movimientos_inventario")
      .select("delta, motivo, usuario_admin_id")
      .eq("variante_id", v.varianteId)
      .eq("motivo", "ajuste");
    const { data: adminRow } = await DB.from("usuarios_admin")
      .select("id")
      .eq("auth_user_id", jefa.userId)
      .single();
    expect(ajustes).toEqual([
      { delta: 5, motivo: "ajuste", usuario_admin_id: adminRow!.id },
    ]);
  });

  it("un editor abierto antes del despliegue (sin stock original) no escribe nada a medias", async () => {
    const v = await crearVariante({ precio: 300, stock: 10 });
    const { datos } = await formularioAlAbrir(v);
    const { stockOriginal: _omitido, ...varianteVieja } = datos.variantes[0];

    const r = await actualizarProductoAction(v.productoId, {
      ...datos,
      nombre: `${datos.nombre} (editado)`,
      variantes: [{ ...varianteVieja, stock: 12 }],
    });

    expect(r.ok).toBe(false);
    const { data: p } = await DB.from("productos")
      .select("nombre")
      .eq("id", v.productoId)
      .single();
    expect(p!.nombre).toBe(datos.nombre); // ni el nombre se guardó
    expect((await inventarioDe(v.varianteId)).stock_actual).toBe(10);
  });

  it("bajar el stock por debajo de lo apartado se rechaza sin tocar el inventario", async () => {
    const v = await crearVariante({ precio: 300, stock: 3 });
    // Una clienta aparta 2 (pedido por transferencia aún sin aprobar).
    const r0 = await anonimo().rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 2 }]),
    });
    expect(r0.error, r0.error?.message).toBeNull();
    const { datos } = await formularioAlAbrir(v); // abre con 3 (2 apartadas)

    const r = await actualizarProductoAction(v.productoId, {
      ...datos,
      variantes: [{ ...datos.variantes[0], stock: 1 }],
    });

    expect(r.ok).toBe(false);
    // B4 T1: el error es el de lo apartado (0048 lanza STOCK_APARTADO, ya no un CHECK).
    expect(r.ok === false && r.error).toBe(mensajeDeError("STOCK_APARTADO"));
    expect(await inventarioDe(v.varianteId)).toEqual({
      stock_actual: 3,
      stock_reservado: 2,
    });
  });

  it("si se vendió con el editor abierto y la resta ya no cabe, avisa en vez de recortar a 0 (B4 T1)", async () => {
    const v = await crearVariante({ precio: 300, stock: 3 });
    const { datos } = await formularioAlAbrir(v); // abre con 3
    // Mientras tanto salen 2 piezas (venta en bazar registrada desde otra pantalla).
    const venta = await jefa.sb.rpc("ajustar_inventario", {
      p_variante_id: v.varianteId,
      p_delta: -2,
      p_motivo: "venta_bazar",
    });
    expect(venta.error, venta.error?.message).toBeNull();

    // La dueña escribe 0: para el editor son −3, pero ya solo queda 1.
    const r = await actualizarProductoAction(v.productoId, {
      ...datos,
      variantes: [{ ...datos.variantes[0], stock: 0 }],
    });

    expect(r.ok === false && r.error).toBe(mensajeDeError("STOCK_INSUFICIENTE"));
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 1, stock_reservado: 0 });
  });
  /** Preventa con fecha futura (la RL-14 exige una en las activas). */
  const FECHA = new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10);

  it("guarda el anticipo por monto, el país de origen y los detalles del empaque (3j)", async () => {
    const v = await crearVariante({ precio: 800, stock: 5, esPreventa: true, fechaEstimada: FECHA, paisOrigen: null });
    const { datos } = await formularioAlAbrir(v);

    const r = await actualizarProductoAction(v.productoId, {
      ...datos,
      anticipoPct: null,
      anticipoMinimoMonto: 250,
      fechaEstimadaLlegada: FECHA,
      paisOrigen: "Japón",
      variantes: [{ ...datos.variantes[0], detallesEmpaque: "Caja con esquina golpeada" }],
    });

    expect(r).toEqual({ ok: true });
    const { data: p } = await DB.from("productos")
      .select("anticipo_pct, anticipo_minimo_monto, pais_origen")
      .eq("id", v.productoId)
      .single();
    expect(p).toEqual({ anticipo_pct: null, anticipo_minimo_monto: 250, pais_origen: "Japón" });
    const { data: va } = await DB.from("variantes").select("detalles_empaque").eq("id", v.varianteId).single();
    expect(va!.detalles_empaque).toBe("Caja con esquina golpeada");
  });

  it("una preventa con un pedido abierto no pasa a contado; al cancelar el pedido sí (3j, §8.6)", async () => {
    const v = await crearVariante({ precio: 800, stock: 5, esPreventa: true, anticipoPct: 30, fechaEstimada: FECHA });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], {
      email: `${MARCA}-contado3j@saskesita.test`,
      cp: "39300",
    });
    const { datos } = await formularioAlAbrir(v);
    const acontado = { ...datos, esPreventa: false, anticipoPct: null };

    const r = await actualizarProductoAction(v.productoId, acontado);
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.error).toMatch(/no puede pasar a contado/);
    const { data: antes } = await DB.from("productos").select("es_preventa").eq("id", v.productoId).single();
    expect(antes!.es_preventa).toBe(true);

    await sql(
      `update public.pedidos set estado = 'cancelado', cancelado_origen = 'panel', cancelado_en = now()
        where id = $1`,
      [p.id],
    );
    expect(await actualizarProductoAction(v.productoId, acontado)).toEqual({ ok: true });
    const { data: despues } = await DB.from("productos")
      .select("es_preventa, anticipo_pct, anticipo_minimo_monto")
      .eq("id", v.productoId)
      .single();
    expect(despues).toEqual({ es_preventa: false, anticipo_pct: null, anticipo_minimo_monto: null });
  });

  it("una preventa activa sin fecha futura se rechaza en el servidor (3j, RL-14)", async () => {
    const v = await crearVariante({ precio: 800, stock: 5, esPreventa: true, fechaEstimada: FECHA });
    const { datos } = await formularioAlAbrir(v);

    const r = await actualizarProductoAction(v.productoId, { ...datos, fechaEstimadaLlegada: null });
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.error).toMatch(/fecha estimada de llegada futura/);
  });
});
