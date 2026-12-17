import { afterEach, describe, expect, it, vi } from "vitest";

import { enviarCorreo } from "@/lib/correo/resend";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function simularFetch(status: number, cuerpo = "{}") {
  const fetchMock = vi.fn().mockResolvedValue(new Response(cuerpo, { status }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("enviarCorreo (§3.8)", () => {
  it("manda texto, reply_to y Idempotency-Key, y devuelve el status", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_de_prueba");
    const fetchMock = simularFetch(409);
    const r = await enviarCorreo({
      para: ["a@ejemplo.test", "b@ejemplo.test"],
      asunto: "Hola",
      html: "<p>Hola</p>",
      texto: "Hola",
      responderA: "tienda@ejemplo.test",
      llaveIdempotencia: "aviso-41",
    });
    expect(r).toEqual({ ok: false, status: 409 });
    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers["Idempotency-Key"]).toBe("aviso-41");
    expect(JSON.parse(init.body)).toMatchObject({
      to: ["a@ejemplo.test", "b@ejemplo.test"],
      text: "Hola",
      reply_to: "tienda@ejemplo.test",
    });
  });

  it("en un error de Resend devuelve su código (`name`) para distinguir los 409", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_de_prueba");
    simularFetch(409, '{"statusCode":409,"name":"concurrent_idempotent_requests","message":"x"}');
    const op = { para: "a@ejemplo.test", asunto: "x", html: "x" };
    expect(await enviarCorreo(op)).toEqual({ ok: false, status: 409, codigo: "concurrent_idempotent_requests" });
    simularFetch(500, "<html>no es JSON</html>");
    expect(await enviarCorreo(op)).toEqual({ ok: false, status: 500 });
    simularFetch(200, '{"id":"re_1","name":"no es un error"}');
    expect(await enviarCorreo(op)).toEqual({ ok: true, status: 200, id: "re_1" });
  });

  // B3 T9 (base de inv:compra-pago/F13/6): con el id de Resend se puede comprobar la entrega.
  it("en éxito devuelve el id de Resend; sin id o sin JSON, no inventa uno", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_de_prueba");
    const op = { para: "a@ejemplo.test", asunto: "x", html: "x" };
    simularFetch(200, '{"id":"re_123"}');
    expect(await enviarCorreo(op)).toEqual({ ok: true, status: 200, id: "re_123" });
    simularFetch(200, "no es JSON");
    expect(await enviarCorreo(op)).toEqual({ ok: true, status: 200 });
    simularFetch(200, '{"id":123}');
    expect(await enviarCorreo(op)).toEqual({ ok: true, status: 200 });
  });

  it("sin opciones extra no manda esas cabeceras ni campos (llamados anteriores)", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_de_prueba");
    const fetchMock = simularFetch(200);
    const r = await enviarCorreo({ para: "a@ejemplo.test", asunto: "x", html: "<p>x</p>" });
    expect(r).toEqual({ ok: true, status: 200 });
    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers).not.toHaveProperty("Idempotency-Key");
    const cuerpo = JSON.parse(init.body);
    expect(cuerpo).not.toHaveProperty("text");
    expect(cuerpo).not.toHaveProperty("reply_to");
    expect(cuerpo.to).toBe("a@ejemplo.test");
  });

  it("sin RESEND_API_KEY no llama a Resend", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    const fetchMock = simularFetch(200);
    expect(await enviarCorreo({ para: "a@ejemplo.test", asunto: "x", html: "x" })).toEqual({ ok: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
