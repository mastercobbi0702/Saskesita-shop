/**
 * Pruebas de INTEGRACIÓN de cupones (migración 0025) contra la Supabase LOCAL.
 *
 * Ejercitan las dos piezas reales del flujo:
 *   - `previsualizar_cupon(codigo, subtotal, tiene_preventa)`: valida y calcula
 *     el descuento para el carrito SIN consumir usos.
 *   - `crear_pedido` v3: bloque de cupón ADITIVO (persiste descuento/cupon_id,
 *     consume un uso) y ruta SIN cupón intacta (mismos totales de 0015).
 *
 * Se SALTAN si no hay credenciales (CI sin Docker). Los cupones llevan la MARCA
 * en el código y se borran en `afterAll` (limpieza propia: `limpiarPorMarca` no
 * conoce la tabla `cupones`).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, anonimo } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import {
  asegurarConfig,
  crearVariante,
  limpiarTodo,
  payloadPedido,
} from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

let nCupon = 0;

/** Siembra un cupón con la MARCA (service_role omite RLS). */
async function crearCupon(opts: {
  tipo: "porcentaje" | "monto";
  valor: number;
  activo?: boolean;
  minimoCompra?: number;
  usosMaximos?: number | null;
  usosActuales?: number;
  expiraEn?: string | null; // fecha 'YYYY-MM-DD'
}): Promise<{ id: string; codigo: string }> {
  const codigo = `${MARCA}-cup${nCupon++}`;
  const { data, error } = await admin()
    .from("cupones")
    .insert({
      codigo,
      tipo: opts.tipo,
      valor: opts.valor,
      activo: opts.activo ?? true,
      minimo_compra: opts.minimoCompra ?? 0,
      usos_maximos: opts.usosMaximos ?? null,
      usos_actuales: opts.usosActuales ?? 0,
      expira_en: opts.expiraEn ?? null,
    })
    .select("id, codigo")
    .single();
  if (error || !data) throw new Error(`crearCupon: ${error?.message}`);
  return data as { id: string; codigo: string };
}

/** Lee el pedido persistido (descuento/cupón/totales) por su número. */
async function pedidoPorNumero(numero: string): Promise<{
  descuento: number;
  cupon_id: string | null;
  subtotal: number;
  total: number;
}> {
  const { data } = await admin()
    .from("pedidos")
    .select("descuento, cupon_id, subtotal, total")
    .eq("numero", numero)
    .single();
  if (!data) throw new Error(`pedidoPorNumero: no existe ${numero}`);
  return data as {
    descuento: number;
    cupon_id: string | null;
    subtotal: number;
    total: number;
  };
}

