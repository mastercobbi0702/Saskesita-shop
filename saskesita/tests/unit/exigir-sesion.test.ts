/**
 * B7 T1 (decisión B7-D2): sin sesión o sin credenciales, una prueba se salta en
 * local, pero con `EXIGIR_SESION=1` (el CI nocturno) falla con un mensaje claro.
 * Así una corrida «en verde» no puede haberse saltado el panel ni Mi cuenta.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { decidirSinSesion, exigirOSaltar } from "../helpers/sesion";

function pruebaFalsa() {
  const saltos: Array<[boolean, string]> = [];
  return { saltos, skip: (condicion: boolean, motivo: string) => void saltos.push([condicion, motivo]) };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Unit · decidirSinSesion", () => {
  it("con sesión corre, se exija o no", () => {
    expect(decidirSinSesion({ hay: true })).toBe("correr");
    expect(decidirSinSesion({ hay: true, exigir: true })).toBe("correr");
  });

  it("sin sesión y sin exigirla, se salta", () => {
    expect(decidirSinSesion({ hay: false, exigir: false })).toBe("saltar");
  });

  it("sin sesión y exigiéndola, falla", () => {
    expect(decidirSinSesion({ hay: false, exigir: true })).toBe("fallar");
  });
});

describe("Unit · exigirOSaltar lee EXIGIR_SESION", () => {
  it("sin EXIGIR_SESION y sin sesión, salta con el motivo", () => {
    vi.stubEnv("EXIGIR_SESION", "");
    const t = pruebaFalsa();
    exigirOSaltar(t, false, "QA_CLIENTE_* en .env.test.local");
    expect(t.saltos).toEqual([[true, "Falta QA_CLIENTE_* en .env.test.local"]]);
  });

  it("con EXIGIR_SESION=1 y sin sesión, lanza el error que dice cómo arreglarlo", () => {
    vi.stubEnv("EXIGIR_SESION", "1");
    const t = pruebaFalsa();
    expect(() => exigirOSaltar(t, false, "QA_ADMIN_* en .env.test.local")).toThrow(
      "Falta QA_ADMIN_* en .env.test.local: corre node scripts/sembrar-qa.mjs y el proyecto setup",
    );
    expect(t.saltos).toEqual([]);
  });

  it("con sesión no salta ni lanza, aunque se exija", () => {
    vi.stubEnv("EXIGIR_SESION", "1");
    const t = pruebaFalsa();
    exigirOSaltar(t, true, "QA_ADMIN_* en .env.test.local");
    expect(t.saltos).toEqual([]);
  });
});

describe("Unit · credencialesPresentes con EXIGIR_SESION", () => {
  it("sin la Supabase local dice «no» en local y lanza si se exige", async () => {
    // URL vacía: la variable de prueba manda sobre .env.local (helpers/entorno.ts).
    vi.stubEnv("SUPABASE_TEST_URL", "");
    vi.resetModules();
    const { credencialesPresentes } = await import("../helpers/entorno");

    vi.stubEnv("EXIGIR_SESION", "");
    expect(credencialesPresentes()).toBe(false);

    vi.stubEnv("EXIGIR_SESION", "1");
    expect(() => credencialesPresentes()).toThrow(
      /^Falta la Supabase local .*: corre node scripts\/sembrar-qa\.mjs y el proyecto setup$/,
    );
  });
});
