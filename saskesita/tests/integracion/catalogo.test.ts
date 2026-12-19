/**
 * Pruebas de INTEGRACIÓN de la capa de datos del catálogo
 * (`src/lib/datos/catalogo.ts`) contra la Supabase LOCAL.
 *
 * Regla de negocio bajo prueba (Anexo A.4 de la Sección 6): `listarProductos`
 * LISTA al final, marcados como no comprables, los productos de CONTADO sin
 * stock disponible, salvo con el interruptor apagado (`incluirAgotados:
 * false`); las PREVENTAS se listan aunque no tengan stock físico. El stock disponible
 * descuenta la reserva (stock_actual − stock_reservado) y alimenta el badge
 * "¡Últimas piezas!" de la tarjeta vía `stockTotal`.
 *
 * `unstable_cache` de Next se mockea como identidad: fuera del servidor de
 * Next no hay incremental cache y además así cada llamada lee la BD real (sin
 * memoización entre casos). El cliente público lee las credenciales de
 * `process.env`, que fijamos desde el helper de entorno.
 *
 * Se SALTAN si no hay credenciales (CI sin Docker).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Identidad en lugar de caché: el callback corre en cada llamada.
vi.mock("next/cache", () => ({
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));
// La acción de refresco importa módulos `server-only`.
vi.mock("server-only", () => ({}));

import { listarProductos, tarjetasPorIds } from "@/lib/datos/catalogo";
import { refrescarFavoritosAction } from "@/lib/datos/acciones-refresco";
import { admin } from "../helpers/clientes";
import { credencialesPresentes, entorno, MARCA } from "../helpers/entorno";
import { apartar, crearPreventaProducto } from "../helpers/fila";
import { crearVariante, limpiarTodo, type Variante } from "../helpers/siembra";

const enHoras = (n: number) => new Date(Date.now() + n * 3_600_000).toISOString();

// `crearClientePublico` (usado por el catálogo) lee estas variables de entorno.
process.env.NEXT_PUBLIC_SUPABASE_URL = entorno.url;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = entorno.anonKey;

const HAY_DB = credencialesPresentes();

describe.skipIf(!HAY_DB)("Integración · listarProductos (catálogo)", () => {
  let contadoConStock: Variante;
  let contadoAgotado: Variante;
  let preventaSinStock: Variante;
  let contadoPocoStock: Variante; // 3 físicas, 1 reservada → 2 disponibles
  let contadoTodoReservado: Variante; // 2 físicas, 2 reservadas → 0 disponibles

  beforeAll(async () => {
    contadoConStock = await crearVariante({ precio: 500, stock: 5 });
    contadoAgotado = await crearVariante({ precio: 500, stock: 0 });
    preventaSinStock = await crearVariante({
      precio: 900,
      stock: 0,
      esPreventa: true, // anticipo 50% por defecto en la siembra
    });
    contadoPocoStock = await crearVariante({ precio: 300, stock: 3 });
    await admin()
      .from("inventario")
      .update({ stock_reservado: 1 })
      .eq("variante_id", contadoPocoStock.varianteId);
    contadoTodoReservado = await crearVariante({ precio: 300, stock: 2 });
    await admin()
      .from("inventario")
      .update({ stock_reservado: 2 })
      .eq("variante_id", contadoTodoReservado.varianteId);
  });

  afterAll(async () => {
    await limpiarTodo();
  });

  /** Lista solo los productos de ESTA corrida (búsqueda por la MARCA). */
  async function listaMarcada(extra: Record<string, unknown> = {}) {
    return listarProductos({ q: MARCA, ...extra });
  }

  it("lista los agotados de contado al final, marcados como no comprables (Anexo A.4)", async () => {
    const lista = await listaMarcada();
    const ids = lista.map((p) => p.id);
    expect(ids).toContain(contadoConStock.productoId);
    expect(ids).toContain(preventaSinStock.productoId); // preventa: visible sin stock
    expect(lista.find((p) => p.id === contadoAgotado.productoId)).toMatchObject({
      agotado: true,
      comprable: false,
      motivoNoComprable: "agotado",
    });
    // Ningún comprable va después del primer no comprable.
    const primero = lista.findIndex((p) => p.comprable === false);
    expect(lista.slice(primero).every((p) => p.comprable === false)).toBe(true);
  });

  it("con el interruptor apagado (incluirAgotados=false) no lista los agotados de contado", async () => {
    const ids = (await listaMarcada({ incluirAgotados: false })).map((p) => p.id);
    expect(ids).toContain(preventaSinStock.productoId);
    expect(ids).not.toContain(contadoAgotado.productoId);
    expect(ids).not.toContain(contadoTodoReservado.productoId);
  });

  it("la preventa sin stock sale marcada como preventa, no como agotada, con su anticipo", async () => {
    const preventa = (await listaMarcada()).find(
      (p) => p.id === preventaSinStock.productoId,
    );
    expect(preventa).toBeDefined();
    expect(preventa!.preventa).toBe(true);
    expect(preventa!.agotado).toBe(false); // agotado solo aplica a contado
    expect(preventa!.stockTotal).toBe(0);
    // El monto para apartar, no el porcentaje (Sección 6 §1.7): 50 % de 900.
    expect(preventa!.anticipo).toBe("Apártala con $450.00");
  });

  it("el stock visible descuenta la reserva: 3 físicas − 1 reservada = stockTotal 2", async () => {
    const poco = (await listaMarcada()).find(
      (p) => p.id === contadoPocoStock.productoId,
    );
    expect(poco).toBeDefined();
    // stockTotal ≤ 3 es lo que enciende el badge "¡Últimas piezas!" en la tarjeta.
    expect(poco!.stockTotal).toBe(2);
    expect(poco!.agotado).toBe(false);
  });

  it("un contado con TODO el stock reservado cuenta como agotado (no comprable)", async () => {
    const todo = (await listaMarcada()).find((p) => p.id === contadoTodoReservado.productoId);
    expect(todo).toMatchObject({ comprable: false, stockTotal: 0 });
  });

  it("el filtro `disponibles` además oculta las preventas sin existencias", async () => {
    const ids = (await listaMarcada({ disponibles: true })).map((p) => p.id);
    expect(ids).toContain(contadoConStock.productoId);
    expect(ids).toContain(contadoPocoStock.productoId);
    expect(ids).not.toContain(preventaSinStock.productoId); // sin stock real
  });

  it("el filtro `preventa` regresa solo preventas", async () => {
    const lista = await listaMarcada({ preventa: true });
    const ids = lista.map((p) => p.id);
    expect(ids).toContain(preventaSinStock.productoId);
    expect(ids).not.toContain(contadoConStock.productoId);
    expect(lista.every((p) => p.preventa)).toBe(true);
  });
});

