import { afterEach, describe, expect, it, vi } from "vitest";

import { correoActivo, enviarCorreo } from "@/lib/correo/resend";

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

  // B4 T5 (C/H3, D4): el correo de una devolución con descuento lleva las fotos del daño.
  it("manda los adjuntos como attachments y espera hasta 30 s; sin adjuntos, 8 s", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_de_prueba");
    const espera = vi.spyOn(AbortSignal, "timeout");
    try {
      let fetchMock = simularFetch(200, '{"id":"re_9"}');
      const op = { para: "a@ejemplo.test", asunto: "x", html: "x" };
      const r = await enviarCorreo({
        ...op,
        adjuntos: [
          { nombre: "foto-del-dano-1.jpg", contenidoBase64: "/9j/4AAQ" },
          { nombre: "foto-del-dano-2.png", contenidoBase64: "iVBORw0K" },
        ],
      });
      expect(r).toEqual({ ok: true, status: 200, id: "re_9" });
      expect(JSON.parse(fetchMock.mock.calls[0][1].body).attachments).toEqual([
        { filename: "foto-del-dano-1.jpg", content: "/9j/4AAQ" },
        { filename: "foto-del-dano-2.png", content: "iVBORw0K" },
      ]);
      expect(espera).toHaveBeenLastCalledWith(30_000);

      for (const extra of [{}, { adjuntos: [] }]) {
        fetchMock = simularFetch(200);
        await enviarCorreo({ ...op, ...extra });
        expect(JSON.parse(fetchMock.mock.calls[0][1].body)).not.toHaveProperty("attachments");
        expect(espera).toHaveBeenLastCalledWith(8_000);
      }
    } finally {
      espera.mockRestore();
    }
  });

  it("sin RESEND_API_KEY no llama a Resend", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("CORREO_PRUEBA_MAILPIT", "");
    const fetchMock = simularFetch(200);
    expect(await enviarCorreo({ para: "a@ejemplo.test", asunto: "x", html: "x" })).toEqual({ ok: false });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(correoActivo()).toBe(false);
  });
});

// B4-bis T18: las pruebas E2E con la tienda encendida leen los avisos en el Mailpit de la pila
// local. Sin clave de Resend y con CORREO_PRUEBA_MAILPIT en una dirección local, el correo va ahí.
describe("enviarCorreo · Mailpit de la pila local (solo pruebas)", () => {
  it("sin clave de Resend y con Mailpit local, manda a su API con el remitente separado", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("CORREO_PRUEBA_MAILPIT", "http://127.0.0.1:54334");
    vi.stubEnv("EMAIL_FROM", "Saskesita <hola@ejemplo.test>");
    const fetchMock = simularFetch(200, '{"ID":"mp_1"}');
    expect(correoActivo()).toBe(true);
    const r = await enviarCorreo({
      para: ["a@ejemplo.test", "b@ejemplo.test"],
      asunto: "Hola",
      html: "<p>Hola</p>",
      texto: "Hola",
      responderA: "tienda@ejemplo.test",
      llaveIdempotencia: "aviso-7",
    });
    expect(r).toEqual({ ok: true, status: 200, id: "mp_1" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://127.0.0.1:54334/api/v1/send");
    expect(init.headers).not.toHaveProperty("Authorization");
    expect(JSON.parse(init.body)).toEqual({
      From: { Email: "hola@ejemplo.test", Name: "Saskesita" },
      To: [{ Email: "a@ejemplo.test" }, { Email: "b@ejemplo.test" }],
      ReplyTo: [{ Email: "tienda@ejemplo.test" }],
      Subject: "Hola",
      HTML: "<p>Hola</p>",
      Text: "Hola",
      Headers: { "X-Aviso-Llave": "aviso-7" },
    });
  });

  it("nunca a una dirección que no sea local, ni con clave de Resend", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    for (const url of ["https://mailpit.ejemplo.test", "http://10.0.0.5:54334", "http://127.0.0.1.ejemplo.test:1"]) {
      vi.stubEnv("CORREO_PRUEBA_MAILPIT", url);
      const fetchMock = simularFetch(200);
      expect(await enviarCorreo({ para: "a@ejemplo.test", asunto: "x", html: "x" }), url).toEqual({ ok: false });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(correoActivo(), url).toBe(false);
    }
    vi.stubEnv("RESEND_API_KEY", "re_de_prueba");
    vi.stubEnv("CORREO_PRUEBA_MAILPIT", "http://127.0.0.1:54334");
    const fetchMock = simularFetch(200, '{"id":"re_2"}');
    await enviarCorreo({ para: "a@ejemplo.test", asunto: "x", html: "x" });
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.resend.com/emails");
  });
});
