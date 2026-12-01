/**
 * Fase 3g · GET /p/[token] contra la Supabase local (spec §3.8 y §4): abre el
 * enlace, fija sk_token en la ruta del pedido y responde 303 a /pedido sin el
 * token en la URL; un token vencido o desconocido va a /pedido/recuperar con
 * la cookie corta. Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { estado, reiniciar } from "../helpers/acciones-servidor";
import { credencialesPresentes } from "../helpers/entorno";
import { pedidoConToken, rpcServidor } from "../helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", async () => (await import("../helpers/acciones-servidor")).moduloHeaders);
vi.mock("@/lib/supabase/admin", async () => (await import("../helpers/acciones-servidor")).moduloAdmin);

import { GET } from "@/app/p/[token]/route";

const abrir = (token: string) =>
  GET(new NextRequest(`http://localhost:3000/p/${token}`), { params: Promise.resolve({ token }) });

describe.skipIf(!credencialesPresentes())("GET /p/[token] (3g)", () => {
  beforeAll(async () => {
    await asegurarConfig();
  });
  afterAll(async () => {
    await limpiarTodo();
  });
  beforeEach(() => reiniciar());

  it("token vigente: cookie en la ruta del pedido y 303 a /pedido/<numero>", async () => {
    const p = await pedidoConToken();
    const r = await abrir(p.token);
    expect(r.status).toBe(303);
    expect(new URL(r.headers.get("location")!).pathname).toBe(`/pedido/${p.numero}`);
    expect(r.headers.get("location")).not.toContain("skp_");
    expect(estado.galletas.get("sk_token")).toMatchObject({ value: p.token, path: `/pedido/${p.numero}` });
  });

  it("token revocado: cookie corta y 303 a /pedido/recuperar?motivo=vencido", async () => {
    const p = await pedidoConToken();
    await rpcServidor("revocar_acceso", { p_token: p.token });
    const r = await abrir(p.token);
    expect(r.status).toBe(303);
    const destino = new URL(r.headers.get("location")!);
    expect(destino.pathname + destino.search).toBe("/pedido/recuperar?motivo=vencido");
    expect(estado.galletas.get("sk_token_viejo")).toMatchObject({
      value: p.token, path: "/pedido/recuperar", maxAge: 900,
    });
    expect(estado.galletas.has("sk_token")).toBe(false);
  });

  it("algo que no parece token: a recuperar, sin cookie corta", async () => {
    const r = await abrir("hola");
    expect(new URL(r.headers.get("location")!).pathname).toBe("/pedido/recuperar");
    expect(estado.galletas.size).toBe(0);
  });

  it("más de 30 en un minuto desde la misma IP: 429", async () => {
    for (let i = 0; i < 30; i++) await abrir("hola");
    const r = await abrir("hola");
    expect(r.status).toBe(429);
  });
});
