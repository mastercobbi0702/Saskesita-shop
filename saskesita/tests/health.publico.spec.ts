import { test, expect } from "./fixtures";

/**
 * Endpoint de salud (`GET /api/health`, SRE-04), sin sesión.
 *
 * Con la Supabase local ARRIBA debe responder 200 con la forma exacta
 * `{ status: "ok", checks: { db: "ok" }, ts }` y sin filtrar detalles
 * internos (mensajes de error, SQL, etc.). Solo lectura: no muta nada.
 */

test.describe("Salud (/api/health)", () => {
  test("responde 200 con status ok, db ok y timestamp ISO", async ({
    request,
  }) => {
    const respuesta = await request.get("/api/health");
    expect(respuesta.status()).toBe(200);

    const cuerpo = (await respuesta.json()) as {
      status: string;
      checks: { db: string };
      ts: string;
    };
    expect(cuerpo.status).toBe("ok");
    expect(cuerpo.checks).toEqual({ db: "ok" });

    // `ts` es un timestamp ISO 8601 válido (refleja el momento REAL del check).
    expect(cuerpo.ts).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
    expect(Number.isNaN(new Date(cuerpo.ts).getTime())).toBe(false);
  });

  test("no expone detalles internos: solo status, checks y ts", async ({
    request,
  }) => {
    const respuesta = await request.get("/api/health");
    const cuerpo = (await respuesta.json()) as Record<string, unknown>;

    // Forma cerrada de la respuesta: nada de mensajes de error ni SQL.
    expect(Object.keys(cuerpo).sort()).toEqual(["checks", "status", "ts"]);
    expect(Object.keys(cuerpo.checks as Record<string, unknown>)).toEqual([
      "db",
    ]);
  });
});
