import { test, expect } from "./fixtures";

/**
 * Endpoint de salud (`GET /api/health`, SRE-04 · C-042), sin sesión.
 *
 * Con la Supabase local ARRIBA debe responder 200 verificando el CAMINO DEL
 * DINERO —no solo la BD—: `db`, `checkout` (RPC de config), `catalogo` y
 * `modelo_catalogo` (M1 leído como anónimo) en "ok", más `pagos`
 * (informativo). Sin filtrar detalles internos. Solo lectura.
 */

test.describe("Salud (/api/health)", () => {
  test("responde 200 verificando db, checkout y catalogo", async ({
    request,
  }) => {
    const respuesta = await request.get("/api/health");
    expect(respuesta.status()).toBe(200);

    const cuerpo = (await respuesta.json()) as {
      status: string;
      checks: {
        db: string;
        checkout: string;
        catalogo: string;
        modelo_catalogo: string;
        busqueda_catalogo: string;
        pagos: string;
      };
      ts: string;
    };
    expect(cuerpo.status).toBe("ok");
    expect(cuerpo.checks.db).toBe("ok");
    // C-042: el health verifica que la ruta de cobro y el catálogo respondan.
    expect(cuerpo.checks.checkout).toBe("ok");
    expect(cuerpo.checks.catalogo).toBe("ok");
    // Fase 7a: el modelo de M1 visible como anónimo (sin él, 503).
    expect(cuerpo.checks.modelo_catalogo).toBe("ok");
    // Fase 7b: buscar_catalogo ejecutable como anónimo (sin ella, 503).
    expect(cuerpo.checks.busqueda_catalogo).toBe("ok");
    // `pagos` es informativo: "ok" o "sin_configurar" (ambos válidos).
    expect(["ok", "sin_configurar"]).toContain(cuerpo.checks.pagos);

    expect(cuerpo.ts).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
    expect(Number.isNaN(new Date(cuerpo.ts).getTime())).toBe(false);
  });

  test("no expone detalles internos: solo status, checks, esquema, activo y ts", async ({
    request,
  }) => {
    const respuesta = await request.get("/api/health");
    const cuerpo = (await respuesta.json()) as Record<string, unknown>;

    // Forma cerrada de la respuesta: nada de mensajes de error ni SQL. Desde
    // la fase 3 lleva la versión del esquema y si la tienda nueva está activa;
    // `commit` solo sale con el Bearer del cron.
    expect(Object.keys(cuerpo).sort()).toEqual([
      "activo",
      "checks",
      "esquema",
      "status",
      "ts",
    ]);
    expect(cuerpo.esquema).toBe(36);
    expect(typeof cuerpo.activo).toBe("boolean");
    expect(
      Object.keys(cuerpo.checks as Record<string, unknown>).sort(),
    ).toEqual([
      "busqueda_catalogo",
      "catalogo",
      "checkout",
      "db",
      "modelo_catalogo",
      "pagos",
    ]);
  });
});
