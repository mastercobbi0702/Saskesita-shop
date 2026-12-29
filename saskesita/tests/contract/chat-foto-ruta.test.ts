/**
 * Contrato de las rutas de foto del chat (diseño 7.5; contrato 5.9): 302 a una URL firmada por 120 s,
 * siempre con Cache-Control: no-store, y 404 para todo lo demás. Sin base.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const m = vi.hoisted(() => ({
  admin: vi.fn(),
  rpc: vi.fn(),
  from: vi.fn(),
  createSignedUrl: vi.fn(),
  obtenerUsuario: vi.fn(),
  leerTokenPedido: vi.fn(),
  capturarError: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({ crearClienteAdmin: m.admin }));
vi.mock("@/lib/auth/session", () => ({ obtenerUsuario: m.obtenerUsuario }));
vi.mock("@/lib/acceso/cookie", () => ({ leerTokenPedido: m.leerTokenPedido }));
vi.mock("@/lib/observabilidad", () => ({ capturarError: m.capturarError }));

import { GET as fotoCuenta } from "@/app/(tienda)/cuenta/mensajes/foto/[id]/route";
import { GET as fotoPedido } from "@/app/(tienda)/pedido/[numero]/mensajes/foto/[id]/route";

const ID = "3f2a1c4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b";
const CONV = "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b";
const RUTA = `${CONV}/${ID}.jpg`;
const FIRMADA = `http://127.0.0.1:54331/storage/v1/object/sign/mensajes/${RUTA}?token=t`;
const NUM = "SK-01023";

const pedir = (numero: string, id: string) =>
  fotoPedido(new Request(`http://localhost/pedido/${numero}/mensajes/foto/${id}`), {
    params: Promise.resolve({ numero, id }),
  });
const pedirCuenta = (id: string) =>
  fotoCuenta(new Request(`http://localhost/cuenta/mensajes/foto/${id}`), { params: Promise.resolve({ id }) });

beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset();
  m.admin.mockReturnValue({ rpc: m.rpc, storage: { from: m.from } });
  m.from.mockReturnValue({ createSignedUrl: m.createSignedUrl });
  m.rpc.mockResolvedValue({ data: { ok: true, ruta: RUTA }, error: null });
  m.createSignedUrl.mockResolvedValue({ data: { signedUrl: FIRMADA }, error: null });
  m.obtenerUsuario.mockResolvedValue(null);
  m.leerTokenPedido.mockResolvedValue("skp_abc");
});

function esperar404(r: Response) {
  expect(r.status).toBe(404);
  expect(r.headers.get("cache-control")).toBe("no-store");
}

describe("GET /pedido/[numero]/mensajes/foto/[id]", () => {
  it("con acceso: 302 a la URL firmada por 120 s, sin caché", async () => {
    const r = await pedir(NUM, ID);
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe(FIRMADA);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(m.leerTokenPedido).toHaveBeenCalledWith(NUM);
    expect(m.rpc).toHaveBeenCalledWith("foto_clienta", {
      p_numero: NUM,
      p_token: "skp_abc",
      p_auth_uid: null,
      p_foto_id: ID,
    });
    expect(m.from).toHaveBeenCalledWith("mensajes");
    expect(m.createSignedUrl).toHaveBeenCalledWith(RUTA, 120);
  });

  it("con sesión también manda su uid", async () => {
    m.obtenerUsuario.mockResolvedValue({ id: "uid-1" });
    await pedir(NUM, ID);
    expect(m.rpc).toHaveBeenCalledWith("foto_clienta", expect.objectContaining({ p_auth_uid: "uid-1" }));
  });

  it("un id sin forma de uuid: 404 sin llamar a la base", async () => {
    esperar404(await pedir(NUM, "no-es-uuid"));
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("sin acceso (ok falso): 404", async () => {
    m.rpc.mockResolvedValue({ data: { ok: false, error: "SIN_ACCESO" }, error: null });
    esperar404(await pedir(NUM, ID));
    expect(m.createSignedUrl).not.toHaveBeenCalled();
  });

  it("error de la base: 404 y Sentry", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "timeout" } });
    esperar404(await pedir(NUM, ID));
    expect(m.capturarError).toHaveBeenCalledWith("chat.foto.pedido", { message: "timeout" }, {});
  });

  it("la firma falla: 404", async () => {
    m.createSignedUrl.mockResolvedValue({ data: null, error: { message: "x" } });
    esperar404(await pedir(NUM, ID));
  });

  it("sin service role: 404", async () => {
    m.admin.mockReturnValue(null);
    esperar404(await pedir(NUM, ID));
  });
});

describe("GET /cuenta/mensajes/foto/[id]", () => {
  it("sin sesión: 404 sin llamar a la base", async () => {
    esperar404(await pedirCuenta(ID));
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("con sesión: foto_clienta sin número ni token, y 302 sin caché", async () => {
    m.obtenerUsuario.mockResolvedValue({ id: "uid-1" });
    const r = await pedirCuenta(ID);
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe(FIRMADA);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(m.rpc).toHaveBeenCalledWith("foto_clienta", {
      p_numero: null,
      p_token: null,
      p_auth_uid: "uid-1",
      p_foto_id: ID,
    });
    expect(m.leerTokenPedido).not.toHaveBeenCalled();
    expect(m.createSignedUrl).toHaveBeenCalledWith(RUTA, 120);
  });

  it("un id sin forma de uuid, sin acceso o sin firma: 404", async () => {
    m.obtenerUsuario.mockResolvedValue({ id: "uid-1" });
    esperar404(await pedirCuenta("../x"));
    m.rpc.mockResolvedValue({ data: { ok: false, error: "SIN_ACCESO" }, error: null });
    esperar404(await pedirCuenta(ID));
    m.rpc.mockResolvedValue({ data: { ok: true, ruta: RUTA }, error: null });
    m.createSignedUrl.mockResolvedValue({ data: null, error: { message: "x" } });
    esperar404(await pedirCuenta(ID));
  });
});
