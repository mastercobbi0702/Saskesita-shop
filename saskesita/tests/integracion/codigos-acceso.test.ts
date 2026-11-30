/**
 * Fase 3c · Recuperar el enlace con número + correo + código (0036 §C).
 *
 * solicitar_codigo genera 6 dígitos (topes 3 por hora y 10 al día por pedido,
 * caduca a los 15 min, invalida los anteriores); canjear_codigo da una sola
 * respuesta de error, también al 5.º fallo, y al acertar emite un enlace nuevo
 * sin revocar los demás. Se SALTA sin Supabase local.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, anonimo } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import {
  pedidoConToken,
  rpcServidor,
  tiposDeAviso,
} from "../helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const DB = admin();
const INVALIDO = { ok: false, error: "CODIGO_INVALIDO" };

interface Solicitud {
  enviar: boolean;
  para?: string;
  codigo?: string;
  codigo_id?: string;
}

const solicitar = (numero: string, email: string) =>
  rpcServidor<Solicitud>("solicitar_codigo", { p_numero: numero, p_email: email });
const canjear = (numero: string, codigo: string) =>
  rpcServidor<Record<string, unknown>>("canjear_codigo", { p_numero: numero, p_codigo: codigo });
const otroCodigo = (c: string) => String((Number(c) + 1) % 1_000_000).padStart(6, "0");

describe.skipIf(!HAY_DB)("Códigos de recuperación (0036 §C)", () => {
  beforeAll(async () => {
    await asegurarConfig();
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("con número y correo correctos da 6 dígitos para el correo del pedido", async () => {
    const p = await pedidoConToken();
    const s = await solicitar(p.numero, p.email);
    expect(s.enviar).toBe(true);
    expect(s.para).toBe(p.email);
    expect(s.codigo).toMatch(/^\d{6}$/);
    expect(s.codigo_id).toMatch(/^[0-9a-f-]{36}$/);
  }, 60_000);

  it("acepta 2008, #2008 y sk-02008 con el correo en mayúsculas; la 4.ª en una hora ya no se envía", async () => {
    const p = await pedidoConToken();
    const digitos = p.numero.replace(/^SK-0*/, "");
    const correo = `  ${p.email.toUpperCase()} `;
    expect((await solicitar(digitos, correo)).enviar).toBe(true);
    expect((await solicitar(`#${digitos}`, correo)).enviar).toBe(true);
    expect((await solicitar(p.numero.toLowerCase(), correo)).enviar).toBe(true);
    expect(await solicitar(p.numero, p.email)).toEqual({ enviar: false });
  }, 60_000);

  it("con correo distinto o número inexistente no envía nada", async () => {
    const p = await pedidoConToken();
    expect(await solicitar(p.numero, "otra@saskesita.test")).toEqual({ enviar: false });
    expect(await solicitar("SK-99999999", p.email)).toEqual({ enviar: false });
  }, 60_000);

  it("con 10 códigos en el día ya no envía", async () => {
    const p = await pedidoConToken();
    const hace2h = new Date(Date.now() - 2 * 3600_000).toISOString();
    const { error } = await DB.from("codigos_acceso").insert(
      Array.from({ length: 10 }, () => ({
        id: randomUUID(),
        pedido_id: p.id,
        proposito: "recuperar_enlace",
        codigo_hash: "\\x00",
        creado_en: hace2h,
        expira_en: hace2h,
      })),
    );
    expect(error, error?.message).toBeNull();
    expect(await solicitar(p.numero, p.email)).toEqual({ enviar: false });
  }, 60_000);

  it("canjear con el código correcto da un enlace que abre el pedido, avisa y no revoca los demás", async () => {
    const p = await pedidoConToken();
    const s = await solicitar(p.numero, p.email);
    const r = (await canjear(p.numero, s.codigo!)) as {
      ok: boolean;
      token: string;
      numero: string;
      expira_en: string;
    };
    expect(r.ok).toBe(true);
    expect(r.numero).toBe(p.numero);
    expect(r.token).toMatch(/^skp_/);
    expect(
      (await rpcServidor<{ numero: string }>("abrir_acceso", { p_token: r.token })).numero,
    ).toBe(p.numero);
    expect(
      (await rpcServidor<{ numero: string }>("abrir_acceso", { p_token: p.token })).numero,
    ).toBe(p.numero);
    expect(await tiposDeAviso(p.id)).toContain("acceso_recuperado");
    expect(await canjear(p.numero, s.codigo!), "un solo uso").toEqual(INVALIDO);
  }, 60_000);

  it("un código nuevo invalida el anterior", async () => {
    const p = await pedidoConToken();
    const s1 = await solicitar(p.numero, p.email);
    const s2 = await solicitar(p.numero, p.email);
    if (s1.codigo !== s2.codigo) {
      expect(await canjear(p.numero, s1.codigo!)).toEqual(INVALIDO);
    }
    expect(await canjear(p.numero, s2.codigo!)).toMatchObject({ ok: true });
  }, 60_000);

  it("después de 5 fallos ni el código correcto sirve, y la respuesta es siempre la misma", async () => {
    const p = await pedidoConToken();
    const s = await solicitar(p.numero, p.email);
    for (let i = 0; i < 5; i++) {
      expect(await canjear(p.numero, otroCodigo(s.codigo!))).toEqual(INVALIDO);
    }
    expect(await canjear(p.numero, s.codigo!)).toEqual(INVALIDO);
  }, 60_000);

  it("vencido, sin solicitud previa o con formato raro → CODIGO_INVALIDO", async () => {
    const p = await pedidoConToken();
    expect(await canjear(p.numero, "123456"), "sin solicitud").toEqual(INVALIDO);
    expect(await canjear(p.numero, "abc"), "formato").toEqual(INVALIDO);
    expect(await canjear("SK-99999999", "123456"), "número inexistente").toEqual(INVALIDO);

    const s = await solicitar(p.numero, p.email);
    await DB.from("codigos_acceso")
      .update({ expira_en: new Date(Date.now() - 60_000).toISOString() })
      .eq("id", s.codigo_id!);
    expect(await canjear(p.numero, s.codigo!), "vencido").toEqual(INVALIDO);
  }, 60_000);

  it("marcar_envio_codigo registra el envío fallido y lo limpia si después sale bien", async () => {
    const p = await pedidoConToken();
    const s = await solicitar(p.numero, p.email);
    await rpcServidor("marcar_envio_codigo", { p_codigo_id: s.codigo_id, p_ok: false });
    let { data } = await DB.from("codigos_acceso")
      .select("envio_fallido_en")
      .eq("id", s.codigo_id!)
      .single();
    expect(data?.envio_fallido_en).not.toBeNull();
    await rpcServidor("marcar_envio_codigo", { p_codigo_id: s.codigo_id, p_ok: true });
    ({ data } = await DB.from("codigos_acceso")
      .select("envio_fallido_en")
      .eq("id", s.codigo_id!)
      .single());
    expect(data?.envio_fallido_en).toBeNull();
  }, 60_000);

  it("anon no puede pedir ni canjear códigos", async () => {
    const r1 = await anonimo().rpc("solicitar_codigo", { p_numero: "1", p_email: "a@b.mx" });
    const r2 = await anonimo().rpc("canjear_codigo", { p_numero: "1", p_codigo: "123456" });
    expect(r1.error?.message ?? "").toMatch(/permission denied/i);
    expect(r2.error?.message ?? "").toMatch(/permission denied/i);
  }, 60_000);
});
