/**
 * Contrato de las acciones del chat de la clienta y de leerChatClienta (diseño 7.4, 10 y 15.1; contrato 5.8).
 * Sin base: la RPC, el depósito, la sesión, la cookie y la revisión de la foto son dobles.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  createSignedUploadUrl: vi.fn(),
  limitePorIp: vi.fn(),
  exigirMismoOrigen: vi.fn(),
  capturarError: vi.fn(),
  obtenerUsuario: vi.fn(),
  leerTokenPedido: vi.fn(),
  revisarFotoSubida: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  crearClienteAdmin: () => ({ rpc: m.rpc, storage: { from: m.from } }),
}));
vi.mock("@/lib/seguridad/origen", () => ({ exigirMismoOrigen: m.exigirMismoOrigen }));
vi.mock("@/lib/seguridad/rate-limit", () => ({ limitePorIp: m.limitePorIp }));
vi.mock("@/lib/observabilidad", () => ({ capturarError: m.capturarError }));
vi.mock("@/lib/auth/session", () => ({ obtenerUsuario: m.obtenerUsuario }));
vi.mock("@/lib/acceso/cookie", () => ({ leerTokenPedido: m.leerTokenPedido }));
vi.mock("@/lib/chat/fotos-servidor", () => ({ revisarFotoSubida: m.revisarFotoSubida }));

import { leerChatClienta } from "@/lib/chat/leer";
import {
  confirmarFotoAction,
  enviarMensajeAction,
  leerMensajesAction,
  marcarLeidaAction,
  prepararFotoAction,
} from "@/lib/datos/acciones-chat";
import { mensajeDeError } from "@/lib/errores/codigos";

const NUM = "SK-01023";
const ACCESO = { p_numero: NUM, p_token: "skp_abc", p_auth_uid: null };
const FOTO = "3f2a1c4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b";
const CONV = "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b";
const RUTA = `${CONV}/${FOTO}.jpg`;
const PAGINA = {
  conversacion: { id: CONV, estado: "abierta", sin_leer: 1, fotos_usadas: 2, clienta_escribio: true },
  mensajes: [
    { id: 7, autor: "tienda", firma: "Saskesita", texto: "Hola", creado_en: "2026-12-28T18:00:00Z", pedido_numero: null, fotos: [] },
  ],
  hay_anteriores: false,
};
const fallo = (codigo: string) => ({ ok: false, codigo, error: mensajeDeError(codigo) });
const DESCONOCIDO = { ok: false, codigo: "ERROR_DESCONOCIDO", error: mensajeDeError(null) };

/** Las cinco, con argumentos válidos, para las pruebas que valen para todas. */
const cinco = () => [
  () => leerMensajesAction({ numero: NUM }),
  () => enviarMensajeAction({ numero: NUM, pedido: null, texto: "Hola", fotos: [], vistoHasta: 0 }),
  () => prepararFotoAction({ numero: NUM, mime: "image/jpeg", tamano: 1000 }),
  () => confirmarFotoAction({ numero: NUM, ruta: RUTA }),
  () => marcarLeidaAction({ numero: NUM, hastaId: 7 }),
];

beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset();
  m.limitePorIp.mockResolvedValue(true);
  m.exigirMismoOrigen.mockResolvedValue(undefined);
  m.obtenerUsuario.mockResolvedValue(null);
  m.leerTokenPedido.mockResolvedValue("skp_abc");
  m.from.mockReturnValue({ createSignedUploadUrl: m.createSignedUploadUrl });
  m.rpc.mockResolvedValue({ data: { ok: true }, error: null });
});

