/**
 * Pruebas de INTEGRACIÓN de la alerta de stock bajo (migración 0026) contra la
 * Supabase LOCAL. Ejercitan la RPC `productos_stock_bajo(p_umbral default 3)`
 * que consume el cron `/api/cron/stock-bajo` (service_role).
 *
 * Contrato real: devuelve (producto, variante, disponible) de variantes ACTIVAS
 * de productos ACTIVOS cuyo stock DISPONIBLE (stock_actual − stock_reservado)
 * es ≤ umbral, ordenado por disponible ascendente. `anon` no tiene EXECUTE.
 *
 * Se SALTAN si no hay credenciales (CI sin Docker). Todo lleva la MARCA y se
 * borra con `limpiarTodo` al final.
 */
import { afterAll, describe, expect, it } from "vitest";
import { admin, anonimo } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { crearVariante, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

interface FilaStockBajo {
  producto: string;
  variante: string | null;
  disponible: number;
}

/** Ejecuta la RPC con service_role y devuelve solo las filas de ESTA corrida. */
async function stockBajo(umbral?: number): Promise<FilaStockBajo[]> {
  const args = umbral === undefined ? {} : { p_umbral: umbral };
  const { data, error } = await admin().rpc("productos_stock_bajo", args);
  if (error) throw new Error(`productos_stock_bajo: ${error.message}`);
  return ((data as FilaStockBajo[]) ?? []).filter((f) =>
    f.producto.includes(MARCA),
  );
}

/** Nombre del producto sembrado (para casar filas de la RPC por nombre). */
async function nombreDe(productoId: string): Promise<string> {
  const { data } = await admin()
    .from("productos")
    .select("nombre")
    .eq("id", productoId)
    .single();
  return (data as { nombre: string }).nombre;
}

describe.skipIf(!HAY_DB)("Integración · productos_stock_bajo (0026)", () => {
  afterAll(async () => {
    await limpiarTodo();
  });

  it("con el umbral por defecto (3) incluye disponibles ≤ 3 y excluye ≥ 4", async () => {
    const v2 = await crearVariante({ precio: 100, stock: 2 });
    const v3 = await crearVariante({ precio: 100, stock: 3 }); // borde: incluido
    const v4 = await crearVariante({ precio: 100, stock: 4 }); // fuera
    const [n2, n3, n4] = await Promise.all([
      nombreDe(v2.productoId),
      nombreDe(v3.productoId),
      nombreDe(v4.productoId),
    ]);

    const filas = await stockBajo(); // sin argumento → default 3
    const nombres = filas.map((f) => f.producto);
    expect(nombres).toContain(n2);
    expect(nombres).toContain(n3);
    expect(nombres).not.toContain(n4);
    expect(filas.find((f) => f.producto === n2)!.disponible).toBe(2);
    expect(filas.find((f) => f.producto === n3)!.disponible).toBe(3);
  });

  it("resta la reserva: disponible = stock_actual − stock_reservado", async () => {
    // 10 físicas pero 8 comprometidas por pedidos sin pagar → disponible 2.
    const v = await crearVariante({ precio: 100, stock: 10 });
    await admin()
      .from("inventario")
      .update({ stock_reservado: 8 })
      .eq("variante_id", v.varianteId);
    const nombre = await nombreDe(v.productoId);

    const filas = await stockBajo();
    const fila = filas.find((f) => f.producto === nombre);
    expect(fila).toBeDefined();
    expect(fila!.disponible).toBe(2);
  });

  it("excluye productos no activos y variantes inactivas aunque su stock sea bajo", async () => {
    const borrador = await crearVariante({
      precio: 100,
      stock: 1,
      estado: "borrador",
    });
    const varianteInactiva = await crearVariante({
      precio: 100,
      stock: 1,
      activo: false,
    });
    const [nBorrador, nInactiva] = await Promise.all([
      nombreDe(borrador.productoId),
      nombreDe(varianteInactiva.productoId),
    ]);

    const nombres = (await stockBajo()).map((f) => f.producto);
    expect(nombres).not.toContain(nBorrador);
    expect(nombres).not.toContain(nInactiva);
  });

  it("respeta un umbral distinto: con p_umbral=5 entra stock 4 pero no stock 6", async () => {
    const v4 = await crearVariante({ precio: 100, stock: 4 });
    const v6 = await crearVariante({ precio: 100, stock: 6 });
    const [n4, n6] = await Promise.all([
      nombreDe(v4.productoId),
      nombreDe(v6.productoId),
    ]);

    const filas = await stockBajo(5);
    const nombres = filas.map((f) => f.producto);
    expect(nombres).toContain(n4);
    expect(nombres).not.toContain(n6);
    expect(filas.find((f) => f.producto === n4)!.disponible).toBe(4);
  });

  it("cumple el contrato: campos producto/variante/disponible y orden ascendente", async () => {
    const v0 = await crearVariante({ precio: 100, stock: 0 });
    const v1 = await crearVariante({ precio: 100, stock: 1 });
    const [n0, n1] = await Promise.all([
      nombreDe(v0.productoId),
      nombreDe(v1.productoId),
    ]);

    const filas = await stockBajo();
    const f0 = filas.find((f) => f.producto === n0)!;
    expect(f0.disponible).toBe(0); // agotado de contado también alerta
    expect(f0.variante).toBe("U · Rosa"); // talla · color de la siembra
    expect(typeof f0.disponible).toBe("number");

    // Orden ascendente por disponible (el 0 va antes que el 1).
    const idx0 = filas.findIndex((f) => f.producto === n0);
    const idx1 = filas.findIndex((f) => f.producto === n1);
    expect(idx0).toBeGreaterThanOrEqual(0);
    expect(idx1).toBeGreaterThanOrEqual(0);
    expect(idx0).toBeLessThan(idx1);
    const disponibles = filas.map((f) => f.disponible);
    expect(disponibles).toEqual([...disponibles].sort((a, b) => a - b));
  });

  it("anon NO puede ejecutar la función (EXECUTE revocado)", async () => {
    const { error } = await anonimo().rpc("productos_stock_bajo", {
      p_umbral: 3,
    });
    expect(error).not.toBeNull();
    expect(error!.message).toMatch(/permission denied|permiso/i);
  });
});
