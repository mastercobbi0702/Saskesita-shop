/**
 * 3e · Invitada que crea cuenta: reclama su saldo a favor con sesión + código
 * al correo del pedido (§9.6, caso borde 21).
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";
import {
  codigoCancelacion,
  codigoDe,
  compensacionesDe,
  datos,
  pagar,
  pedir,
  sql,
  tiposDeAviso,
  type Comp,
  type PedidoPrueba,
} from "../helpers/compensaciones";

const HAY_DB = credencialesPresentes();
const DB = admin();

describe.skipIf(!HAY_DB)("reclamar_credito_pendiente (0036 §E9)", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  /** Invitada que canceló y eligió saldo a favor: queda credito_pendiente_cuenta. */
  async function pendiente(): Promise<{ p: PedidoPrueba; c: Comp }> {
    const p = await pedir([{ precio: 400 }]);
    await pagar(jefa, p.pagoId);
    const { codigo } = await codigoCancelacion(p);
    datos(await DB.rpc("cancelar_por_clienta", {
      p_numero: p.numero, p_token: p.token, p_auth_uid: null, p_codigo: codigo, p_item_ids: null,
    }));
    const [c] = await compensacionesDe(p.id);
    const k = datos<{ codigo: string }>(await DB.rpc("solicitar_codigo_confirmacion", {
      p_numero: p.numero, p_token: p.token, p_auth_uid: null, p_compensacion_id: c.id, p_opcion: "credito", p_clabe: null,
    }));
    datos(await DB.rpc("elegir_compensacion", {
      p_numero: p.numero, p_token: p.token, p_auth_uid: null, p_compensacion_id: c.id, p_opcion: "credito",
      p_codigo: k.codigo, p_clabe: null, p_titular: null, p_banco: null,
    }));
    const [d] = await compensacionesDe(p.id);
    expect(d.estado).toBe("credito_pendiente_cuenta");
    return { p, c: d };
  }

  async function codigoReclamo(p: PedidoPrueba, c: Comp, u: UsuarioPrueba): Promise<string> {
    return datos<{ codigo: string }>(await DB.rpc("solicitar_codigo_confirmacion", {
      p_numero: p.numero, p_token: p.token, p_auth_uid: u.userId, p_compensacion_id: c.id,
      p_opcion: "credito", p_clabe: null,
    })).codigo;
  }

  const reclamar = (u: { userId: string }, c: Comp, codigo: string | null) =>
    DB.rpc("reclamar_credito_pendiente", { p_auth_uid: u.userId, p_compensacion_id: c.id, p_codigo: codigo });

  it("con sesión y código: el saldo a favor queda a su nombre, con vencimiento a 1 año", async () => {
    const { p, c } = await pendiente();
    const u = await crearUsuario();
    const codigo = await codigoReclamo(p, c, u);

    const r = datos<{ ok: boolean; saldo_id: string; monto: number }>(await reclamar(u, c, codigo));

    expect(r.ok).toBe(true);
    expect(Number(r.monto)).toBe(c.monto_credito ?? c.monto_de_pago);
    const [s] = await sql<{ cliente_id: string; vence: boolean }>(
      "select cliente_id, expira_en is not null as vence from public.saldos_a_favor where id = $1",
      [r.saldo_id],
    );
    expect(s).toEqual({ cliente_id: u.clienteId, vence: true });
    const [d] = await compensacionesDe(p.id);
    expect(d).toMatchObject({ estado: "credito_emitido", saldo_id: r.saldo_id });
    expect(await tiposDeAviso(p.id)).toContain("credito_emitido");
  });

  it("sin código → CODIGO_INVALIDO; reclamar dos veces devuelve el mismo saldo", async () => {
    const { p, c } = await pendiente();
    const u = await crearUsuario();
    expect(codigoDe(await reclamar(u, c, null))).toBe("CODIGO_INVALIDO");
    const codigo = await codigoReclamo(p, c, u);
    const a = datos<{ saldo_id: string }>(await reclamar(u, c, codigo));
    const b = datos<{ ya_reclamado: boolean; saldo_id: string }>(await reclamar(u, c, codigo));
    expect(b).toMatchObject({ ya_reclamado: true, saldo_id: a.saldo_id });
  });

  it("el saldo de la regla «saldo a favor» (sin_caducidad) nunca vence (A.3, RL-18)", async () => {
    const { p, c } = await pendiente();
    await sql("update public.compensaciones set sin_caducidad = true where id = $1", [c.id]);
    const u = await crearUsuario();
    const r = datos<{ saldo_id: string }>(await reclamar(u, c, await codigoReclamo(p, c, u)));
    const [s] = await sql<{ expira_en: string | null }>(
      "select expira_en from public.saldos_a_favor where id = $1",
      [r.saldo_id],
    );
    expect(s.expira_en).toBeNull();
  });

  it("un uid sin cuenta de clienta → SIN_ACCESO; una compensación que no está pendiente → OPCION_NO_DISPONIBLE", async () => {
    const { c } = await pendiente();
    expect(codigoDe(await reclamar({ userId: "00000000-0000-0000-0000-000000000001" }, c, "123456"))).toBe("SIN_ACCESO");

    const p2 = await pedir([{ precio: 300 }]);
    await pagar(jefa, p2.pagoId);
    const { codigo } = await codigoCancelacion(p2);
    datos(await DB.rpc("cancelar_por_clienta", {
      p_numero: p2.numero, p_token: p2.token, p_auth_uid: null, p_codigo: codigo, p_item_ids: null,
    }));
    const [abierta] = await compensacionesDe(p2.id);
    const u = await crearUsuario();
    expect(codigoDe(await reclamar(u, abierta, "123456"))).toBe("OPCION_NO_DISPONIBLE");
  });

  // Residual 4 de 3c: el código malo responde {ok:false}, nunca raise, para que el contador se guarde.
  it("5 códigos malos por la RPC: ninguno es excepción y el 5.º invalida el código, aun el bueno", async () => {
    const { p, c } = await pendiente();
    const u = await crearUsuario();
    const bueno = await codigoReclamo(p, c, u);
    const malo = bueno === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) {
      const r = await reclamar(u, c, malo);
      expect(r.error, r.error?.message).toBeNull();
      expect(codigoDe(r)).toBe("CODIGO_INVALIDO");
    }
    expect(codigoDe(await reclamar(u, c, bueno))).toBe("CODIGO_INVALIDO");
    const [d] = await compensacionesDe(p.id);
    expect(d.estado).toBe("credito_pendiente_cuenta");
  });

  // Igual que _emitir_credito (con cuenta desde el principio): el origen sigue a la causa.
  it("el saldo reclamado de una compensación «no_liquidado» conserva su origen", async () => {
    const { p, c } = await pendiente();
    await sql("update public.compensaciones set causa = 'no_liquidado' where id = $1", [c.id]);
    const u = await crearUsuario();
    const r = datos<{ saldo_id: string }>(await reclamar(u, c, await codigoReclamo(p, c, u)));
    const [s] = await sql<{ origen: string }>("select origen::text from public.saldos_a_favor where id = $1", [r.saldo_id]);
    expect(s.origen).toBe("anticipo_no_liquidado");
  });
});
