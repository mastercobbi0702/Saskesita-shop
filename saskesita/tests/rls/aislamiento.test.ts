/**
 * Pruebas de RLS / aislamiento multi-tenant (QA-03) contra la Supabase LOCAL.
 *
 * Verifican que un cliente A NO puede leer ni escribir datos de un cliente B
 * (pedidos, pagos, saldos, puntos, direcciones, perfil), que el visitante anónimo
 * no ve pedidos, y que el rol cliente NO puede ejecutar operaciones de admin
 * (validar_pago, cancelar_pedido, marcar_preventa_lista, ajustar_inventario).
 *
 * Se SALTAN si no hay credenciales (CI sin Docker).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  admin,
  anonimo,
  crearUsuario,
  type UsuarioPrueba,
} from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { crearVariante, limpiarTodo, payloadPedido } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const usuarios: string[] = [];

describe.skipIf(!HAY_DB)("RLS · aislamiento entre clientes", () => {
  let A: UsuarioPrueba;
  let B: UsuarioPrueba;
  let pedidoBId: string;
  let direccionBId: string;
  const UUID_CUALQUIERA = "00000000-0000-0000-0000-000000000000";

  beforeAll(async () => {
    A = await crearUsuario();
    B = await crearUsuario();
    usuarios.push(A.userId, B.userId);

    // B genera datos propios: un pedido (con pago y puntos), una dirección y un saldo.
    const v = await crearVariante({ precio: 850, stock: 10 });
    const r = await B.sb.rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }], {
        email: B.email,
      }),
    });
    pedidoBId = (
      await admin()
        .from("pedidos")
        .select("id")
        .eq("numero", r.data.numero)
        .single()
    ).data!.id;

    const dir = await B.sb
      .from("direcciones")
      .insert({
        cliente_id: B.clienteId,
        nombre_destinatario: "Cliente B",
        calle: "Calle B 1",
        ciudad: "Acapulco",
        estado: "Guerrero",
        cp: "39300",
        es_principal: false,
      })
      .select("id")
      .single();
    direccionBId = dir.data!.id;

    await admin().from("saldos_a_favor").insert({
      cliente_id: B.clienteId,
      monto: 100,
      origen: "otro",
      estado: "disponible",
    });
  });

  afterAll(async () => {
    await limpiarTodo(usuarios);
  });

  // ─────────────────────── Lectura cruzada (debe dar vacío) ───────────────────────
  it("A no puede leer los PEDIDOS de B", async () => {
    const { data } = await A.sb
      .from("pedidos")
      .select("id")
      .eq("id", pedidoBId);
    expect(data ?? []).toEqual([]);
  });

  it("A no puede leer los PAGOS de B", async () => {
    const { data } = await A.sb
      .from("pagos")
      .select("id")
      .eq("pedido_id", pedidoBId);
    expect(data ?? []).toEqual([]);
  });

  it("A no puede leer los SALDOS A FAVOR de B", async () => {
    const { data } = await A.sb
      .from("saldos_a_favor")
      .select("id")
      .eq("cliente_id", B.clienteId);
    expect(data ?? []).toEqual([]);
  });

  it("A no puede leer los PUNTOS de B", async () => {
    const { data } = await A.sb
      .from("cuenta_puntos")
      .select("cliente_id")
      .eq("cliente_id", B.clienteId);
    expect(data ?? []).toEqual([]);
  });

  it("A no puede leer las DIRECCIONES de B", async () => {
    const { data } = await A.sb
      .from("direcciones")
      .select("id")
      .eq("cliente_id", B.clienteId);
    expect(data ?? []).toEqual([]);
  });

  it("A solo ve su PROPIO perfil de cliente, no el de B", async () => {
    const { data } = await A.sb.from("clientes").select("id, auth_user_id");
    const ids = (data ?? []).map((c) => c.auth_user_id);
    expect(ids).toContain(A.userId);
    expect(ids).not.toContain(B.userId);
  });

  it("un visitante ANÓNIMO no ve ningún pedido", async () => {
    const { data } = await anonimo()
      .from("pedidos")
      .select("id")
      .eq("id", pedidoBId);
    expect(data ?? []).toEqual([]);
  });

  // ─────────────────────── Escritura cruzada (debe fallar / no afectar) ───────────────────────
  it("A no puede INSERTAR una dirección a nombre de B (WITH CHECK)", async () => {
    const { error } = await A.sb.from("direcciones").insert({
      cliente_id: B.clienteId,
      nombre_destinatario: "Intruso",
      calle: "x",
      ciudad: "x",
      estado: "x",
      cp: "39300",
      es_principal: false,
    });
    expect(error).not.toBeNull();
  });

  it("A no puede ACTUALIZAR una dirección de B", async () => {
    const { data } = await A.sb
      .from("direcciones")
      .update({ calle: "hackeada" })
      .eq("id", direccionBId)
      .select();
    expect(data ?? []).toEqual([]); // RLS no expone la fila → 0 afectadas
    const real = await admin()
      .from("direcciones")
      .select("calle")
      .eq("id", direccionBId)
      .single();
    expect(real.data!.calle).toBe("Calle B 1"); // intacta
  });

  it("A no puede ACTUALIZAR el pedido de B", async () => {
    const { data } = await A.sb
      .from("pedidos")
      .update({ estado: "pagado" })
      .eq("id", pedidoBId)
      .select();
    expect(data ?? []).toEqual([]);
  });

  // ─────────────────────── Rol: cliente no puede operaciones de admin ───────────────────────
  it("un cliente no puede ejecutar validar_pago", async () => {
    const { error } = await A.sb.rpc("validar_pago", {
      p_pago_id: UUID_CUALQUIERA,
      aprobar: true,
    });
    expect(error?.message ?? "").toMatch(/permission denied for function|NO_AUTORIZADO/);
  });

  it("un cliente no puede ejecutar cancelar_pedido", async () => {
    const { error } = await A.sb.rpc("cancelar_pedido", {
      p_pedido_id: UUID_CUALQUIERA,
      p_motivo: "x",
    });
    expect(error?.message ?? "").toMatch(/permission denied for function|NO_AUTORIZADO/);
  });

  it("un cliente no puede ejecutar marcar_preventa_lista", async () => {
    const { error } = await A.sb.rpc("marcar_preventa_lista", {
      p_pedido_id: UUID_CUALQUIERA,
    });
    // 0036 (3d): la revisa es_personal('{administradora,auxiliar}').
    expect(error?.message ?? "").toContain("ROL_INSUFICIENTE");
  });

  it("un cliente no puede ejecutar ajustar_inventario", async () => {
    const { error } = await A.sb.rpc("ajustar_inventario", {
      p_variante_id: UUID_CUALQUIERA,
      p_delta: 100,
      p_motivo: "hack",
    });
    expect(error?.message ?? "").toContain("NO_AUTORIZADO");
  });
});
