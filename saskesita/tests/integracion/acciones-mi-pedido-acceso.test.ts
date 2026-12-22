/**
 * Fase 3g · enlace privado, códigos y recuperación desde la tienda web contra
 * la Supabase local (spec §4): la respuesta de la recuperación es siempre la
 * misma, el canje fija sk_token en la ruta del pedido, rotar y «Cerrar en este
 * dispositivo» revocan, y el enlace vencido se reenvía con la cookie corta.
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { estado, moduloResend, reiniciar, correrAfter, ultimoCodigo } from "../helpers/acciones-servidor";
import { credencialesPresentes } from "../helpers/entorno";
import { consultaPg, pedidoConToken, rpcServidor } from "../helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", async () => (await import("../helpers/acciones-servidor")).moduloHeaders);
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (await import("../helpers/acciones-servidor")).after,
}));
vi.mock("@/lib/supabase/admin", async () => (await import("../helpers/acciones-servidor")).moduloAdmin);
vi.mock("@/lib/auth/session", async () => (await import("../helpers/acciones-servidor")).moduloSesion);
vi.mock("@/lib/avisos/procesar", async () => (await import("../helpers/acciones-servidor")).moduloProcesar);
vi.mock("@/lib/correo/resend", async () => (await import("../helpers/acciones-servidor")).moduloResend);

import {
  canjearCodigoAction, olvidarDispositivoAction, reenviarEnlaceVencidoAction,
  rotarEnlaceAction, solicitarCodigoAction,
} from "@/lib/datos/acciones-mi-pedido";

const MISMA_RESPUESTA = "Si los datos coinciden, te enviamos un código a tu correo.";
const abre = (token: string) => rpcServidor<unknown>("abrir_acceso", { p_token: token });

describe.skipIf(!credencialesPresentes())("enlace y recuperación (3g)", () => {
  beforeAll(async () => {
    await asegurarConfig();
  });
  afterAll(async () => {
    await limpiarTodo();
  });
  beforeEach(() => reiniciar());

  it("la respuesta es la misma con o sin coincidencia y el código va solo al correo del pedido", async () => {
    const p = await pedidoConToken();
    expect(await solicitarCodigoAction(p.numero, "nadie@ejemplo.test")).toEqual({ ok: true, mensaje: MISMA_RESPUESTA });
    await correrAfter();
    expect(estado.correos).toHaveLength(0);

    expect(await solicitarCodigoAction(p.numero.replace("SK-", "#"), ` ${p.email.toUpperCase()} `)).toEqual({
      ok: true, mensaje: MISMA_RESPUESTA,
    });
    await correrAfter();
    expect(estado.correos).toHaveLength(1);
    expect(estado.correos[0].para).toBe(p.email);
    expect(ultimoCodigo()).toMatch(/^\d{6}$/);
  });

  it("si Resend falla, el código queda marcado como no enviado", async () => {
    const p = await pedidoConToken();
    const falla = vi.spyOn(moduloResend, "enviarCorreo").mockResolvedValueOnce({ ok: false, status: 500 });
    await solicitarCodigoAction(p.numero, p.email);
    await correrAfter();
    falla.mockRestore();
    const [c] = await consultaPg<{ envio_fallido_en: string | null }>(
      `select envio_fallido_en from public.codigos_acceso ca
         join public.pedidos pe on pe.id = ca.pedido_id where pe.numero = $1`,
      [p.numero],
    );
    expect(c.envio_fallido_en).not.toBeNull();
  });

  it("canjear el código fija sk_token en la ruta del pedido; un código malo no", async () => {
    const p = await pedidoConToken();
    await solicitarCodigoAction(p.numero, p.email);
    await correrAfter();
    expect(await canjearCodigoAction(p.numero, "000000")).toEqual({
      ok: false, error: "El código no es válido o ya venció.",
    });
    const r = await canjearCodigoAction(p.numero, ultimoCodigo());
    expect(r).toEqual({ ok: true, numero: p.numero });
    const g = estado.galletas.get("sk_token")!;
    expect(g.value).toMatch(/^skp_/);
    expect(g).toMatchObject({ httpOnly: true, sameSite: "lax", path: `/pedido/${p.numero}` });
    expect(g.maxAge).toBeGreaterThan(29 * 86400);
  });

  it("rotar revoca el enlace de este navegador y lo olvida", async () => {
    const p = await pedidoConToken();
    estado.galletas.set("sk_token", { value: p.token });
    expect(await rotarEnlaceAction(p.numero)).toEqual({ ok: true });
    expect(estado.galletas.has("sk_token")).toBe(false);
    expect(await abre(p.token)).toBeNull();
  });

  it("rotar sin acceso responde un mensaje claro, no el código de la BD", async () => {
    const p = await pedidoConToken();
    const r = await rotarEnlaceAction(p.numero);
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/^No pudimos abrir este pedido/) });
    expect(JSON.stringify(r)).not.toMatch(/SIN_ACCESO/);
    // B7-ter T2 ([14]): sin rotar, no hay «Listo» que dar.
    expect(estado.galletas.has("sk_enlace_nuevo")).toBe(false);
  });

  // B7-ter T2 ([14]): el «Listo» de /pedido/recuperar ya no se fía de `?motivo=nuevo`: lo dice un aviso
  // corto de un solo uso que solo deja una rotación que salió bien (el navegador lo borra al mostrarlo).
  it("rotar deja el aviso corto de un solo uso para /pedido/recuperar, con el número del pedido", async () => {
    const p = await pedidoConToken();
    estado.galletas.set("sk_token", { value: p.token });
    expect(await rotarEnlaceAction(p.numero)).toEqual({ ok: true });
    const g = estado.galletas.get("sk_enlace_nuevo");
    expect(g).toMatchObject({ value: p.numero, httpOnly: false, sameSite: "lax", path: "/pedido/recuperar" });
    expect(g!.maxAge).toBeGreaterThan(0);
    expect(g!.maxAge).toBeLessThanOrEqual(300);
  });

  it("«Cerrar en este dispositivo» revoca el token en la BD", async () => {
    const p = await pedidoConToken();
    estado.galletas.set("sk_token", { value: p.token });
    expect(await olvidarDispositivoAction(p.numero)).toEqual({ ok: true });
    expect(estado.galletas.has("sk_token")).toBe(false);
    expect(await abre(p.token)).toBeNull();
  });

  it("el enlace vencido se reenvía con la cookie corta y la consume", async () => {
    expect(await reenviarEnlaceVencidoAction()).toEqual({
      ok: false, error: expect.stringMatching(/^No pudimos abrir este pedido/),
    });
    const p = await pedidoConToken();
    estado.galletas.set("sk_token", { value: p.token });
    await olvidarDispositivoAction(p.numero);
    estado.galletas.set("sk_token_viejo", { value: p.token, path: "/pedido/recuperar" });
    const r = await reenviarEnlaceVencidoAction();
    expect(r).toEqual({ ok: true, correo: expect.stringContaining("***@") });
    expect(estado.galletas.has("sk_token_viejo")).toBe(false);
  });

  it("pedir código: el 6.º en 15 minutos desde la misma IP se corta", async () => {
    const p = await pedidoConToken();
    for (let i = 0; i < 5; i++) await solicitarCodigoAction(p.numero, "nadie@ejemplo.test");
    expect(await solicitarCodigoAction(p.numero, p.email)).toEqual({
      ok: false, error: "Demasiados intentos. Espera unos minutos e inténtalo de nuevo.",
    });
  });
});
