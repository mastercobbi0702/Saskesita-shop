/**
 * `revisarFotoSubida` contra el depósito `mensajes` de la Supabase local (diseño 8 y 15.1: bytes que no son
 * lo que dicen, ruta de otra conversación y sha256). La tienda se enciende solo dentro de la transacción (G6).
 */
import { createHash, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { revisarFotoSubida } from "@/lib/chat/fotos-servidor";
import {
  accesoChat,
  borrarFotosChatDePrueba,
  bytesFoto,
  encenderEn,
  rpcEn,
  sembrarConversacion,
  sembrarFoto,
  subirAlDeposito,
} from "../helpers/chat";
import { admin } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { enTransaccion, pedidoConToken } from "../helpers/pedido-confiable";
import { limpiarTodo } from "../helpers/siembra";

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const rutaNueva = (ext: "jpg" | "png" | "webp" = "jpg") => `${randomUUID()}/${randomUUID()}.${ext}`;
async function existe(ruta: string): Promise<boolean> {
  const { data } = await admin().storage.from("mensajes").download(ruta);
  return data !== null;
}

describe.skipIf(!credencialesPresentes())("Integración · fotos del chat (P3·T2)", () => {
  afterAll(async () => {
    await borrarFotosChatDePrueba();
    await limpiarTodo();
  });

  it("una foto que es lo que dice pasa, con su sha256 y su tamaño, y se queda en el depósito", async () => {
    const ruta = rutaNueva("jpg");
    const bytes = bytesFoto("image/jpeg");
    await subirAlDeposito(ruta, bytes, "image/jpeg");
    expect(await revisarFotoSubida(admin(), ruta)).toEqual({
      ok: true,
      sha256: sha(bytes),
      mime: "image/jpeg",
      tamano: bytes.length,
    });
    expect(await existe(ruta)).toBe(true);
  });

  it("png y webp también pasan, con el tipo de su extensión", async () => {
    for (const [ext, mime] of [
      ["png", "image/png"],
      ["webp", "image/webp"],
    ] as const) {
      const ruta = rutaNueva(ext);
      const bytes = bytesFoto(mime);
      await subirAlDeposito(ruta, bytes, mime);
      expect(await revisarFotoSubida(admin(), ruta)).toMatchObject({ ok: true, mime, sha256: sha(bytes) });
    }
  });

  it("bytes de PNG en una ruta .jpg: no pasa y se borra", async () => {
    const ruta = rutaNueva("jpg");
    await subirAlDeposito(ruta, bytesFoto("image/png"), "image/jpeg");
    expect(await revisarFotoSubida(admin(), ruta)).toEqual({ ok: false });
    expect(await existe(ruta)).toBe(false);
  });

  it("guardada con otro tipo del que dice su extensión: no pasa y se borra", async () => {
    const ruta = rutaNueva("jpg");
    await subirAlDeposito(ruta, bytesFoto("image/jpeg"), "image/webp");
    expect(await revisarFotoSubida(admin(), ruta)).toEqual({ ok: false });
    expect(await existe(ruta)).toBe(false);
  });

  it("una ruta sin archivo no pasa", async () => {
    expect(await revisarFotoSubida(admin(), rutaNueva("jpg"))).toEqual({ ok: false });
  });

  it("una ruta sin la forma de RUTA_FOTO no pasa y no toca el depósito", async () => {
    const from = vi.fn();
    const falso = { storage: { from } } as unknown as SupabaseClient;
    for (const ruta of ["../x.jpg", `${randomUUID()}/${randomUUID()}.pdf`, `${randomUUID()}.jpg`, ""]) {
      expect(await revisarFotoSubida(falso, ruta)).toEqual({ ok: false });
    }
    expect(from).not.toHaveBeenCalled();
  });

  it("la ruta de otra conversación da CHAT_FOTO_VENCIDA; la suya se registra con su sha256 y su tamaño", async () => {
    const suyo = await pedidoConToken();
    const otro = await pedidoConToken();
    const bytes = bytesFoto("image/jpeg");
    await enTransaccion(async (c) => {
      await encenderEn(c);
      const acceso = accesoChat({ numero: suyo.numero, token: suyo.token });
      const aut = await rpcEn<{ ok: boolean; ruta: string }>(c, "servidor", "autorizar_foto_clienta", {
        ...acceso,
        p_mime: "image/jpeg",
        p_tamano: bytes.length,
      });
      expect(aut.error).toBeNull();
      expect(aut.data?.ok).toBe(true);
      const suya = aut.data!.ruta;

      const ajena = await sembrarFoto({ conversacionId: await sembrarConversacion({ pedidoId: otro.id }, c) }, c);
      await subirAlDeposito(ajena.ruta, bytesFoto("image/jpeg"), "image/jpeg");
      const revAjena = await revisarFotoSubida(admin(), ajena.ruta);
      expect(revAjena.ok).toBe(true);
      const vencida = await rpcEn(c, "servidor", "registrar_foto_clienta", {
        ...acceso,
        p_ruta: ajena.ruta,
        p_sha256: revAjena.ok ? revAjena.sha256 : "",
      });
      expect(vencida.data).toEqual({ ok: false, error: "CHAT_FOTO_VENCIDA" });

      await subirAlDeposito(suya, bytes, "image/jpeg");
      const rev = await revisarFotoSubida(admin(), suya);
      expect(rev).toMatchObject({ ok: true, sha256: sha(bytes), tamano: bytes.length });
      const reg = await rpcEn<{ ok: boolean; foto_id: string }>(c, "servidor", "registrar_foto_clienta", {
        ...acceso,
        p_ruta: suya,
        p_sha256: rev.ok ? rev.sha256 : "",
      });
      expect(reg.data?.ok).toBe(true);
      const fila = await c.query<{ sha256: string; tamano_bytes: number }>(
        "select sha256, tamano_bytes from public.mensajes_fotos where id = $1",
        [reg.data!.foto_id],
      );
      // `tamano_bytes` es int (diseño 6.1): pg lo regresa como número.
      expect(fila.rows[0]).toEqual({ sha256: sha(bytes), tamano_bytes: bytes.length });
    });
  });
});
