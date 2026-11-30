/**
 * Fase 3c · Enlace privado del pedido (0036 §C).
 *
 * abrir_acceso, registrar_acceso_aviso, revocar_acceso, rotar_accesos y
 * reenviar_enlace_vencido. Son de servidor: se llaman con service role, como lo
 * hará la tienda web. Con `pedido_confiable.activo = false` los avisos se
 * encolan ya descartados («inactivo»), pero la fila existe y se puede contar.
 * Se SALTA sin Supabase local.
 */
import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, anonimo } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import {
  consultaPg,
  pedidoConToken,
  rpcServidor,
  tiposDeAviso,
  tokenDe,
} from "../helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const DB = admin();
const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

async function abrir(token: string) {
  return rpcServidor<{ numero: string; expira_en: string } | null>(
    "abrir_acceso",
    { p_token: token },
  );
}

async function accesoCheckout(pedidoId: string) {
  const { data, error } = await DB.from("pedido_accesos")
    .select("id, ultimo_uso_en, revocado_en, expira_en")
    .eq("pedido_id", pedidoId)
    .eq("origen", "checkout")
    .single();
  expect(error, error?.message).toBeNull();
  return data as {
    id: string;
    ultimo_uso_en: string | null;
    revocado_en: string | null;
    expira_en: string;
  };
}

describe.skipIf(!HAY_DB)("Enlace privado del pedido (0036 §C)", () => {
  beforeAll(async () => {
    await asegurarConfig();
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("abrir_acceso con un token vigente devuelve el número y vence a los 30 días", async () => {
    const p = await pedidoConToken();
    const r = await abrir(p.token);
    expect(r?.numero).toBe(p.numero);
    const dias = (Date.parse(r!.expira_en) - Date.now()) / 86_400_000;
    expect(dias).toBeGreaterThan(29.9);
    expect(dias).toBeLessThanOrEqual(30.01);
  }, 60_000);

  it("abrir_acceso actualiza ultimo_uso_en como mucho cada 10 minutos", async () => {
    const p = await pedidoConToken();
    const acc = await accesoCheckout(p.id);

    const hace5 = hace(5);
    await DB.from("pedido_accesos").update({ ultimo_uso_en: hace5 }).eq("id", acc.id);
    await abrir(p.token);
    expect(Date.parse((await accesoCheckout(p.id)).ultimo_uso_en!)).toBe(Date.parse(hace5));

    await DB.from("pedido_accesos").update({ ultimo_uso_en: hace(11) }).eq("id", acc.id);
    await abrir(p.token);
    expect(Date.parse((await accesoCheckout(p.id)).ultimo_uso_en!)).toBeGreaterThan(
      Date.now() - 60_000,
    );
  }, 60_000);

  it("abrir_acceso devuelve null con un token vencido, revocado, inventado o vacío", async () => {
    const vencido = await pedidoConToken();
    await DB.from("pedido_accesos").update({ expira_en: hace(1) }).eq("pedido_id", vencido.id);
    expect(await abrir(vencido.token)).toBeNull();

    const revocado = await pedidoConToken();
    await DB.from("pedido_accesos").update({ revocado_en: hace(1) }).eq("pedido_id", revocado.id);
    expect(await abrir(revocado.token)).toBeNull();

    expect(await abrir(`skp_${randomBytes(32).toString("base64url")}`)).toBeNull();
    expect(await abrir("")).toBeNull();
    expect(await abrir("no-es-token")).toBeNull();
  }, 60_000);

  it("anon no puede llamar abrir_acceso", async () => {
    const p = await pedidoConToken();
    const r = await anonimo().rpc("abrir_acceso", { p_token: p.token });
    expect(r.error?.message ?? "").toMatch(/permission denied/i);
  }, 60_000);

  it("registrar_acceso_aviso guarda el hash del token del correo una sola vez por aviso", async () => {
    const p = await pedidoConToken();
    const { data: av, error } = await DB.from("avisos")
      .select("id")
      .eq("pedido_id", p.id)
      .eq("tipo", "pedido_recibido")
      .single();
    expect(error, error?.message).toBeNull();

    const token = `skp_${randomBytes(32).toString("base64url")}`;
    const hash = `\\x${createHash("sha256").update(token).digest("hex")}`;
    const r1 = await rpcServidor<{ ok: boolean; nuevo: boolean; expira_en: string }>(
      "registrar_acceso_aviso",
      { p_aviso_id: av!.id, p_token_hash: hash },
    );
    const r2 = await rpcServidor<{ ok: boolean; nuevo: boolean; expira_en: string }>(
      "registrar_acceso_aviso",
      { p_aviso_id: av!.id, p_token_hash: hash },
    );
    expect(r1).toMatchObject({ ok: true, nuevo: true });
    expect(r2).toMatchObject({ ok: true, nuevo: false, expira_en: r1.expira_en });
    expect((await abrir(token))?.numero).toBe(p.numero);

    const { count } = await DB.from("pedido_accesos")
      .select("id", { count: "exact", head: true })
      .eq("aviso_id", av!.id);
    expect(count).toBe(1);
  }, 60_000);

  it("registrar_acceso_aviso rechaza un aviso de la tienda y uno de correo_corregido", async () => {
    const p = await pedidoConToken();
    const { data: av } = await DB.from("avisos")
      .select("id")
      .eq("pedido_id", p.id)
      .eq("tipo", "tienda_pedido_nuevo")
      .single();
    const hash = `\\x${createHash("sha256").update("skp_x").digest("hex")}`;
    expect(
      await rpcServidor("registrar_acceso_aviso", { p_aviso_id: av!.id, p_token_hash: hash }),
    ).toEqual({ ok: false, error: "SIN_ACCESO" });

    // El aviso al correo anterior nunca debe dar acceso al pedido.
    const [cc] = await consultaPg<{ id: string }>(
      "select public._aviso_seguridad($1, 'correo_corregido') as id",
      [p.id],
    );
    expect(
      await rpcServidor("registrar_acceso_aviso", { p_aviso_id: cc.id, p_token_hash: hash }),
    ).toEqual({ ok: false, error: "SIN_ACCESO" });
  }, 60_000);

  it("revocar_acceso cierra solo ese enlace", async () => {
    const p = await pedidoConToken();
    const otro = await tokenDe(p.id);
    await rpcServidor("revocar_acceso", { p_token: p.token });
    expect(await abrir(p.token)).toBeNull();
    expect((await abrir(otro))?.numero).toBe(p.numero);
  }, 60_000);

  it("tiposDeAviso ve los avisos que encola crear_pedido", async () => {
    const p = await pedidoConToken();
    expect(await tiposDeAviso(p.id)).toContain("pedido_recibido");
  }, 60_000);
});
