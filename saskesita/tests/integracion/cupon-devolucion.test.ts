/**
 * B2 T5 · Cupón: el uso vuelve cuando el pedido se cae, una sola vez
 * (inv:compra/F5/8, inv:postventa/F11/4).
 *
 * - Vencer, cancelar la clienta o cancelar el panel regresa el uso
 *   (reponer_credito_pedido, 0034:662; ramas parciales de _caida_total y
 *   _cancelar_pedido_interno, 0036).
 * - Con saldo comprometido en una compensación viva (Ks > 0), la rama parcial
 *   lo regresa exactamente una vez.
 * - Una devolución total después de entregar NO regresa el uso (D1).
 * - Defensivo (0046): _caida_total no regresa el uso otra vez si el crédito ya
 *   se había devuelto (credito_devuelto), como ya hacía _cancelar_pedido_interno.
 * - Un vencido cuyo cupón ya volvió no se reactiva con un pago tardío.
 *
 * Los cupones salen de una base de 3 usos (salvo el caso 1, de 0 → 1): así un
 * uso regresado dos veces se ve, en vez de quedar tapado por greatest(0, …).
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  admin,
  crearAdmin,
  crearUsuario,
  type UsuarioPrueba,
} from "../helpers/clientes";
import {
  CAUSA_PRUEBA,
  darSaldo,
  datos,
  idDeDevolucion,
  entregar,
  enviar,
  pagar,
  pedidoDe,
  pedir,
  sql,
} from "../helpers/compensaciones";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import type { Client } from "pg";
import {
  comoPostgres,
  comoUsuario,
  enTransaccion,
  errorSql,
} from "../helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const DB = admin();
const BASE = 3;

let nCupon = 0;

/** Cupón de $50 con la MARCA y `usos` ya gastados. */
async function crearCupon(usos: number): Promise<{ id: string; codigo: string }> {
  const codigo = `${MARCA}-dev${nCupon++}`;
  const { data, error } = await DB.from("cupones")
    .insert({
      codigo,
      tipo: "monto",
      valor: 50,
      activo: true,
      minimo_compra: 0,
      usos_maximos: null,
      usos_actuales: usos,
      expira_en: null,
    })
    .select("id, codigo")
    .single();
  expect(error, error?.message).toBeNull();
  return data as { id: string; codigo: string };
}

async function usosDe(cuponId: string): Promise<number> {
  const [r] = await sql<{ usos: number }>(
    "select usos_actuales as usos from public.cupones where id = $1",
    [cuponId],
  );
  return r.usos;
}

/**
 * Clienta con $100 de saldo y un pedido de $300 con el cupón (− 50) y envío
 * (+ 200) por transferencia: usa los 100 de saldo y quedan 350 por pagar.
 */
async function pedidoConSaldoYCupon(base: number) {
  const clienta = await crearUsuario();
  await darSaldo(clienta.clienteId!, 100);
  const cupon = await crearCupon(base);
  const p = await pedir([{ precio: 300 }], {
    clienta,
    usarSaldo: true,
    cupon: cupon.codigo,
  });
  const [s] = await sql<{ saldo: string }>(
    "select saldo_aplicado::text as saldo from public.pedidos where id = $1",
    [p.id],
  );
  expect(s.saldo).toBe("100.00");
  return { clienta, cupon, p };
}

/**
 * Dentro de `c`: vence el pago hace 1 h y corre liberar_reservas_vencidas().
 * Va en una transacción que se deshace porque el proceso es global: cometido,
 * cancelaría también pedidos vencidos de otras suites que corren en paralelo.
 */
async function vencerYLiberar(c: Client, pagoId: string): Promise<void> {
  await c.query("update public.pagos set vence_en = now() - interval '1 hour' where id = $1", [
    pagoId,
  ]);
  await c.query("select public.liberar_reservas_vencidas()");
}

