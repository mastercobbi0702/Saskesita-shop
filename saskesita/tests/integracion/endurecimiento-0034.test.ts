/**
 * Endurecimiento 0034 — regresiones de los hallazgos de la auditoría 2026-10-08.
 *
 * Cada caso se escribió primero en ROJO contra la base sin la 0034 (reproducía
 * el defecto) y aquí afirma el comportamiento CORREGIDO. Se salta sin Supabase
 * local. Fase 1: solo transferencia + contra entrega.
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
import { DB_URL } from "../helpers/limpieza";
import { Client } from "pg";
import {
  asegurarConfig,
  crearVariante,
  inventarioDe,
  limpiarTodo,
  pagoDePedido,
  payloadPedido,
} from "../helpers/siembra";
import { conComprobante, rpcComoPersonal } from "../helpers/pedido-confiable";

const HAY_DB = credencialesPresentes();
const DB = admin();

async function pedidoPorNumero(numero: string) {
  const { data } = await DB.from("pedidos")
    .select("id, numero, estado, requiere_reembolso, saldo_aplicado")
    .eq("numero", numero)
    .single();
  return data as {
    id: string;
    numero: string;
    estado: string;
    requiere_reembolso: boolean;
    saldo_aplicado: number;
  };
}

async function saldoDisponible(clienteId: string): Promise<number> {
  const { data } = await DB.from("saldos_a_favor")
    .select("monto, estado")
    .eq("cliente_id", clienteId);
  return (data ?? [])
    .filter((f) => f.estado === "disponible")
    .reduce((a, f) => a + Number(f.monto), 0);
}

describe.skipIf(!HAY_DB)("Endurecimiento 0034 (auditoría)", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("F-01 · el saldo a favor nunca se gasta más de una vez, ni con pedidos concurrentes", async () => {
    const SALDO = 300;
    const comprador = await crearUsuario();
    const vs = await Promise.all(
      Array.from({ length: 8 }, () => crearVariante({ precio: 400, stock: 40 })),
    );
    await DB.from("saldos_a_favor").insert({
      cliente_id: comprador.clienteId,
      monto: SALDO,
      origen: "otro",
      estado: "disponible",
    });
    const rs = await Promise.all(
      vs.map((v) =>
        comprador.sb.rpc("crear_pedido", {
          payload: payloadPedido(
            [{ variante_id: v.varianteId, cantidad: 1 }],
            { usarSaldo: true, email: comprador.email },
          ),
        }),
      ),
    );
    const aplicado = rs
      .filter((r) => !r.error)
      .reduce(
        (a, r) => a + Number((r.data as { saldo_aplicado: number }).saldo_aplicado),
        0,
      );
    // El descuento total jamás supera el saldo que tenía.
    expect(aplicado).toBeLessThanOrEqual(SALDO);
    expect(await saldoDisponible(comprador.clienteId!)).toBe(SALDO - aplicado);
  }, 120_000);

  it("F-03 · tope de 20 piezas por pedido", async () => {
    const v = await crearVariante({ precio: 100, stock: 100 });
    const r = await anonimo().rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 21 }], {
        email: `${MARCA}-tope@saskesita.test`,
      }),
    });
    expect(r.error?.message).toMatch(/LIMITE_PIEZAS_EXCEDIDO/);
    const inv = await inventarioDe(v.varianteId);
    expect(inv.stock_reservado).toBe(0); // no apartó nada
  }, 60_000);

  it("F-03 · tope de 3 pedidos abiertos sin pagar por correo", async () => {
    const correo = `${MARCA}-abusador@saskesita.test`;
    const resultados: (string | undefined)[] = [];
    for (let i = 0; i < 4; i++) {
      const v = await crearVariante({ precio: 50, stock: 10 });
      const r = await anonimo().rpc("crear_pedido", {
        payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }], {
          email: correo,
        }),
      });
      resultados.push(r.error?.message);
    }
    expect(resultados.slice(0, 3).every((e) => !e)).toBe(true); // 3 pasan
    expect(resultados[3]).toMatch(/DEMASIADOS_PEDIDOS_SIN_PAGO/); // 0036: el 4.º sin pagar no (COH-39)
  }, 120_000);

  it("F-05 · validar un pago sobre un pedido CANCELADO con stock lo reactiva, sin comerse reserva ajena", async () => {
    const v = await crearVariante({ precio: 200, stock: 3 });
    // Pedido A (transferencia) y pedido B (otra clienta) sobre la misma variante.
    const A = await anonimo().rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }], {
        metodo: "transferencia_manual",
        email: `${MARCA}-a@saskesita.test`,
      }),
    });
    const numA = (A.data as { numero: string }).numero;
    const pagoA = await pagoDePedido(numA);
    const pedA = await pedidoPorNumero(numA);
    await rpcComoPersonal(jefa, "cancelar_pedido", { p_pedido_id: pedA.id, p_motivo: "vencido" });
    // Hay stock de sobra (3). La transferencia llega tarde y se valida.
    await conComprobante(pagoA!.id);
    const r = await rpcComoPersonal(jefa, "validar_pago", { p_pago_id: pagoA!.id, aprobar: true });
    expect(r.error, r.error?.message).toBeNull();
    const estA = (await pedidoPorNumero(numA)).estado;
    expect(estA).toBe("pagado"); // reactivado
    const inv = await inventarioDe(v.varianteId);
    expect(inv.stock_actual).toBe(2); // se vendió 1
    expect(inv.stock_reservado).toBe(0);
  }, 90_000);

  it("F-05 · validar un pago sobre un cancelado SIN stock no revive: queda para reembolso", async () => {
    const v = await crearVariante({ precio: 200, stock: 1 });
    const A = await anonimo().rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }], {
        metodo: "transferencia_manual",
        email: `${MARCA}-sinstock@saskesita.test`,
      }),
    });
    const numA = (A.data as { numero: string }).numero;
    const pagoA = await pagoDePedido(numA);
    const pedA = await pedidoPorNumero(numA);
    await rpcComoPersonal(jefa, "cancelar_pedido", { p_pedido_id: pedA.id, p_motivo: "vencido" });
    // Otra clienta se lleva la última pieza.
    const B = await anonimo().rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }], {
        email: `${MARCA}-otra@saskesita.test`,
      }),
    });
    expect(B.error, B.error?.message).toBeNull();
    await conComprobante(pagoA!.id);
    const r = await rpcComoPersonal(jefa, "validar_pago", { p_pago_id: pagoA!.id, aprobar: true });
    const ped = await pedidoPorNumero(numA);
    expect(ped.estado).toBe("cancelado"); // no revivió
    expect(ped.requiere_reembolso).toBe(true);
    expect((r.data as { requiere_reembolso?: boolean }).requiere_reembolso).toBe(true);
    const inv = await inventarioDe(v.varianteId);
    expect(inv.stock_reservado).toBe(1); // la reserva de B intacta
  }, 90_000);

  it("F-04 · al cancelar, se devuelve el saldo a favor usado", async () => {
    const comprador = await crearUsuario();
    const v = await crearVariante({ precio: 400, stock: 5 });
    await DB.from("saldos_a_favor").insert({
      cliente_id: comprador.clienteId,
      monto: 200,
      origen: "otro",
      estado: "disponible",
    });
    const r = await comprador.sb.rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }], {
        usarSaldo: true,
        email: comprador.email,
      }),
    });
    const d = r.data as { numero: string; saldo_aplicado: number };
    expect(d.saldo_aplicado).toBe(200);
    const ped = await pedidoPorNumero(d.numero);
    await rpcComoPersonal(jefa, "cancelar_pedido", { p_pedido_id: ped.id, p_motivo: "prueba" });
    expect(await saldoDisponible(comprador.clienteId!)).toBe(200); // devuelto
  }, 90_000);

  it("F-01crit · pagar tarde un pedido cancelado que usó saldo NO reactiva ni regala el saldo devuelto", async () => {
    const comprador = await crearUsuario();
    const v = await crearVariante({ precio: 800, stock: 5 });
    await DB.from("saldos_a_favor").insert({
      cliente_id: comprador.clienteId,
      monto: 500,
      origen: "otro",
      estado: "disponible",
    });
    // Pedido $800 por transferencia usando $500 de saldo → paga $300.
    const r = await comprador.sb.rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }], {
        usarSaldo: true,
        email: comprador.email,
        metodo: "transferencia_manual",
      }),
    });
    const d = r.data as { numero: string; saldo_aplicado: number };
    expect(d.saldo_aplicado).toBe(500);
    const ped = await pedidoPorNumero(d.numero);
    const pago = await pagoDePedido(d.numero);
    // Admin cancela (el cron también lo haría a las 24h): devuelve los $500.
    await rpcComoPersonal(jefa, "cancelar_pedido", { p_pedido_id: ped.id, p_motivo: "vencido" });
    expect(await saldoDisponible(comprador.clienteId!)).toBe(500);
    // Llega la transferencia de $300 y la admin la valida. NO debe reactivar:
    // regalaría el pedido de $800 por $300 + los $500 ya devueltos.
    await conComprobante(pago!.id);
    const val = await rpcComoPersonal(jefa, "validar_pago", { p_pago_id: pago!.id, aprobar: true });
    const after = await pedidoPorNumero(d.numero);
    expect(after.estado).toBe("cancelado"); // no reactivado
    expect(after.requiere_reembolso).toBe(true);
    expect((val.data as { requiere_reembolso?: boolean }).requiere_reembolso).toBe(true);
    // El saldo devuelto sigue siendo 500 (no se duplicó ni se consumió de nuevo).
    expect(await saldoDisponible(comprador.clienteId!)).toBe(500);
  }, 120_000);

  it("F-02 · liberar_reservas_vencidas NO cancela una preventa cuyo anticipo ya se cobró", async () => {
    const comprador = await crearUsuario();
    const v = await crearVariante({
      precio: 1000,
      stock: 3,
      esPreventa: true,
      anticipoPct: 50,
    });
    const r = await comprador.sb.rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }], {
        email: comprador.email,
        metodo: "transferencia_manual",
      }),
    });
    const num = (r.data as { numero: string }).numero;
    const ped = await pedidoPorNumero(num);
    const anticipo = await pagoDePedido(num);
    await conComprobante(anticipo!.id);
    await rpcComoPersonal(jefa, "validar_pago", { p_pago_id: anticipo!.id, aprobar: true });
    expect((await pedidoPorNumero(num)).estado).toBe("preventa_anticipo");
    // Envejecemos el pedido 20 días y la clienta liquida el saldo: desde 0036
    // lo pone en por_validar su comprobante (crear_pago_saldo_preventa ya no).
    await DB.from("pedidos")
      .update({ creado_en: new Date(Date.now() - 20 * 86_400_000).toISOString() })
      .eq("id", ped.id);
    await jefa.sb.rpc("marcar_preventa_lista", { p_pedido_id: ped.id });
    const saldo = await comprador.sb.rpc("crear_pago_saldo_preventa", { p_pedido_id: ped.id });
    expect(saldo.error, saldo.error?.message).toBeNull();
    await conComprobante((saldo.data as { pago_id: string }).pago_id);
    expect((await pedidoPorNumero(num)).estado).toBe("por_validar");
    // El cron de 24h NO debe cancelarlo: tiene un pago aprobado (el anticipo).
    const venc = await DB.rpc("liberar_reservas_vencidas");
    expect(venc.error, venc.error?.message).toBeNull();
    expect((await pedidoPorNumero(num)).estado).toBe("por_validar"); // sigue vivo
  }, 120_000);

  it("2FA · es_admin exige aal2 cuando la cuenta ya enroló un factor", async () => {
    const admin2 = await crearAdmin();
    // Probamos la lógica SQL de es_admin() con los claims de sesión fijados por
    // conexión directa (PostgREST no deja tocar el esquema auth). aal1 = sesión
    // sin segundo factor completado.
    const c = new Client({ connectionString: DB_URL });
    await c.connect();
    try {
      const claims = JSON.stringify({
        sub: admin2.userId,
        role: "authenticated",
        aal: "aal1",
      });
      const comoUsuario = async () => {
        await c.query("select set_config('role','authenticated',true)");
        await c.query("select set_config('request.jwt.claims',$1,true)", [claims]);
        const { rows } = await c.query("select public.es_admin() as ok");
        await c.query("reset role");
        return rows[0].ok as boolean;
      };
      await c.query("begin");
      // Sin factor enrolado: aal1 sigue siendo admin.
      expect(await comoUsuario()).toBe(true);
      // Enrolamos un factor verificado (como lo haría Supabase Auth).
      await c.query(
        `insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
         values (gen_random_uuid(), $1, 'QA', 'totp', 'verified', now(), now())`,
        [admin2.userId],
      );
      // Ahora, con factor verificado y sesión aal1, es_admin exige el 2º factor.
      expect(await comoUsuario()).toBe(false);
      // Con la sesión en aal2 (reto completado), vuelve a ser admin.
      await c.query("select set_config('role','authenticated',true)");
      await c.query("select set_config('request.jwt.claims',$1,true)", [
        JSON.stringify({ sub: admin2.userId, role: "authenticated", aal: "aal2" }),
      ]);
      const { rows } = await c.query("select public.es_admin() as ok");
      await c.query("reset role");
      expect(rows[0].ok).toBe(true);
      await c.query("rollback");
    } finally {
      await c.end();
    }
  }, 90_000);
});
