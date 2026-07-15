/**
 * Pruebas de RLS de la tabla `cupones` (migración 0025) contra la Supabase LOCAL.
 *
 * La tabla tiene RLS habilitado y SOLO la política `cupones_admin_all`
 * (es_admin). Ni el visitante anónimo ni un cliente autenticado deben poder
 * leerla ni escribirla directamente: el único flujo público permitido es la
 * RPC SECURITY DEFINER `previsualizar_cupon` (y el canje dentro de
 * `crear_pedido`, cubierto en la suite de integración).
 *
 * Se SALTAN si no hay credenciales (CI sin Docker).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  admin,
  anonimo,
  crearAdmin,
  crearUsuario,
  type UsuarioPrueba,
} from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

describe.skipIf(!HAY_DB)("RLS · cupones", () => {
  let cliente: UsuarioPrueba;
  let adminUser: UsuarioPrueba;
  let cuponId: string;
  const CODIGO = `${MARCA}-rlscup`;

  beforeAll(async () => {
    cliente = await crearUsuario();
    adminUser = await crearAdmin();
    // Cupón real sembrado con service_role (omite RLS).
    const { data, error } = await admin()
      .from("cupones")
      .insert({
        codigo: CODIGO,
        tipo: "porcentaje",
        valor: 10,
        activo: true,
        minimo_compra: 0,
      })
      .select("id")
      .single();
    if (error || !data) throw new Error(`siembra cupón: ${error?.message}`);
    cuponId = (data as { id: string }).id;
  });

  afterAll(async () => {
    await admin().from("cupones").delete().like("codigo", `${MARCA}-%`);
    await limpiarTodo();
  });

  // ───────────────────── Lectura directa: prohibida ─────────────────────
  it("un visitante ANÓNIMO no puede leer cupones (ni siquiera los activos)", async () => {
    const { data } = await anonimo()
      .from("cupones")
      .select("id, codigo, valor")
      .eq("id", cuponId);
    expect(data ?? []).toEqual([]); // RLS: cero filas, sin filtrar por estado
  });

  it("un CLIENTE autenticado (no admin) tampoco puede leer cupones", async () => {
    const { data } = await cliente.sb
      .from("cupones")
      .select("id, codigo, valor")
      .eq("id", cuponId);
    expect(data ?? []).toEqual([]);
  });

  // ───────────────────── Escritura directa: prohibida ─────────────────────
  it("un ANÓNIMO no puede INSERTAR cupones", async () => {
    const { error } = await anonimo().from("cupones").insert({
      codigo: `${MARCA}-hackanon`,
      tipo: "monto",
      valor: 9999,
      activo: true,
    });
    expect(error).not.toBeNull();
  });

  it("un CLIENTE no puede INSERTAR cupones", async () => {
    const { error } = await cliente.sb.from("cupones").insert({
      codigo: `${MARCA}-hackcli`,
      tipo: "monto",
      valor: 9999,
      activo: true,
    });
    expect(error).not.toBeNull();
  });

  it("un CLIENTE no puede ACTUALIZAR un cupón (subirse el descuento)", async () => {
    const { data } = await cliente.sb
      .from("cupones")
      .update({ valor: 100 })
      .eq("id", cuponId)
      .select();
    expect(data ?? []).toEqual([]); // RLS no expone la fila → 0 afectadas
    const real = await admin()
      .from("cupones")
      .select("valor")
      .eq("id", cuponId)
      .single();
    expect(Number(real.data!.valor)).toBe(10); // intacto
  });

  it("un ANÓNIMO no puede BORRAR un cupón", async () => {
    const { data } = await anonimo()
      .from("cupones")
      .delete()
      .eq("id", cuponId)
      .select();
    expect(data ?? []).toEqual([]);
    const sigue = await admin()
      .from("cupones")
      .select("id")
      .eq("id", cuponId)
      .maybeSingle();
    expect(sigue.data).not.toBeNull(); // sigue existiendo
  });

  // ───────────────── El flujo permitido SÍ funciona (RPC) ─────────────────
  it("el ANÓNIMO sí puede previsualizar el cupón vía RPC (flujo permitido)", async () => {
    const { data, error } = await anonimo().rpc("previsualizar_cupon", {
      p_codigo: CODIGO,
      p_subtotal: 1000,
      p_tiene_preventa: false,
    });
    expect(error).toBeNull();
    expect(data.ok).toBe(true);
    expect(Number(data.descuento)).toBe(100); // 10% de 1000
  });

  it("un CLIENTE autenticado también puede previsualizar vía RPC", async () => {
    const { data, error } = await cliente.sb.rpc("previsualizar_cupon", {
      p_codigo: CODIGO,
      p_subtotal: 500,
      p_tiene_preventa: false,
    });
    expect(error).toBeNull();
    expect(data.ok).toBe(true);
    expect(Number(data.descuento)).toBe(50);
  });

  it("la RPC no filtra datos del cupón más allá de código y descuento", async () => {
    const { data } = await anonimo().rpc("previsualizar_cupon", {
      p_codigo: CODIGO,
      p_subtotal: 1000,
      p_tiene_preventa: false,
    });
    // Solo ok/codigo/descuento: sin id, usos, mínimos ni fechas internas.
    expect(Object.keys(data).sort()).toEqual(["codigo", "descuento", "ok"]);
  });

  // ───────────────────── El admin sí gestiona ─────────────────────
  it("un ADMIN (usuarios_admin) sí puede leer cupones", async () => {
    const { data, error } = await adminUser.sb
      .from("cupones")
      .select("id, codigo")
      .eq("id", cuponId);
    expect(error).toBeNull();
    expect((data ?? []).map((c) => c.id)).toContain(cuponId);
  });
});
