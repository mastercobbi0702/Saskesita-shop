/**
 * Fase 3g · subida del comprobante desde «Mi pedido» contra la Supabase local
 * (spec §5): prepararSubidaAction firma la subida dentro del prefijo del pago;
 * confirmarSubidaAction revisa la firma de bytes, borra solo ese objeto si no
 * cuadra y registra el comprobante con su SHA-256. Se SALTA sin Supabase local.
 */
import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { estado, reiniciar, correrAfter } from "../helpers/acciones-servidor";
import { admin } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { consultaPg, pedidoConToken, tokenDe } from "../helpers/pedido-confiable";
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

import { confirmarSubidaAction, prepararSubidaAction } from "@/lib/datos/acciones-mi-pedido";

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from(randomUUID()),
]);
const bucket = () => admin().storage.from("comprobantes");

describe.skipIf(!credencialesPresentes())("acciones de subida (3g)", () => {
  beforeAll(async () => {
    await asegurarConfig();
  });
  afterAll(async () => {
    await limpiarTodo();
  });
  beforeEach(() => reiniciar());

  async function conEnlace() {
    const p = await pedidoConToken();
    estado.galletas.set("sk_token", { value: p.token, path: `/pedido/${p.numero}` });
    return p;
  }

  it("prepara dentro del prefijo del pago y registra un PNG válido con su SHA-256", async () => {
    const p = await conEnlace();
    const prep = await prepararSubidaAction(p.numero, "image/png", PNG.length, "agregar");
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;
    expect(prep.ruta).toMatch(new RegExp(`^pedidos/${p.id}/${p.pagoId}/[0-9a-f-]{36}\\.png$`));

    const sub = await bucket().uploadToSignedUrl(prep.ruta, prep.token, PNG, { contentType: "image/png" });
    expect(sub.error).toBeNull();

    const conf = await confirmarSubidaAction(p.numero, prep.ruta, "agregar");
    expect(conf).toEqual({ ok: true });
    const filas = await consultaPg<{ sha256: string; origen: string }>(
      "select sha256, origen from public.comprobantes where pago_id = $1 and archivo_url = $2",
      [p.pagoId, prep.ruta],
    );
    expect(filas).toEqual([{ sha256: createHash("sha256").update(PNG).digest("hex"), origen: "enlace" }]);
    await correrAfter();
    expect(estado.procesados).toEqual([{ pedidoId: p.id }]);

    // Doble clic (spec §10, caso 2): confirmar otra vez la misma ruta es idempotente.
    expect(await confirmarSubidaAction(p.numero, prep.ruta, "agregar")).toEqual({ ok: true });
    expect(
      await consultaPg("select 1 from public.comprobantes where pago_id = $1", [p.pagoId]),
    ).toHaveLength(1);
  });

  it("reemplazar: el propio sí; desde otro enlace del mismo pedido, no (spec §10, caso 17)", async () => {
    const p = await conEnlace();
    const subir = async (modo: "agregar" | "reemplazar", reemplazaId: string | null = null) => {
      const prep = await prepararSubidaAction(p.numero, "image/png", PNG.length, modo, reemplazaId);
      if (!prep.ok) return prep;
      await bucket().uploadToSignedUrl(prep.ruta, prep.token, PNG, { contentType: "image/png" });
      const conf = await confirmarSubidaAction(p.numero, prep.ruta, modo, reemplazaId);
      return conf.ok ? { ...conf, ruta: prep.ruta } : conf;
    };
    const primero = await subir("agregar");
    if (!primero.ok) throw new Error(primero.error);
    const [{ id }] = await consultaPg<{ id: string }>(
      "select id from public.comprobantes where archivo_url = $1", [primero.ruta],
    );

    // Un enlace reenviado (otro acceso del mismo pedido) no puede reemplazarlo.
    estado.galletas.set("sk_token", { value: await tokenDe(p.id) });
    expect(await subir("reemplazar", id)).toEqual({
      ok: false, error: "Solo puedes reemplazar un comprobante que subiste tú.",
    });

    // El mismo enlace sí: el anterior queda sustituido.
    estado.galletas.set("sk_token", { value: p.token });
    expect((await subir("reemplazar", id)).ok).toBe(true);
    const [{ estado_revision }] = await consultaPg<{ estado_revision: string }>(
      "select estado_revision from public.comprobantes where id = $1", [id],
    );
    expect(estado_revision).toBe("sustituido");
  });

  it("si la firma no cuadra, borra solo ese objeto y no registra nada", async () => {
    const p = await conEnlace();
    const falso = Buffer.from("esto no es una imagen, aunque diga png");
    const prep = await prepararSubidaAction(p.numero, "image/png", falso.length, "agregar");
    if (!prep.ok) throw new Error(prep.error);
    await bucket().uploadToSignedUrl(prep.ruta, prep.token, falso, { contentType: "image/png" });

    const conf = await confirmarSubidaAction(p.numero, prep.ruta, "agregar");
    expect(conf).toEqual({ ok: false, error: expect.stringMatching(/^No pudimos leer ese archivo/) });
    expect((await bucket().download(prep.ruta)).error).not.toBeNull();
    const filas = await consultaPg("select 1 from public.comprobantes where pago_id = $1", [p.pagoId]);
    expect(filas).toHaveLength(0);
  });

  it("rechaza una ruta fuera del prefijo de ese pago sin descargar nada", async () => {
    const p = await conEnlace();
    const otro = await pedidoConToken();
    const ajena = `pedidos/${otro.id}/${otro.pagoId}/${randomUUID()}.png`;
    expect(await confirmarSubidaAction(p.numero, ajena, "agregar")).toEqual({
      ok: false,
      error: "No pudimos registrar ese archivo. Vuelve a subirlo.",
    });
  });

  it("sin enlace ni sesión: SIN_ACCESO; con tipo no permitido: ARCHIVO_INVALIDO", async () => {
    const p = await pedidoConToken();
    const sinAcceso = await prepararSubidaAction(p.numero, "image/png", 100, "agregar");
    expect(sinAcceso).toEqual({ ok: false, error: expect.stringMatching(/^No pudimos abrir este pedido/) });
    estado.galletas.set("sk_token", { value: p.token });
    const gif = await prepararSubidaAction(p.numero, "image/gif", 100, "agregar");
    expect(gif).toEqual({ ok: false, error: expect.stringMatching(/^No pudimos leer ese archivo/) });
    const grande = await prepararSubidaAction(p.numero, "image/png", 5 * 1024 * 1024 + 1, "agregar");
    expect(grande.ok).toBe(false);
  });

  it("el límite por IP corta en la 11.ª preparación de 10 minutos", async () => {
    const p = await conEnlace();
    for (let i = 0; i < 10; i++) {
      await prepararSubidaAction(p.numero, "image/gif", 1, "agregar");
    }
    expect(await prepararSubidaAction(p.numero, "image/png", 10, "agregar")).toEqual({
      ok: false,
      error: "Demasiados intentos. Espera unos minutos e inténtalo de nuevo.",
    });
  });

  it("otro origen: la acción lanza ORIGEN_INVALIDO", async () => {
    const p = await conEnlace();
    estado.cabeceras.set("origin", "https://malo.example");
    await expect(prepararSubidaAction(p.numero, "image/png", 10, "agregar")).rejects.toThrow("ORIGEN_INVALIDO");
  });
});
