import { afterEach, describe, expect, it, vi } from "vitest";

import { enviarCorreo } from "@/lib/correo/resend";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function simularFetch(status: number) {
  const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status }));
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