describe("acciones-chat: origen, límites y acceso", () => {
  it("las cinco revisan el origen primero y su error no se atrapa", async () => {
    m.exigirMismoOrigen.mockRejectedValue(new Error("ORIGEN_INVALIDO"));
    for (const llamar of cinco()) await expect(llamar()).rejects.toThrow("ORIGEN_INVALIDO");
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.limitePorIp).not.toHaveBeenCalled();
  });

  it("enviar: límite chat 40 en 600 s, falla cerrado con CHAT_ESPERA", async () => {
    m.limitePorIp.mockResolvedValue(false);
    expect(await enviarMensajeAction({ numero: NUM, pedido: null, texto: "Hola", fotos: [], vistoHasta: 0 })).toEqual(
      fallo("CHAT_ESPERA"),
    );
    expect(m.limitePorIp).toHaveBeenCalledWith("chat", 40, 600);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("preparar foto: límite chat_foto 30 en 600 s, falla cerrado con DEMASIADOS_INTENTOS", async () => {
    m.limitePorIp.mockResolvedValue(false);
    expect(await prepararFotoAction({ numero: NUM, mime: "image/jpeg", tamano: 1000 })).toEqual(
      fallo("DEMASIADOS_INTENTOS"),
    );
    expect(m.limitePorIp).toHaveBeenCalledWith("chat_foto", 30, 600);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("confirmar foto: límite chat_confirmar 30 en 600 s, falla cerrado con DEMASIADOS_INTENTOS, sin bajar la foto", async () => {
    m.limitePorIp.mockResolvedValue(false);
    expect(await confirmarFotoAction({ numero: NUM, ruta: RUTA })).toEqual(fallo("DEMASIADOS_INTENTOS"));
    expect(m.limitePorIp).toHaveBeenCalledWith("chat_confirmar", 30, 600);
    expect(m.revisarFotoSubida).not.toHaveBeenCalled();
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("leer y marcar no llevan límite (diseño 10)", async () => {
    await leerMensajesAction({ numero: NUM });
    await marcarLeidaAction({ numero: NUM, hastaId: 7 });
    expect(m.limitePorIp).not.toHaveBeenCalled();
  });

  it("un número que no es texto vale nulo: sin sesión, SIN_ACCESO sin cookie ni base", async () => {
    const raro = 5 as unknown as string;
    expect(await leerMensajesAction({ numero: raro })).toEqual(fallo("SIN_ACCESO"));
    expect(await marcarLeidaAction({ numero: raro, hastaId: 1 })).toEqual(fallo("SIN_ACCESO"));
    expect(m.leerTokenPedido).not.toHaveBeenCalled();
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.capturarError).not.toHaveBeenCalled();
  });

  it("con número: el token de la cookie de ese pedido", async () => {
    m.rpc.mockResolvedValue({ data: { ok: true, ...PAGINA }, error: null });
    await leerMensajesAction({ numero: NUM });
    expect(m.leerTokenPedido).toHaveBeenCalledWith(NUM);
    expect(m.rpc).toHaveBeenCalledWith("mensajes_clienta", ACCESO);
  });

  it("sin número y sin sesión: SIN_ACCESO sin llamar a la base ni a la cookie", async () => {
    expect(await leerMensajesAction({ numero: null })).toEqual(fallo("SIN_ACCESO"));
    expect(await enviarMensajeAction({ numero: null, pedido: null, texto: "Hola", fotos: [], vistoHasta: 0 })).toEqual(
      fallo("SIN_ACCESO"),
    );
    expect(await prepararFotoAction({ numero: null, mime: "image/jpeg", tamano: 10 })).toEqual(fallo("SIN_ACCESO"));
    expect(await confirmarFotoAction({ numero: null, ruta: RUTA })).toEqual(fallo("SIN_ACCESO"));
    expect(await marcarLeidaAction({ numero: null, hastaId: 1 })).toEqual(fallo("SIN_ACCESO"));
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.leerTokenPedido).not.toHaveBeenCalled();
  });

  it("sin número y con sesión: el uid, sin token", async () => {
    m.obtenerUsuario.mockResolvedValue({ id: "uid-1" });
    m.rpc.mockResolvedValue({ data: { ok: true, ...PAGINA }, error: null });
    await leerMensajesAction({ numero: null });
    expect(m.rpc).toHaveBeenCalledWith("mensajes_clienta", { p_numero: null, p_token: null, p_auth_uid: "uid-1" });
    expect(m.leerTokenPedido).not.toHaveBeenCalled();
  });
});

describe("acciones-chat: argumentos de cada RPC", () => {
  it("leer: la página sin `ok`; desdeId y antesId solo si son enteros > 0", async () => {
    m.rpc.mockResolvedValue({ data: { ok: true, ...PAGINA }, error: null });
    expect(await leerMensajesAction({ numero: NUM })).toEqual({ ok: true, pagina: PAGINA });
    await leerMensajesAction({ numero: NUM, desdeId: 7 });
    expect(m.rpc).toHaveBeenLastCalledWith("mensajes_clienta", { ...ACCESO, p_desde_id: 7 });
    await leerMensajesAction({ numero: NUM, antesId: 3 });
    expect(m.rpc).toHaveBeenLastCalledWith("mensajes_clienta", { ...ACCESO, p_antes_id: 3 });
    for (const malo of [0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 2]) {
      await leerMensajesAction({ numero: NUM, desdeId: malo, antesId: malo });
      expect(m.rpc).toHaveBeenLastCalledWith("mensajes_clienta", ACCESO);
    }
  });

  it("enviar: el texto normalizado, el pedido, las fotos y lo visto", async () => {
    m.rpc.mockResolvedValue({ data: { ok: true, mensaje_id: 42 }, error: null });
    expect(
      await enviarMensajeAction({
        numero: NUM,
        pedido: NUM,
        texto: "  hola\r\nmundo ​",
        fotos: [FOTO],
        vistoHasta: 7,
      }),
    ).toEqual({ ok: true, mensajeId: 42 });
    expect(m.rpc).toHaveBeenCalledWith("enviar_mensaje_clienta", {
      ...ACCESO,
      p_pedido_numero: NUM,
      p_texto: "hola\nmundo",
      p_fotos: [FOTO],
      p_visto_hasta: 7,
    });
  });

  it("enviar: el vacío no se rechaza aquí (lo decide la base) y lo visto inválido vale 0", async () => {
    m.rpc.mockResolvedValue({ data: { ok: true, mensaje_id: 43 }, error: null });
    await enviarMensajeAction({ numero: NUM, pedido: null, texto: "   ", fotos: [FOTO], vistoHasta: -3 });
    expect(m.rpc).toHaveBeenCalledWith("enviar_mensaje_clienta", {
      ...ACCESO,
      p_pedido_numero: null,
      p_texto: "",
      p_fotos: [FOTO],
      p_visto_hasta: 0,
    });
  });

  it("enviar: más de 3 fotos, CHAT_FOTOS_MAXIMO; una foto sin forma de uuid, CHAT_FOTO_VENCIDA; sin base", async () => {
    const base = { numero: NUM, pedido: null, texto: "Hola", vistoHasta: 0 };
    expect(await enviarMensajeAction({ ...base, fotos: [FOTO, FOTO, FOTO, FOTO] })).toEqual(fallo("CHAT_FOTOS_MAXIMO"));
    expect(await enviarMensajeAction({ ...base, fotos: [FOTO, "no-es-uuid"] })).toEqual(fallo("CHAT_FOTO_VENCIDA"));
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("preparar foto: tipo o tamaño fuera de regla, CHAT_FOTO_INVALIDA sin base", async () => {
    for (const [mime, tamano] of [
      ["application/pdf", 10],
      ["image/heic", 10],
      ["image/jpeg", 0],
      ["image/jpeg", 1.5],
      ["image/jpeg", 5 * 1024 * 1024 + 1],
    ] as const) {
      expect(await prepararFotoAction({ numero: NUM, mime, tamano })).toEqual(fallo("CHAT_FOTO_INVALIDA"));
    }
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("preparar foto: firma la ruta que regresa la base, sin armarla", async () => {
    m.rpc.mockResolvedValue({ data: { ok: true, ruta: RUTA }, error: null });
    m.createSignedUploadUrl.mockResolvedValue({ data: { token: "tok-1", signedUrl: "x", path: RUTA }, error: null });
    expect(await prepararFotoAction({ numero: NUM, mime: "image/jpeg", tamano: 12345 })).toEqual({
      ok: true,
      ruta: RUTA,
      token: "tok-1",
    });
    expect(m.rpc).toHaveBeenCalledWith("autorizar_foto_clienta", { ...ACCESO, p_mime: "image/jpeg", p_tamano: 12345 });
    expect(m.from).toHaveBeenCalledWith("mensajes");
    expect(m.createSignedUploadUrl).toHaveBeenCalledWith(RUTA, { upsert: false });
  });

  it("preparar foto: si la firma falla, Sentry chat.foto.firma y ERROR_DESCONOCIDO", async () => {
    m.rpc.mockResolvedValue({ data: { ok: true, ruta: RUTA }, error: null });
    m.createSignedUploadUrl.mockResolvedValue({ data: null, error: new Error("storage caído") });
    expect(await prepararFotoAction({ numero: NUM, mime: "image/png", tamano: 10 })).toEqual(DESCONOCIDO);
    expect(m.capturarError).toHaveBeenCalledWith("chat.foto.firma", expect.any(Error), {});
  });

  it("confirmar foto: ruta sin forma, CHAT_FOTO_VENCIDA sin revisar ni llamar a la base", async () => {
    for (const ruta of ["../x.jpg", `${CONV}/${FOTO}.pdf`, ""]) {
      expect(await confirmarFotoAction({ numero: NUM, ruta })).toEqual(fallo("CHAT_FOTO_VENCIDA"));
    }
    expect(m.revisarFotoSubida).not.toHaveBeenCalled();
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("confirmar foto: revisa primero; si no pasa, CHAT_FOTO_INVALIDA sin registrar", async () => {
    m.revisarFotoSubida.mockResolvedValue({ ok: false });
    expect(await confirmarFotoAction({ numero: NUM, ruta: RUTA })).toEqual(fallo("CHAT_FOTO_INVALIDA"));
    expect(m.revisarFotoSubida).toHaveBeenCalledWith(expect.objectContaining({ rpc: m.rpc }), RUTA);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("confirmar foto: registra con el sha256 de la revisión", async () => {
    const sha = "b".repeat(64);
    m.revisarFotoSubida.mockResolvedValue({ ok: true, sha256: sha, mime: "image/jpeg", tamano: 99 });
    m.rpc.mockResolvedValue({ data: { ok: true, foto_id: FOTO }, error: null });
    expect(await confirmarFotoAction({ numero: NUM, ruta: RUTA })).toEqual({ ok: true, fotoId: FOTO });
    expect(m.rpc).toHaveBeenCalledWith("registrar_foto_clienta", { ...ACCESO, p_ruta: RUTA, p_sha256: sha });
  });

  it("marcar leída: hasta el id; un id inválido vale 0", async () => {
    expect(await marcarLeidaAction({ numero: NUM, hastaId: 7 })).toEqual({ ok: true });
    expect(m.rpc).toHaveBeenLastCalledWith("marcar_leida_clienta", { ...ACCESO, p_hasta_id: 7 });
    await marcarLeidaAction({ numero: NUM, hastaId: -1 });
    expect(m.rpc).toHaveBeenLastCalledWith("marcar_leida_clienta", { ...ACCESO, p_hasta_id: 0 });
  });
});

describe("acciones-chat: errores", () => {
  it("un { ok: false, error } de la base pasa con su código y su texto, sin Sentry", async () => {
    m.rpc.mockResolvedValue({ data: { ok: false, error: "CHAT_NO_DISPONIBLE" }, error: null });
    for (const llamar of [cinco()[0], cinco()[1], cinco()[2], cinco()[4]]) {
      expect(await llamar()).toEqual(fallo("CHAT_NO_DISPONIBLE"));
    }
    expect(m.capturarError).not.toHaveBeenCalled();
  });

  it("un error de PostgREST con código conocido se lee con codigoDe, sin Sentry", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "P0001: CHAT_FOTO_VENCIDA" } });
    expect(await enviarMensajeAction({ numero: NUM, pedido: null, texto: "Hola", fotos: [FOTO], vistoHasta: 0 })).toEqual(
      fallo("CHAT_FOTO_VENCIDA"),
    );
    expect(m.capturarError).not.toHaveBeenCalled();
  });

  it("sin código conocido: Sentry chat.<acción> y ERROR_DESCONOCIDO", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "connection reset" } });
    expect(await enviarMensajeAction({ numero: NUM, pedido: null, texto: "Hola", fotos: [], vistoHasta: 0 })).toEqual(
      DESCONOCIDO,
    );
    expect(m.capturarError).toHaveBeenCalledWith("chat.enviarMensajeAction", { message: "connection reset" }, {});
  });

  it("sin caché ni avisos: ni updateTag, ni revalidateTag, ni after (G16)", () => {
    const fuente = readFileSync(join(process.cwd(), "src/lib/datos/acciones-chat.ts"), "utf8");
    for (const prohibido of ["updateTag", "revalidateTag", "after(", "next/cache"]) {
      expect(fuente).not.toContain(prohibido);
    }
  });
});

describe("leerChatClienta", () => {
  it("con número: los 50 más nuevos, sin p_desde_id ni p_antes_id", async () => {
    m.rpc.mockResolvedValue({ data: { ok: true, ...PAGINA }, error: null });
    expect(await leerChatClienta(NUM)).toEqual(PAGINA);
    expect(m.rpc).toHaveBeenCalledWith("mensajes_clienta", ACCESO);
  });

  it("CHAT_EN_TU_CUENTA da { enCuenta: true }", async () => {
    m.rpc.mockResolvedValue({ data: { ok: false, error: "CHAT_EN_TU_CUENTA" }, error: null });
    expect(await leerChatClienta(NUM)).toEqual({ enCuenta: true });
  });

  it("otro error de negocio da null sin Sentry; uno desconocido, null con Sentry", async () => {
    m.rpc.mockResolvedValue({ data: { ok: false, error: "CHAT_NO_DISPONIBLE" }, error: null });
    expect(await leerChatClienta(NUM)).toBeNull();
    m.rpc.mockResolvedValue({ data: { ok: false, error: "SIN_ACCESO" }, error: null });
    expect(await leerChatClienta(NUM)).toBeNull();
    expect(m.capturarError).not.toHaveBeenCalled();
    m.rpc.mockResolvedValue({ data: null, error: { message: "timeout" } });
    expect(await leerChatClienta(NUM)).toBeNull();
    expect(m.capturarError).toHaveBeenCalledWith("chat.leer", { message: "timeout" }, {});
  });

  it("sin número y sin sesión: null sin llamar a la base; con sesión, el uid", async () => {
    expect(await leerChatClienta(null)).toBeNull();
    expect(m.rpc).not.toHaveBeenCalled();
    m.obtenerUsuario.mockResolvedValue({ id: "uid-1" });
    m.rpc.mockResolvedValue({ data: { ok: true, conversacion: null, mensajes: [], hay_anteriores: false }, error: null });
    expect(await leerChatClienta(null)).toEqual({ conversacion: null, mensajes: [], hay_anteriores: false });
    expect(m.rpc).toHaveBeenCalledWith("mensajes_clienta", { p_numero: null, p_token: null, p_auth_uid: "uid-1" });
  });
});