describe.skipIf(!HAY_DB)("Integración · cupones (0025)", () => {
  beforeAll(async () => {
    await asegurarConfig(); // estafeta 200 / umbral gratis 5000: totales deterministas
  });

  afterAll(async () => {
    // Primero los pedidos/productos por MARCA; los cupones no los conoce la
    // limpieza genérica, se borran aquí (el FK pedidos.cupon_id es SET NULL).
    await limpiarTodo();
    await admin().from("cupones").delete().like("codigo", `${MARCA}-%`);
  });

  // ───────────────────── previsualizar_cupon (carrito) ─────────────────────
  describe("previsualizar_cupon", () => {
    it("cupón de porcentaje válido: descuento = subtotal × pct y código en mayúsculas", async () => {
      const c = await crearCupon({ tipo: "porcentaje", valor: 15 });
      const { data, error } = await anonimo().rpc("previsualizar_cupon", {
        p_codigo: c.codigo,
        p_subtotal: 850,
        p_tiene_preventa: false,
      });
      expect(error).toBeNull();
      expect(data.ok).toBe(true);
      expect(Number(data.descuento)).toBe(127.5); // round(850 × 15%, 2)
      expect(data.codigo).toBe(c.codigo.toUpperCase());
    });

    it("acepta el código sin importar mayúsculas/minúsculas ni espacios", async () => {
      const c = await crearCupon({ tipo: "porcentaje", valor: 10 });
      const { data, error } = await anonimo().rpc("previsualizar_cupon", {
        p_codigo: `  ${c.codigo.toUpperCase()}  `,
        p_subtotal: 1000,
        p_tiene_preventa: false,
      });
      expect(error).toBeNull();
      expect(data.ok).toBe(true);
      expect(Number(data.descuento)).toBe(100);
    });

    it("cupón de monto fijo válido: descuento = valor", async () => {
      const c = await crearCupon({ tipo: "monto", valor: 150 });
      const { data, error } = await anonimo().rpc("previsualizar_cupon", {
        p_codigo: c.codigo,
        p_subtotal: 1000,
        p_tiene_preventa: false,
      });
      expect(error).toBeNull();
      expect(data.ok).toBe(true);
      expect(Number(data.descuento)).toBe(150);
    });

    it("cupón de monto mayor que el subtotal se acota al subtotal (no descuenta de más)", async () => {
      const c = await crearCupon({ tipo: "monto", valor: 5000 });
      const { data } = await anonimo().rpc("previsualizar_cupon", {
        p_codigo: c.codigo,
        p_subtotal: 850,
        p_tiene_preventa: false,
      });
      expect(data.ok).toBe(true);
      expect(Number(data.descuento)).toBe(850); // least(valor, subtotal)
    });

    it("cupón expirado: ok=false con motivo de expiración", async () => {
      const c = await crearCupon({
        tipo: "porcentaje",
        valor: 10,
        expiraEn: "2020-01-01",
      });
      const { data, error } = await anonimo().rpc("previsualizar_cupon", {
        p_codigo: c.codigo,
        p_subtotal: 1000,
        p_tiene_preventa: false,
      });
      expect(error).toBeNull();
      expect(data.ok).toBe(false);
      expect(String(data.motivo)).toContain("expiró");
    });

    it("cupón inactivo: ok=false ('Cupón no válido')", async () => {
      const c = await crearCupon({
        tipo: "porcentaje",
        valor: 10,
        activo: false,
      });
      const { data } = await anonimo().rpc("previsualizar_cupon", {
        p_codigo: c.codigo,
        p_subtotal: 1000,
        p_tiene_preventa: false,
      });
      expect(data.ok).toBe(false);
      expect(String(data.motivo)).toContain("no válido");
    });

    it("mínimo de compra no alcanzado: ok=false con el monto mínimo en el motivo", async () => {
      const c = await crearCupon({
        tipo: "porcentaje",
        valor: 10,
        minimoCompra: 500,
      });
      const { data } = await anonimo().rpc("previsualizar_cupon", {
        p_codigo: c.codigo,
        p_subtotal: 499.99,
        p_tiene_preventa: false,
      });
      expect(data.ok).toBe(false);
      expect(String(data.motivo)).toContain("Compra mínima");
      expect(String(data.motivo)).toContain("500.00");
    });

    it("código inexistente: ok=false ('Cupón no válido')", async () => {
      const { data, error } = await anonimo().rpc("previsualizar_cupon", {
        p_codigo: `${MARCA}-no-existe`,
        p_subtotal: 1000,
        p_tiene_preventa: false,
      });
      expect(error).toBeNull();
      expect(data.ok).toBe(false);
      expect(String(data.motivo)).toContain("no válido");
    });

    it("cupón agotado (usos_actuales = usos_maximos): ok=false por límite de usos", async () => {
      const c = await crearCupon({
        tipo: "porcentaje",
        valor: 10,
        usosMaximos: 1,
        usosActuales: 1,
      });
      const { data } = await anonimo().rpc("previsualizar_cupon", {
        p_codigo: c.codigo,
        p_subtotal: 1000,
        p_tiene_preventa: false,
      });
      expect(data.ok).toBe(false);
      expect(String(data.motivo)).toContain("límite de usos");
    });

    it("carrito con preventa: ok=false, los cupones no aplican a preventas", async () => {
      const c = await crearCupon({ tipo: "porcentaje", valor: 10 });
      const { data } = await anonimo().rpc("previsualizar_cupon", {
        p_codigo: c.codigo,
        p_subtotal: 1000,
        p_tiene_preventa: true,
      });
      expect(data.ok).toBe(false);
      expect(String(data.motivo)).toContain("preventa");
    });

    it("previsualizar NO consume usos del cupón", async () => {
      const c = await crearCupon({ tipo: "porcentaje", valor: 10 });
      await anonimo().rpc("previsualizar_cupon", {
        p_codigo: c.codigo,
        p_subtotal: 1000,
        p_tiene_preventa: false,
      });
      const { data } = await admin()
        .from("cupones")
        .select("usos_actuales")
        .eq("id", c.id)
        .single();
      expect(data!.usos_actuales).toBe(0);
    });
  });

  // ───────────────────── crear_pedido v3 con cupón ─────────────────────
  describe("crear_pedido con cupón", () => {
    it("porcentaje: descuenta del subtotal, persiste snapshot y consume un uso", async () => {
      const v = await crearVariante({ precio: 1000, stock: 10 });
      const c = await crearCupon({ tipo: "porcentaje", valor: 10 });
      const { data, error } = await anonimo().rpc("crear_pedido", {
        payload: {
          ...payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }]),
          cupon: c.codigo,
        },
      });
      expect(error).toBeNull();
      expect(Number(data.subtotal)).toBe(1000);
      expect(Number(data.descuento)).toBe(100);
      expect(Number(data.envio)).toBe(200);
      expect(Number(data.total)).toBe(1100); // 1000 − 100 + 200
      expect(Number(data.a_pagar_hoy)).toBe(1100);
      expect(data.cupon).toBe(c.codigo.toUpperCase());

      // Snapshot persistido en el pedido.
      const pedido = await pedidoPorNumero(data.numero);
      expect(Number(pedido.descuento)).toBe(100);
      expect(pedido.cupon_id).toBe(c.id);
      expect(Number(pedido.total)).toBe(1100);

      // A diferencia de previsualizar, crear el pedido SÍ consume un uso.
      const { data: cupon } = await admin()
        .from("cupones")
        .select("usos_actuales")
        .eq("id", c.id)
        .single();
      expect(cupon!.usos_actuales).toBe(1);
    });

    it("monto fijo: total = subtotal − valor + envío", async () => {
      const v = await crearVariante({ precio: 850, stock: 10 });
      const c = await crearCupon({ tipo: "monto", valor: 200 });
      const { data, error } = await anonimo().rpc("crear_pedido", {
        payload: {
          ...payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }]),
          cupon: c.codigo,
        },
      });
      expect(error).toBeNull();
      expect(Number(data.descuento)).toBe(200);
      expect(Number(data.total)).toBe(850); // 850 − 200 + 200
      const pedido = await pedidoPorNumero(data.numero);
      expect(Number(pedido.descuento)).toBe(200);
      expect(pedido.cupon_id).toBe(c.id);
    });

    it("SIN cupón la ruta queda intacta: descuento 0, cupon_id null y totales de siempre", async () => {
      const v = await crearVariante({ precio: 850, stock: 10 });
      const { data, error } = await anonimo().rpc("crear_pedido", {
        payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }]),
      });
      expect(error).toBeNull();
      // Mismos números que la suite de dinero (0015): nada cambió sin cupón.
      expect(Number(data.subtotal)).toBe(850);
      expect(Number(data.envio)).toBe(200);
      expect(Number(data.total)).toBe(1050);
      expect(Number(data.descuento)).toBe(0);
      expect(data.cupon).toBeNull();
      const pedido = await pedidoPorNumero(data.numero);
      expect(Number(pedido.descuento)).toBe(0);
      expect(pedido.cupon_id).toBeNull();
    });

    it("rechaza CUPON_INVALIDO con un código inexistente", async () => {
      const v = await crearVariante({ precio: 300, stock: 10 });
      const { error } = await anonimo().rpc("crear_pedido", {
        payload: {
          ...payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }]),
          cupon: `${MARCA}-fantasma`,
        },
      });
      expect(error?.message ?? "").toContain("CUPON_INVALIDO");
    });

    it("rechaza CUPON_EXPIRADO cuando la fecha ya pasó", async () => {
      const v = await crearVariante({ precio: 300, stock: 10 });
      const c = await crearCupon({
        tipo: "porcentaje",
        valor: 10,
        expiraEn: "2020-01-01",
      });
      const { error } = await anonimo().rpc("crear_pedido", {
        payload: {
          ...payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }]),
          cupon: c.codigo,
        },
      });
      expect(error?.message ?? "").toContain("CUPON_EXPIRADO");
    });

    it("rechaza CUPON_AGOTADO cuando se alcanzó usos_maximos", async () => {
      const v = await crearVariante({ precio: 300, stock: 10 });
      const c = await crearCupon({
        tipo: "porcentaje",
        valor: 10,
        usosMaximos: 1,
        usosActuales: 1,
      });
      const { error } = await anonimo().rpc("crear_pedido", {
        payload: {
          ...payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }]),
          cupon: c.codigo,
        },
      });
      expect(error?.message ?? "").toContain("CUPON_AGOTADO");
    });

    it("rechaza CUPON_MINIMO_NO_ALCANZADO si el subtotal no llega al mínimo", async () => {
      const v = await crearVariante({ precio: 300, stock: 10 });
      const c = await crearCupon({
        tipo: "porcentaje",
        valor: 10,
        minimoCompra: 500,
      });
      const { error } = await anonimo().rpc("crear_pedido", {
        payload: {
          ...payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }]),
          cupon: c.codigo,
        },
      });
      expect(error?.message ?? "").toContain("CUPON_MINIMO_NO_ALCANZADO");
    });

    it("rechaza CUPON_NO_APLICA_PREVENTA en un pedido con preventa", async () => {
      const v = await crearVariante({
        precio: 1000,
        stock: 0,
        esPreventa: true,
      });
      const c = await crearCupon({ tipo: "porcentaje", valor: 10 });
      const { error } = await anonimo().rpc("crear_pedido", {
        payload: {
          ...payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }]),
          cupon: c.codigo,
        },
      });
      expect(error?.message ?? "").toContain("CUPON_NO_APLICA_PREVENTA");
    });

    it("un pedido fallido por cupón NO consume usos ni deja el descuento aplicado", async () => {
      const v = await crearVariante({ precio: 300, stock: 10 });
      const c = await crearCupon({
        tipo: "porcentaje",
        valor: 10,
        minimoCompra: 5000,
      });
      await anonimo().rpc("crear_pedido", {
        payload: {
          ...payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }]),
          cupon: c.codigo,
        },
      });
      // La excepción revierte toda la transacción: el uso no quedó consumido.
      const { data } = await admin()
        .from("cupones")
        .select("usos_actuales")
        .eq("id", c.id)
        .single();
      expect(data!.usos_actuales).toBe(0);
    });
  });
});