/**
 * B2 T12 · CAT-08/6 · `tarjetasPorIds(ids)`: lo que hoy dice la BD de los
 * productos de una lista de favoritos, sin caché. Solo los activos; los
 * desactivados y los que no existen no vuelven (la lista los quita).
 */
describe.skipIf(!HAY_DB)("Integración · tarjetasPorIds (favoritos al día, B2 T12)", () => {
  const NO_EXISTE = "00000000-0000-4000-8000-000000000000";

  afterAll(async () => {
    await limpiarTodo();
  });

  it("devuelve solo el activo, con su precio y su stock de hoy", async () => {
    const activo = await crearVariante({ precio: 400, stock: 5 });
    const inactivo = await crearVariante({ precio: 300, stock: 5, estado: "inactivo" });
    // Cambian después de guardarse en favoritos: precio 400 → 500 y 2 piezas reservadas.
    await admin().from("productos").update({ precio_base: 500 }).eq("id", activo.productoId);
    await admin().from("inventario").update({ stock_reservado: 2 }).eq("variante_id", activo.varianteId);

    const tarjetas = await tarjetasPorIds([activo.productoId, inactivo.productoId, NO_EXISTE]);
    expect(tarjetas.map((t) => t.id)).toEqual([activo.productoId]);
    expect(tarjetas[0]).toMatchObject({ precio: "500.00", stockTotal: 3, agotado: false, motivoNoComprable: null });
  });

  it("un contado sin piezas vuelve marcado como agotado", async () => {
    const agotado = await crearVariante({ precio: 350, stock: 0 });
    const [t] = await tarjetasPorIds([agotado.productoId]);
    expect(t).toMatchObject({ id: agotado.productoId, agotado: true, motivoNoComprable: "agotado", stockTotal: 0 });
  });

  // Corrección de la revisión: mismas reglas que buscar_catalogo (0044:178-180), no el `aTarjeta` viejo.
  it("una preventa con el cierre ya pasado vuelve como «preventa_cerrada», no comprable", async () => {
    const cerrada = await crearPreventaProducto({ precio: 1000, cierreEn: enHoras(-24) });
    const [t] = await tarjetasPorIds([cerrada.productoId]);
    expect(t).toMatchObject({
      id: cerrada.productoId,
      preventa: true,
      agotado: true,
      comprable: false,
      motivoNoComprable: "preventa_cerrada",
    });
  });

  it("una preventa con cupo 1 y una pieza apartada vuelve como «cupo_lleno», no comprable", async () => {
    const llena = await crearPreventaProducto({ precio: 1000, cupo: 1, cierreEn: enHoras(72) });
    await apartar(llena.varianteId, 1); // ocupa el único lugar
    const [t] = await tarjetasPorIds([llena.productoId]);
    expect(t).toMatchObject({ agotado: true, comprable: false, motivoNoComprable: "cupo_lleno" });
  });

  it("una preventa abierta: comprable, «Apártala con $X», cierre y llegada como en el catálogo", async () => {
    const cierre = enHoras(72);
    const abierta = await crearPreventaProducto({ precio: 900, cupo: 5, cierreEn: cierre });
    const [t] = await tarjetasPorIds([abierta.productoId]);
    expect(t).toMatchObject({
      preventa: true,
      agotado: false,
      comprable: true,
      motivoNoComprable: null,
      anticipo: "Apártala con $450.00", // 50 % de 900, el monto y no el porcentaje
    });
    expect(Date.parse(t.cierreEn!)).toBe(Date.parse(cierre));
    expect(t.llegada).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(t.fechaEstimada).toBe(t.llegada);
  });

  it("la tarjeta es la misma que da el catálogo (buscar_catalogo) para esos productos", async () => {
    const contado = await crearVariante({ precio: 420, stock: 2 });
    const cerrada = await crearPreventaProducto({ precio: 800, cierreEn: enHoras(-2) });
    const minimo = await crearVariante({ precio: 700, stock: 0, esPreventa: true, anticipoMinimoMonto: 150 });
    const ids = [contado.productoId, cerrada.productoId, minimo.productoId];
    const delCatalogo = (await listarProductos({ q: MARCA })).filter((p) => ids.includes(p.id));
    expect(delCatalogo).toHaveLength(3);
    const frescas = await tarjetasPorIds(ids);
    for (const p of delCatalogo) expect(frescas.find((f) => f.id === p.id)).toEqual(p);
  });

  it("los ids que no son UUID (favoritos viejos) se omiten sin error; más de 100 ids, error", async () => {
    const activo = await crearVariante({ precio: 250, stock: 1 });
    expect((await tarjetasPorIds(["qa-agotado", activo.productoId])).map((t) => t.id)).toEqual([activo.productoId]);
    expect(await tarjetasPorIds([])).toEqual([]);
    await expect(tarjetasPorIds(Array.from({ length: 101 }, () => NO_EXISTE))).rejects.toThrow();
  });

  it("refrescarFavoritosAction: ok con las tarjetas de hoy; ok:false si no es una lista de hasta 100 textos", async () => {
    const activo = await crearVariante({ precio: 610, stock: 4 });
    const r = await refrescarFavoritosAction([activo.productoId, NO_EXISTE]);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.frescos.map((t) => t.id)).toEqual([activo.productoId]);
    expect(await refrescarFavoritosAction(Array.from({ length: 101 }, () => NO_EXISTE))).toEqual({ ok: false });
    expect(await refrescarFavoritosAction("x" as unknown as string[])).toEqual({ ok: false });
    expect(await refrescarFavoritosAction([1] as unknown as string[])).toEqual({ ok: false });
  });
});
