/**
 * 3a · Token del enlace privado, _acceso_pedido y la bandeja de avisos
 * (spec pedido confiable §3.1, §4 y §7 «Corte de activación»; mapa §3.2).
 * Se SALTA sin Supabase local.
 */
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import {
  consultaPg,
  crearPedidoPrueba,
  enTransaccion,
  type PedidoPrueba,
} from "../helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

describe.skipIf(!HAY_DB)("3a · acceso al pedido y bandeja de avisos", () => {
  let clienta: UsuarioPrueba;
  let otra: UsuarioPrueba;
  let suyo: PedidoPrueba;
  let ajeno: PedidoPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    clienta = await crearUsuario();
    otra = await crearUsuario();
    suyo = await crearPedidoPrueba({ cliente: clienta });
    ajeno = await crearPedidoPrueba();
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("_hash es sha256 y _nuevo_token es skp_ + 43 caracteres base64url", async () => {
    const [r] = await consultaPg<{ h: Buffer; t1: string; t2: string }>(
      "select public._hash('abc') as h, public._nuevo_token() as t1, public._nuevo_token() as t2",
    );
    expect(r.h.toString("hex")).toBe(createHash("sha256").update("abc").digest("hex"));
    expect(r.t1).toMatch(/^skp_[A-Za-z0-9_-]{43}$/);
    expect(r.t1).not.toBe(r.t2);
  });

  it("_emitir_acceso guarda solo el hash, con el plazo de enlace_dias", async () => {
    await enTransaccion(async (c) => {
      const { rows } = await c.query("select public._emitir_acceso($1, 'checkout') as token", [suyo.id]);
      const token = rows[0].token as string;
      const fila = await c.query(
        `select origen, token_hash = public._hash($2) as mismo_hash,
                extract(epoch from (expira_en - now())) / 86400 as dias
           from public.pedido_accesos where pedido_id = $1 and token_hash = public._hash($2)`,
        [suyo.id, token],
      );
      expect(fila.rows).toHaveLength(1);
      expect(fila.rows[0].origen).toBe("checkout");
      expect(fila.rows[0].mismo_hash).toBe(true);
      expect(Number(fila.rows[0].dias)).toBeCloseTo(30, 3);
    });
  });

  it("_acceso_pedido acepta el número en sus formatos y solo con un token vivo de ese pedido", async () => {
    await enTransaccion(async (c) => {
      const t = (await c.query("select public._emitir_acceso($1, 'correo') as t", [suyo.id])).rows[0].t as string;
      const tAjeno = (await c.query("select public._emitir_acceso($1, 'correo') as t", [ajeno.id])).rows[0]
        .t as string;
      const acceso = async (numero: string, token: string | null, uid: string | null) =>
        (await c.query("select * from public._acceso_pedido($1, $2, $3)", [numero, token, uid])).rows;
      const digitos = suyo.numero.replace(/\D/g, "").replace(/^0+/, "");

      for (const n of [suyo.numero, suyo.numero.toLowerCase(), digitos, `#${digitos}`, ` ${suyo.numero} `]) {
        const r = await acceso(n, t, null);
        expect(r, n).toHaveLength(1);
        expect(r[0]).toMatchObject({ pedido_id: suyo.id, por_sesion: false });
        expect(r[0].acceso_id).toBeTruthy();
      }
      expect(await acceso(suyo.numero, "skp_no_existe", null)).toEqual([]);
      expect(await acceso(suyo.numero, tAjeno, null), "token de otro pedido").toEqual([]);
      expect(await acceso("", t, null)).toEqual([]);
      expect(await acceso("SK-99999999", t, null)).toEqual([]);

      await c.query("update public.pedido_accesos set expira_en = now() - interval '1 second' where pedido_id = $1", [
        suyo.id,
      ]);
      expect(await acceso(suyo.numero, t, null), "vencido").toEqual([]);
      await c.query(
        "update public.pedido_accesos set expira_en = now() + interval '1 day', revocado_en = now() where pedido_id = $1",
        [suyo.id],
      );
      expect(await acceso(suyo.numero, t, null), "revocado").toEqual([]);

      const ultimoUso = await c.query(
        "select count(*)::int as n from public.pedido_accesos where pedido_id = $1 and ultimo_uso_en is not null",
        [suyo.id],
      );
      expect(ultimoUso.rows[0].n, "_acceso_pedido no escribe").toBe(0);
    });
  });

  it("_acceso_pedido por sesión: solo la dueña del pedido", async () => {
    const propia = await consultaPg("select * from public._acceso_pedido($1, null, $2)", [suyo.numero, clienta.userId]);
    expect(propia).toEqual([{ pedido_id: suyo.id, acceso_id: null, por_sesion: true }]);
    expect(await consultaPg("select * from public._acceso_pedido($1, null, $2)", [suyo.numero, otra.userId])).toEqual(
      [],
    );
    expect(
      await consultaPg("select * from public._acceso_pedido($1, null, $2)", [ajeno.numero, clienta.userId]),
      "pedido de invitada",
    ).toEqual([]);
  });

  it("_encolar_aviso: con la tienda apagada nace descartado ('inactivo'), salvo 'prueba'", async () => {
    await enTransaccion(async (c) => {
      const caduca = new Date(Date.now() + 86_400_000).toISOString();
      const clave = `${MARCA}-aviso-${suyo.id}`;
      const id1 = (
        await c.query("select public._encolar_aviso($1, 'comprobante_recibido', 'clienta', '{}', $2, $3) as id", [
          suyo.id,
          clave,
          caduca,
        ])
      ).rows[0].id;
      const id2 = (
        await c.query("select public._encolar_aviso($1, 'comprobante_recibido', 'clienta', '{}', $2, $3) as id", [
          suyo.id,
          clave,
          caduca,
        ])
      ).rows[0].id;
      expect(id2, "idempotente por clave").toBe(id1);
      await c.query("select public._encolar_aviso(null, 'prueba', 'tienda', '{}', $1, $2)", [
        `${MARCA}-prueba-${suyo.id}`,
        caduca,
      ]);
      const { rows } = await c.query(
        `select tipo, descartado_en is not null as descartado, ultimo_error
           from public.avisos where clave_idem in ($1, $2) order by id`,
        [clave, `${MARCA}-prueba-${suyo.id}`],
      );
      expect(rows).toEqual([
        { tipo: "comprobante_recibido", descartado: true, ultimo_error: "inactivo" },
        { tipo: "prueba", descartado: false, ultimo_error: null },
      ]);
    });
  });

  it("_encolar_aviso: con la tienda encendida queda pendiente y respeta enviar_desde", async () => {
    await enTransaccion(async (c) => {
      await c.query(
        "update public.configuracion set valor = jsonb_set(valor, '{activo}', 'true') where clave = 'pedido_confiable'",
      );
      const desde = new Date(Date.now() + 3_600_000).toISOString();
      await c.query("select public._encolar_aviso($1, 'recordatorio_pago', 'clienta', $2, $3, $4, $5)", [
        suyo.id,
        JSON.stringify({ pago_id: suyo.pagoId }),
        `${MARCA}-rec-${suyo.id}`,
        new Date(Date.now() + 86_400_000).toISOString(),
        desde,
      ]);
      const { rows } = await c.query(
        "select descartado_en, ultimo_error, enviar_desde, datos from public.avisos where clave_idem = $1",
        [`${MARCA}-rec-${suyo.id}`],
      );
      expect(rows[0].descartado_en).toBeNull();
      expect(rows[0].ultimo_error).toBeNull();
      expect(new Date(rows[0].enviar_desde).toISOString()).toBe(desde);
      expect(rows[0].datos).toEqual({ pago_id: suyo.pagoId });
    });
  });
});
