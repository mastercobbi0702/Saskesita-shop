/**
 * 3i · Contrato de /panel/comprobantes/[id]/archivo (spec §3.8 «Rutas»):
 * sesión + es_personal, firma de 120 s y 302 con Cache-Control: no-store.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: m.createClient }));
vi.mock("@/lib/avisos/procesar", () => ({ procesarAvisos: vi.fn() }));
vi.mock("@/lib/observabilidad", () => ({ capturarError: vi.fn() }));

import { GET } from "@/app/panel/comprobantes/[id]/archivo/route";

const ID = "44444444-4444-4444-8444-444444444444";
const RUTA = `pedidos/p/g/${ID}.pdf`;
const FIRMADA = `http://127.0.0.1:55331/storage/v1/object/sign/comprobantes/${RUTA}?token=t`;

function falso({
  personal = true,
  fila = { archivo_url: RUTA } as { archivo_url: string | null } | null,
  errorLectura = null as { message: string } | null,
  firma = FIRMADA as string | null,
} = {}) {
  const createSignedUrl = vi.fn(async () =>
    firma ? { data: { signedUrl: firma }, error: null } : { data: null, error: { message: "x" } },
  );
  const eq = vi.fn(() => consulta);
  const consulta = {
    select: () => consulta,
    eq,
    maybeSingle: async () => ({ data: fila, error: errorLectura }),
  };
  const cliente = {
    rpc: vi.fn(async (_nombre: string, _args?: unknown) => ({ data: personal, error: null })),
    from: vi.fn(() => consulta),
    storage: { from: vi.fn(() => ({ createSignedUrl })) },
  };
  return { cliente, createSignedUrl, eq };
}

function pedir(id = ID) {
  return GET(new Request(`http://localhost/panel/comprobantes/${id}/archivo`), {
    params: Promise.resolve({ id }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("GET /panel/comprobantes/[id]/archivo", () => {
  it("al personal le responde 302 sin caché hacia una firma de 120 s", async () => {
    const f = falso();
    m.createClient.mockResolvedValue(f.cliente);
    const r = await pedir();
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe(FIRMADA);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(f.createSignedUrl).toHaveBeenCalledWith(RUTA, 120);
  });

  it("revisa es_personal con los dos roles del personal y lee SOLO el comprobante pedido (.eq id)", async () => {
    const f = falso();
    m.createClient.mockResolvedValue(f.cliente);
    await pedir();
    expect(f.cliente.rpc).toHaveBeenCalledWith("es_personal", { p_roles: ["administradora", "auxiliar"] });
    expect(f.cliente.from).toHaveBeenCalledWith("comprobantes");
    expect(f.eq).toHaveBeenCalledWith("id", ID);
  });

  it("sin rol de administradora o auxiliar responde 403 y no lee el comprobante", async () => {
    const f = falso({ personal: false });
    m.createClient.mockResolvedValue(f.cliente);
    const r = await pedir();
    expect(r.status).toBe(403);
    expect(f.cliente.from).not.toHaveBeenCalled();
  });

  it("un id que no es UUID responde 404 sin abrir sesión", async () => {
    const r = await pedir("../../etc");
    expect(r.status).toBe(404);
    expect(m.createClient).not.toHaveBeenCalled();
  });

  it("un comprobante sin archivo («Lo vi en mi banco») responde 404", async () => {
    m.createClient.mockResolvedValue(falso({ fila: { archivo_url: null } }).cliente);
    expect((await pedir()).status).toBe(404);
  });

  it("si la lectura falla responde 500, no 404", async () => {
    m.createClient.mockResolvedValue(falso({ fila: null, errorLectura: { message: "caída" } }).cliente);
    expect((await pedir()).status).toBe(500);
  });

  it("si Storage no firma responde 502", async () => {
    m.createClient.mockResolvedValue(falso({ firma: null }).cliente);
    const r = await pedir();
    expect(r.status).toBe(502);
    expect(r.headers.get("cache-control")).toBe("no-store");
  });
});