/** Dentro de `c`: estado del pedido, su bandera y los usos del cupón. */
async function leer(c: Client, pedidoId: string, cuponId: string) {
  const { rows } = await c.query(
    `select p.estado::text as estado, p.credito_devuelto,
            (select usos_actuales from public.cupones where id = $2) as usos
       from public.pedidos p where p.id = $1`,
    [pedidoId, cuponId],
  );
  return rows[0] as { estado: string; credito_devuelto: boolean; usos: number };
}

/** Compensación viva que ya usa 50 del saldo del pedido (Ks = 50). */
const SQL_KS = `select public._crear_compensacion($1::uuid, 'proveedor', array['credito'], 0, 50,
                  null::uuid, null::uuid[], 'esperando_eleccion', 'Ks de prueba (T5)')`;

describe.skipIf(!HAY_DB)("T5 · cupón: la devolución del uso", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  }, 120_000);

  afterAll(async () => {
    // Primero los pedidos (pedidos.cupon_id es SET NULL); los cupones no los
    // conoce la limpieza genérica.
    await limpiarTodo();
    await DB.from("cupones").delete().like("codigo", `${MARCA}-%`);
  }, 120_000);

  it("1 · vence el pago: el uso vuelve (0 → 1 → 0) y credito_devuelto queda en true", async () => {
    const cupon = await crearCupon(0);
    const p = await pedir([{ precio: 300 }], { cupon: cupon.codigo });
    expect(await usosDe(cupon.id)).toBe(1);

    const fila = await enTransaccion(async (c) => {
      await vencerYLiberar(c, p.pagoId);
      return leer(c, p.id, cupon.id);
    });

    expect(fila).toEqual({ estado: "cancelado", credito_devuelto: true, usos: 0 });
  });

  it("2 · la clienta cancela sin pagar (cancelar_por_clienta): el uso vuelve", async () => {
    const clienta = await crearUsuario();
    const cupon = await crearCupon(BASE);
    const p = await pedir([{ precio: 300 }], { clienta, cupon: cupon.codigo });
    expect(await usosDe(cupon.id)).toBe(BASE + 1);

    datos(
      await DB.rpc("cancelar_por_clienta", {
        p_numero: p.numero,
        p_token: null,
        p_auth_uid: clienta.userId,
        p_codigo: null,
        p_item_ids: null,
      }),
    );

    expect((await pedidoDe(p.id)).estado).toBe("cancelado");
    expect(await usosDe(cupon.id)).toBe(BASE);
  });

  it("3 · el panel cancela (cancelar_pedido_panel con la sesión de la jefa): el uso vuelve", async () => {
    const cupon = await crearCupon(BASE);
    const p = await pedir([{ precio: 300 }], { cupon: cupon.codigo });
    expect(await usosDe(cupon.id)).toBe(BASE + 1);

    const r = await jefa.sb.rpc("cancelar_pedido_panel", {
      p_pedido_id: p.id,
      p_motivo: CAUSA_PRUEBA,
    });
    expect(r.error, r.error?.message).toBeNull();

    expect((await pedidoDe(p.id)).estado).toBe("cancelado");
    expect(await usosDe(cupon.id)).toBe(BASE);
  });

  it("4 · _cancelar_pedido_interno con una compensación viva (Ks > 0): el uso baja exactamente 1", async () => {
    const { cupon, p } = await pedidoConSaldoYCupon(BASE);
    expect(await usosDe(cupon.id)).toBe(BASE + 1);
    await sql(SQL_KS, [p.id]);

    await sql(
      "select public._cancelar_pedido_interno($1, 'clienta', 'La clienta canceló su compra')",
      [p.id],
    );

    expect(await pedidoDe(p.id)).toMatchObject({
      estado: "cancelado",
      credito_devuelto: true,
    });
    expect(await usosDe(cupon.id)).toBe(BASE);
  });

  it("5 · devolución total después de entregar (marcar_devolucion_recibida): el uso NO vuelve (D1)", async () => {
    const cupon = await crearCupon(BASE);
    const p = await pedir([{ precio: 300 }], { cupon: cupon.codigo });
    await pagar(jefa, p.pagoId);
    await enviar(p.id);
    await entregar(p.id);
    expect(await usosDe(cupon.id)).toBe(BASE + 1);

    const devolucion = idDeDevolucion(
      await jefa.sb.rpc("registrar_devolucion_panel", {
        p_pedido_id: p.id,
        p_tipo: "revocacion",
        p_origen: "whatsapp",
        p_avisado_en: new Date(Date.now() - 30 * 60_000).toISOString(),
        p_item_ids: null,
        p_nota: "Quiere devolverlo (prueba T5)",
      }),
    );
    const r = datos<{ ok: boolean; total: boolean }>(
      await jefa.sb.rpc("marcar_devolucion_recibida", {
        p_devolucion_id: devolucion,
        p_nota: "Llegó sin usar y en su caja",
        p_punto_entrega: null,
      }),
    );

    expect(r).toMatchObject({ ok: true, total: true });
    expect(await pedidoDe(p.id)).toMatchObject({
      estado: "cancelado",
      credito_devuelto: true,
    });
    expect(await usosDe(cupon.id)).toBe(BASE + 1);
  });

  it("6 · _caida_total con credito_devuelto ya en true y Ks > 0: no regresa el uso (ni el saldo) otra vez", async () => {
    const { cupon, p } = await pedidoConSaldoYCupon(BASE);
    await sql(SQL_KS, [p.id]);

    const fila = await enTransaccion(async (c) => {
      // Como si el crédito ya se hubiera devuelto por otro camino.
      await c.query(
        "update public.pedidos set credito_devuelto = true where id = $1",
        [p.id],
      );
      // _caida_total llama a cancelar_pedido, que exige la sesión del panel.
      await c.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: jefa.userId, role: "authenticated" }),
      ]);
      await c.query(
        "select public._caida_total($1::uuid, 'panel', 'El proveedor no surtió')",
        [p.id],
      );
      const { rows } = await c.query(
        `select p.estado::text as estado,
                (select usos_actuales from public.cupones where id = $2) as usos,
                (select count(*)::int from public.saldos_a_favor s
                  where s.pedido_origen_id = p.id and s.origen = 'otro'
                    and not exists (select 1 from public.compensaciones k where k.saldo_id = s.id)) as repuestos
           from public.pedidos p where p.id = $1`,
        [p.id, cupon.id],
      );
      return rows[0];
    });

    expect(fila).toEqual({ estado: "cancelado", usos: BASE + 1, repuestos: 0 });
  });

  it("7 · un vencido cuyo cupón ya volvió no se reactiva con un pago tardío (NO_REACTIVABLE)", async () => {
    const cupon = await crearCupon(BASE);
    const p = await pedir([{ precio: 300 }], { cupon: cupon.codigo });

    const { antes, error, despues } = await enTransaccion(async (c) => {
      await vencerYLiberar(c, p.pagoId);
      const antes = await leer(c, p.id, cupon.id);
      // El comprobante tardío, ya con el pedido cancelado (como conComprobante).
      const { rows } = await c.query(
        `insert into public.comprobantes (pago_id, archivo_url, origen, nota)
         values ($1, $2, 'panel', 'Comprobante tardío (prueba T5)') returning id`,
        [p.pagoId, `${MARCA}/panel/${p.pagoId}-t5.png`],
      );
      // La jefa lo aprueba desde el panel.
      await comoUsuario(c, jefa.userId);
      const error = await errorSql(
        c,
        `select public.aprobar_revision($1::uuid, array[$2::uuid],
                (select monto from public.pagos where id = $1), $3, 'surtir', null)`,
        [p.pagoId, rows[0].id, `${MARCA}-ref-t5`],
      );
      await comoPostgres(c);
      return { antes, error, despues: await leer(c, p.id, cupon.id) };
    });

    expect(antes).toEqual({ estado: "cancelado", credito_devuelto: true, usos: BASE });
    expect(error ?? "").toContain("NO_REACTIVABLE");
    expect(despues).toEqual(antes);
  });
});
