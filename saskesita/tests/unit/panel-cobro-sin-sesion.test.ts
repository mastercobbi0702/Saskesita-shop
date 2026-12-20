/**
 * B7 T1 (ronda 1): `tests/helpers/panel-cobro.ts` falla al importarse sin
 * `tests/.auth/admin.json` cuando `EXIGIR_SESION=1`, para que las specs de Playwright no
 * se salten el panel. Pero también lo importan suites de Vitest (sin-intentos-0047,
 * cambiar-a-saldo y reembolsos-admin, estas dos por `reembolsos-e2e.ts`), y en el CI
 * nocturno `npm run test:db` corre ANTES del proyecto setup que crea esa sesión: ahí la
 * revisión no aplica (Vitest no usa la sesión del navegador).
 *
 * Se simula la carpeta sin sesión con `existsSync` y se dan URL y claves de mentira:
 * importar el ayudante crea clientes de Supabase, pero no se conecta a nada.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.doUnmock("node:fs");
  vi.resetModules();
});

/** Importa panel-cobro desde una carpeta sin `tests/.auth/admin.json`. */
async function importarSinSesionDeAdmin() {
  vi.stubEnv("SUPABASE_TEST_URL", "http://127.0.0.1:9");
  vi.stubEnv("SUPABASE_TEST_ANON_KEY", "clave-anonima-de-mentira");
  vi.stubEnv("SUPABASE_TEST_SERVICE_ROLE_KEY", "clave-de-servicio-de-mentira");
  vi.stubEnv("EXIGIR_SESION", "1");
  vi.resetModules();
  vi.doMock("node:fs", async (original) => {
    const fs = await original<typeof import("node:fs")>();
    const existsSync = (ruta: Parameters<typeof fs.existsSync>[0]) =>
      !String(ruta).endsWith("admin.json") && fs.existsSync(ruta);
    return { ...fs, default: { ...fs, existsSync }, existsSync };
  });
  return import("../helpers/panel-cobro");
}

describe("Unit · panel-cobro sin la sesión de admin y con EXIGIR_SESION=1", () => {
  it("en Vitest se importa sin lanzar (test:db corre antes del proyecto setup)", async () => {
    const modulo = await importarSinSesionDeAdmin();
    expect(modulo.HAY_SESION_ADMIN).toBe(false);
    expect(modulo.ESTADO_SESION).toEqual({ cookies: [], origins: [] });
  });

  it("en Playwright (sin VITEST) falla al importarse con el mensaje que dice cómo arreglarlo", async () => {
    vi.stubEnv("VITEST", "");
    await expect(importarSinSesionDeAdmin()).rejects.toThrow(
      "Falta la sesión de admin (tests/.auth/admin.json): corre node scripts/sembrar-qa.mjs y el proyecto setup",
    );
  });
});
