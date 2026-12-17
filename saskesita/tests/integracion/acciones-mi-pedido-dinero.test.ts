/**
 * Fase 3g · acciones de dinero y cancelación de «Mi pedido» contra la Supabase
 * local (A.2, §9.6, A.1.1). La lógica la prueba 3e/3d en SQL; aquí se prueba el
 * cableado: el código llega al correo del pedido, por enlace se exige, con la
 * sesión de la dueña no, y los errores de negocio llegan como mensaje.
 * Se SALTA sin Supabase local.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { estado, reiniciar, correrAfter, ultimoCodigo } from "../helpers/acciones-servidor";
import { crearAdmin, crearUsuario } from "../helpers/clientes";
import { compensacionesDe, enviar, pagar, pedir } from "../helpers/compensaciones";
import { credencialesPresentes } from "../helpers/entorno";
import { consultaPg, pedidoConToken } from "../helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", async () => (await import("../helpers/acciones-servidor")).moduloHeaders);
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (await import("../helpers/acciones-servidor")).after,
}));
vi.mock("next/cache", async () => (await import("../helpers/acciones-servidor")).moduloCache);
vi.mock("@/lib/supabase/admin", async () => (await import("../helpers/acciones-servidor")).moduloAdmin);
vi.mock("@/lib/auth/session", async () => (await import("../helpers/acciones-servidor")).moduloSesion);
vi.mock("@/lib/avisos/procesar", async () => (await import("../helpers/acciones-servidor")).moduloProcesar);
vi.mock("@/lib/correo/resend", async () => (await import("../helpers/acciones-servidor")).moduloResend);

import {
  cancelarCompraAction, confirmarRecibidoAction, elegirCompensacionAction,
  pedirCodigoConfirmacionAction, pedirEnvioExistenciaAction, reclamarCreditoAction,
  solicitarCodigoCancelacionAction, solicitarDevolucionAction,
} from "@/lib/datos/acciones-mi-pedido";

const pedidoDe = async (id: string) =>
  (await consultaPg<{ estado: string; cancelado_origen: string | null }>(
    "select estado::text, cancelado_origen from public.pedidos where id = $1", [id],
  ))[0];

describe.skipIf(!credencialesPresentes())("acciones de dinero y cancelación (3g)", () => {
  beforeAll(async () => {
    await asegurarConfig();
  });
  afterAll(async () => {
    await limpiarTodo();
  });
  beforeEach(() => reiniciar());

  it("cancelar por enlace: sin código no; con el código del correo, sí", async () => {
    const p = await pedidoConToken();
    estado.galletas.set("sk_token", { value: p.token });
    expect(await cancelarCompraAction(p.numero, null, null)).toEqual({
      ok: false, error: "El código no es válido o ya venció.",
    });
    expect(estado.etiquetas).toEqual([]);
    expect(await solicitarCodigoCancelacionAction(p.numero)).toEqual({ ok: true });
    await correrAfter();
    expect(estado.correos.at(-1)?.para).toBe(p.email);
    const r = await cancelarCompraAction(p.numero, ultimoCodigo(), null);
    expect(r.ok).toBe(true);
    expect(await pedidoDe(p.id)).toEqual({ estado: "cancelado", cancelado_origen: "clienta" });
    // B2 T13: las piezas vuelven al inventario; la ficha se lee fresca ya.
    expect(estado.etiquetas).toEqual(["productos"]);
    await correrAfter();
    expect(estado.procesados.length).toBeGreaterThan(0);
  });

  it("cancelar con la sesión de la dueña del pedido no pide código", async () => {
    const u = await crearUsuario();
    const p = await pedidoConToken({ sb: u.sb });
    estado.usuarioId = u.userId;
    const r = await cancelarCompraAction(p.numero, null, null);
    // `total` es la bandera de la RPC (¿se canceló el pedido completo?), no un monto.
    expect(r).toEqual({ ok: true, total: true });
    expect((await pedidoDe(p.id)).estado).toBe("cancelado");
  });

  it("devolver o «Ya lo recibí» en un pedido sin enviar: error de negocio, no excepción", async () => {
    const p = await pedidoConToken();
    estado.galletas.set("sk_token", { value: p.token });
    expect(await confirmarRecibidoAction(p.numero)).toEqual({
      ok: false, error: "Este pedido ya no permite este cambio.",
    });
    const dev = await solicitarDevolucionAction(p.numero, "123456");
    expect(dev.ok).toBe(false);
  });

  it("envío de existencia en un pedido de contado: MIXTO_NO_ATRASADO", async () => {
    const p = await pedidoConToken();
    estado.galletas.set("sk_token", { value: p.token });
    expect(await pedirEnvioExistenciaAction(p.numero)).toEqual({
      ok: false, error: "Por ahora no se puede pedir el envío de lo de existencia por separado.",
    });
  });

  it("elegir o pedir código de una compensación ajena o inexistente: error, nunca excepción", async () => {
    const p = await pedidoConToken();
    estado.galletas.set("sk_token", { value: p.token });
    const id = randomUUID();
    expect((await pedirCodigoConfirmacionAction(p.numero, id, "credito", null)).ok).toBe(false);
    expect((await elegirCompensacionAction(p.numero, id, "credito", "123456", null, null, null)).ok).toBe(false);
  });

  it("reclamar saldo a favor sin sesión: SIN_ACCESO", async () => {
    expect(await reclamarCreditoAction(randomUUID(), "123456")).toEqual({
      ok: false, error: expect.stringMatching(/^No pudimos abrir este pedido/),
    });
  });

  // ─── Residuales de 3e que le tocan a esta capa ─────────────────────────────

  it("residual 2: el reembolso por sesión pide código aunque `requiere_codigo` diga que no; el saldo a favor por sesión no", async () => {
    const jefa = await crearAdmin();
    const u = await crearUsuario();
    const p = await pedir([{ precio: 400 }], { clienta: u });
    await pagar(jefa, p.pagoId);
    estado.usuarioId = u.userId;
    expect((await cancelarCompraAction(p.numero, null, null)).ok).toBe(true);
    const [c] = await compensacionesDe(p.id);
    expect(await elegirCompensacionAction(p.numero, c.id, "reembolso", null, "012180001234567899", "Ana Pérez López", "BBVA")).toEqual({
      ok: false, error: "El código no es válido o ya venció.",
    });
    expect(await elegirCompensacionAction(p.numero, c.id, "credito", null, null, null, null)).toEqual({
      ok: true, estado: "credito_emitido",
    });
  });

  it("residual 3 (H7): si el código se gasta y el núcleo responde {ok:false}, se pide otro y se reintenta", async () => {
    const p = await pedidoConToken();
    estado.galletas.set("sk_token", { value: p.token });
    expect(await solicitarCodigoCancelacionAction(p.numero)).toEqual({ ok: true });
    await correrAfter();
    const primero = ultimoCodigo();
    // El pedido sale antes de confirmar: el código se gasta y cancelar responde PEDIDO_CERRADO.
    await enviar(p.id);
    expect(await cancelarCompraAction(p.numero, primero, null)).toEqual({
      ok: false, error: "Este pedido ya no permite este cambio.",
    });
    // La clienta no queda atorada: el mismo código ya no sirve, pero se puede pedir otro.
    expect(await solicitarCodigoCancelacionAction(p.numero)).toEqual({ ok: true });
    await correrAfter();
    expect(estado.correos).toHaveLength(2);
    const segundo = ultimoCodigo();
    expect(segundo).not.toBe(primero);
    const dev = await solicitarDevolucionAction(p.numero, segundo);
    expect(dev.ok).toBe(true);
  });

  it("residual 4: los códigos de error de 3e llegan como mensaje, nunca crudos", async () => {
    const p = await pedidoConToken();
    estado.galletas.set("sk_token", { value: p.token });
    const mensajes = [
      await cancelarCompraAction(p.numero, "000000", ["00000000-0000-4000-8000-000000000000"]),
      await solicitarDevolucionAction(p.numero, "000000"),
      await pedirCodigoConfirmacionAction(p.numero, randomUUID(), "reembolso", "no-es-clabe"),
      await pedirEnvioExistenciaAction("SK-00000"),
    ].map((r) => (r.ok ? "" : r.error));
    for (const m of mensajes) expect(m).not.toMatch(/^[A-Z][A-Z0-9_]{3,}$/);
    expect(mensajes.every(Boolean)).toBe(true);
  });

  it("reclamar saldo a favor con sesión pero sin compensación: mensaje claro", async () => {
    const u = await crearUsuario();
    estado.usuarioId = u.userId;
    const r = await reclamarCreditoAction(randomUUID(), "123456");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).not.toMatch(/^[A-Z][A-Z0-9_]{3,}$/);
  });
});
