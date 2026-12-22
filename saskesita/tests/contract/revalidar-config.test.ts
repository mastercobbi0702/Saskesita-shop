import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { revalidateTagMock } = vi.hoisted(() => ({ revalidateTagMock: vi.fn() }));
vi.mock("next/cache", () => ({ revalidateTag: revalidateTagMock }));

import { GET } from "@/app/api/cron/revalidar-config/route";

const pedir = (auth?: string) =>
  new Request("http://localhost/api/cron/revalidar-config", { headers: auth ? { authorization: auth } : {} });

beforeEach(() => {
  revalidateTagMock.mockReset();
  vi.stubEnv("CRON_SECRET", "cron-secreto");
});
afterEach(() => vi.unstubAllEnvs());

describe("/api/cron/revalidar-config · contrato", () => {
  it("sin CRON_SECRET → 503 y no invalida", async () => {
    vi.stubEnv("CRON_SECRET", "");
    expect((await GET(pedir("Bearer cron-secreto"))).status).toBe(503);
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });
  it("Bearer inválido → 401", async () => {
    expect((await GET(pedir("Bearer otro"))).status).toBe(401);
  });
  it("autorizado → invalida la etiqueta config de inmediato", async () => {
    const res = await GET(pedir("Bearer cron-secreto"));
    expect(res.status).toBe(200);
    expect(revalidateTagMock).toHaveBeenCalledWith("config", { expire: 0 });
  });
  // B7 T2: los documentos legales (`legal_*` de configuracion) y la versión vigente de los Términos
  // (terminos_versiones) se cachean con «legales». Un cambio por SQL (sembrar la suite encendida,
  // un script del runbook) tampoco debe tardar una hora en verse.
  it("autorizado → invalida también la etiqueta legales de inmediato", async () => {
    expect((await GET(pedir("Bearer cron-secreto"))).status).toBe(200);
    expect(revalidateTagMock).toHaveBeenCalledWith("legales", { expire: 0 });
  });
});
