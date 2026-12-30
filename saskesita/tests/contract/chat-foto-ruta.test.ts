/**
 * Contrato de las rutas de foto del chat (diseño 7.5; contrato 5.9): 302 a una URL firmada por 120 s,
 * siempre con Cache-Control: no-store, y 404 para todo lo demás. Sin base.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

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

/**
 * P4·T3 · La foto para el personal (diseño 7.5 y 8): la sesión y el rol, la ruta leída con la sesión (solo de
 * una foto confirmada) y la firma con la sesión. Sus dobles van aquí, con doMock, para no tocar los de arriba.
 */
describe("GET /panel/mensajes/foto/[id]", () => {
  const FOTO_P = "6a7b8c9d-0e1f-4a2b-8c3d-4e5f6a7b8c9d";
  const CONV_P = "0f1e2d3c-4b5a-4968-8776-655443322110";
  const RUTA_P = `${CONV_P}/${FOTO_P}.webp`;
  const FIRMADA_P = `http://127.0.0.1:54331/storage/v1/object/sign/mensajes/${RUTA_P}?token=p`;
  const p = {
    esPersonal: vi.fn(),
    from: vi.fn(),
    fila: vi.fn(),
    bucket: vi.fn(),
    createSignedUrl: vi.fn(),
    filtros: [] as unknown[][],
  };
  let fotoPanel: typeof import("@/app/panel/mensajes/foto/[id]/route").GET;
  const pedirPanel = (id: string) =>
    fotoPanel(new Request(`http://localhost/panel/mensajes/foto/${id}`), { params: Promise.resolve({ id }) });

  beforeAll(async () => {
    const consulta = {
      select(...a: unknown[]) {
        p.filtros.push(["select", ...a]);
        return consulta;
      },
      eq(...a: unknown[]) {
        p.filtros.push(["eq", ...a]);
        return consulta;
      },
      not(...a: unknown[]) {
        p.filtros.push(["not", ...a]);
        return consulta;
      },
      maybeSingle: () => p.fila(),
    };
    p.from.mockImplementation(() => consulta);
    vi.resetModules();
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: async () => ({ from: p.from, storage: { from: p.bucket } }),
    }));
    vi.doMock("@/lib/datos/resultado-panel", () => ({ esPersonal: p.esPersonal }));
    ({ GET: fotoPanel } = await import("@/app/panel/mensajes/foto/[id]/route"));
  });
  afterAll(() => {
    vi.doUnmock("@/lib/supabase/server");
    vi.doUnmock("@/lib/datos/resultado-panel");
    vi.resetModules();
  });
  beforeEach(() => {
    p.filtros.length = 0;
    p.from.mockClear();
    p.esPersonal.mockReset().mockResolvedValue(true);
    p.fila.mockReset().mockResolvedValue({ data: { ruta: RUTA_P }, error: null });
    p.bucket.mockReset().mockReturnValue({ createSignedUrl: p.createSignedUrl });
    p.createSignedUrl.mockReset().mockResolvedValue({ data: { signedUrl: FIRMADA_P }, error: null });
  });

  it("con el rol: lee con la sesión la ruta de una foto confirmada y responde 302 a la URL firmada por 120 s, sin caché", async () => {
    const r = await pedirPanel(FOTO_P);
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe(FIRMADA_P);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(p.from).toHaveBeenCalledWith("mensajes_fotos");
    expect(p.filtros).toEqual([
      ["select", "ruta"],
      ["eq", "id", FOTO_P],
      ["not", "sha256", "is", null],
    ]);
    expect(p.bucket).toHaveBeenCalledWith("mensajes");
    expect(p.createSignedUrl).toHaveBeenCalledWith(RUTA_P, 120);
  });

  it("un id sin forma de uuid: 404 sin preguntar el rol", async () => {
    const r = await pedirPanel("../x");
    expect(r.status).toBe(404);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(p.esPersonal).not.toHaveBeenCalled();
  });

  it("sin el rol (el almacén, una clienta o nadie): 403 sin leer nada", async () => {
    p.esPersonal.mockResolvedValue(false);
    const r = await pedirPanel(FOTO_P);
    expect(r.status).toBe(403);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(p.from).not.toHaveBeenCalled();
    expect(p.createSignedUrl).not.toHaveBeenCalled();
  });

  it("sin fila (no existe o no se ha confirmado): 404; la lectura falla: 500; la firma falla: 502", async () => {
    p.fila.mockResolvedValue({ data: null, error: null });
    expect((await pedirPanel(FOTO_P)).status).toBe(404);
    p.fila.mockResolvedValue({ data: null, error: { message: "timeout" } });
    expect((await pedirPanel(FOTO_P)).status).toBe(500);
    p.fila.mockResolvedValue({ data: { ruta: RUTA_P }, error: null });
    p.createSignedUrl.mockResolvedValue({ data: null, error: { message: "x" } });
    const r = await pedirPanel(FOTO_P);
    expect(r.status).toBe(502);
    expect(r.headers.get("cache-control")).toBe("no-store");
  });
});
