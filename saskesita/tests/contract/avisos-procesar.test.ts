/**
 * Contrato del trabajador de avisos y de /api/avisos/procesar (§12 Contract):
 * 503/401, reintento con el mismo cuerpo e Idempotency-Key, 409 (solo invalid_idempotent_request = enviado),
 * caducidad, sin token para la tienda ni para correo_corregido ni envio_corregido, y nunca se
 * registra el HTML ni el token. No toca la BD: simula el cliente admin y Resend.
 */
import { createHash, createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderCompleto } from "../fixtures/render-aviso";
import type { Render } from "@/lib/avisos/plantillas/componer";

vi.mock("server-only", () => ({}));
const { crearClienteAdminMock, capturarErrorMock } = vi.hoisted(() => ({
  crearClienteAdminMock: vi.fn(),
  capturarErrorMock: vi.fn(),
}));
vi.mock("@/lib/supabase/admin", () => ({ crearClienteAdmin: crearClienteAdminMock }));
vi.mock("@/lib/observabilidad", () => ({ capturarError: capturarErrorMock }));

import { procesarAvisos } from "@/lib/avisos/procesar";
import { GET, POST } from "@/app/api/avisos/procesar/route";

const SECRETO = "secreto-enlaces-de-prueba";
const SITIO = "https://saskesitashop.com.mx";
const TOKEN_41 = `skp_${createHmac("sha256", SECRETO).update("aviso:41").digest("base64url")}`;

function aviso(cambios: Record<string, unknown> = {}) {
  const tipo = (cambios.tipo as string) ?? "pago_verificado";
  return {
    id: 41,
    pedido_id: "00000000-0000-0000-0000-000000000001",
    tipo,
    para: "clienta",
    datos: {},
    render: renderCompleto({ tipo }),
    clave_idem: "estado:x:pagado:1",
    creado_en: new Date().toISOString(),
    caduca_en: new Date(Date.now() + 3600e3).toISOString(),
    enviar_desde: new Date().toISOString(),
    tomado_en: new Date().toISOString(),
    enviado_en: null,
    intentos: 1,
    ultimo_error: null,
    descartado_en: null,
    rebotado_en: null,
    ...cambios,
  };
}

/** Comprobantes del pago que lee el trabajador para el faltante vigente (B3-bis T23). */
type FilaComprobante = { ronda: number; estado_revision: string; faltante: number | null };

function fakeAdmin(avisos: unknown[], comprobantes: FilaComprobante[] = [], errorComprobantes: unknown = null) {
  const lecturas: { tabla: string; columnas: string; filtro: [string, unknown] }[] = [];
  return {
    // `_args` tipa el 2.º argumento de mock.calls (tsc revisa también tests/).
    rpc: vi.fn(async (fn: string, _args?: Record<string, unknown>) =>
      fn === "tomar_avisos" ? { data: avisos, error: null } : { data: { ok: true }, error: null },
    ),
    lecturas,
    from: vi.fn((tabla: string) => ({
      select: (columnas: string) => ({
        eq: async (columna: string, valor: unknown) => {
          lecturas.push({ tabla, columnas, filtro: [columna, valor] });
          return errorComprobantes ? { data: null, error: errorComprobantes } : { data: comprobantes, error: null };
        },
      }),
    })),
  };
}
const llamadas = (sb: ReturnType<typeof fakeAdmin>, fn: string) =>
  sb.rpc.mock.calls.filter((c) => c[0] === fn).map((c) => c[1] as Record<string, unknown>);

function resend(...estados: (number | [number, string])[]) {
  const f = vi.fn(async () => {
    const e = estados.shift() ?? 200;
    const [status, nombre] = typeof e === "number" ? [e, null] : e;
    // Los errores de Resend traen su código en `name` (409: invalid_idempotent_request, concurrent_idempotent_requests).
    const cuerpo = nombre ? { statusCode: status, name: nombre, message: "x" } : { id: "re_1" };
    return new Response(JSON.stringify(cuerpo), { status });
  });
  vi.stubGlobal("fetch", f);
  return f;
}
const pedir = (auth?: string) =>
  new Request("http://localhost/api/avisos/procesar", { headers: auth ? { authorization: auth } : {} });

beforeEach(() => {
  vi.stubEnv("RESEND_API_KEY", "re_prueba");
  vi.stubEnv("SK_SECRETO_ENLACES", SECRETO);
  vi.stubEnv("CRON_SECRET", "cron-secreto");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", SITIO);
  crearClienteAdminMock.mockReset();
  capturarErrorMock.mockReset();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("/api/avisos/procesar · contrato", () => {
  it("sin CRON_SECRET queda cerrado (503)", async () => {
    vi.stubEnv("CRON_SECRET", "");
    expect((await GET(pedir("Bearer cron-secreto"))).status).toBe(503);
  });
  it("Bearer inválido → 401", async () => {
    expect((await POST(pedir("Bearer otro"))).status).toBe(401);
  });
  it("GET y POST autorizados → 200 con el conteo", async () => {
    crearClienteAdminMock.mockReturnValue(fakeAdmin([]));
    for (const h of [GET, POST]) {
      const res = await h(pedir("Bearer cron-secreto"));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true, enviados: 0, fallidos: 0 });
    }
  });
});

describe("procesarAvisos · contrato", () => {
  it("sin SK_SECRETO_ENLACES (o sin Resend) no toma avisos", async () => {
    const sb = fakeAdmin([aviso()]);
    crearClienteAdminMock.mockReturnValue(sb);
    vi.stubEnv("SK_SECRETO_ENLACES", "");
    expect(await procesarAvisos()).toEqual({ enviados: 0, fallidos: 0 });
    vi.stubEnv("SK_SECRETO_ENLACES", SECRETO);
    vi.stubEnv("RESEND_API_KEY", "");
    expect(await procesarAvisos()).toEqual({ enviados: 0, fallidos: 0 });
    expect(sb.rpc).not.toHaveBeenCalled();
  });

  it("envía con Idempotency-Key, registra el hash del token y marca ok", async () => {
    const sb = fakeAdmin([aviso()]);
    crearClienteAdminMock.mockReturnValue(sb);
    const f = resend(200);
    expect(await procesarAvisos({ limite: 5, pedidoId: "p" })).toEqual({ enviados: 1, fallidos: 0 });
    expect(llamadas(sb, "tomar_avisos")[0]).toEqual({ p_limite: 5, p_pedido_id: "p" });
    expect(llamadas(sb, "registrar_acceso_aviso")[0]).toEqual({
      p_aviso_id: 41,
      p_token_hash: `\\x${createHash("sha256").update(TOKEN_41).digest("hex")}`,
    });
    const [, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>)["Idempotency-Key"]).toBe("aviso-41");
    const cuerpo = JSON.parse(String(init.body));
    expect(cuerpo.to).toEqual(["ana@ejemplo.test"]);
    expect(cuerpo.subject).not.toContain("skp_");
    expect(cuerpo.html).toContain(`${SITIO}/p/${TOKEN_41}`);
    expect(cuerpo.text).toContain(`${SITIO}/p/${TOKEN_41}`);
    expect(cuerpo.reply_to).toBe("hola@ejemplo.test");
    expect(llamadas(sb, "marcar_aviso")[0]).toEqual({ p_id: 41, p_resultado: "ok", p_error: undefined });
  });

  it("el reintento lleva exactamente el mismo cuerpo y la misma llave", async () => {
    crearClienteAdminMock.mockReturnValue(fakeAdmin([aviso()]));
    const f = resend(500, 200);
    expect(await procesarAvisos()).toEqual({ enviados: 0, fallidos: 1 });
    expect(await procesarAvisos()).toEqual({ enviados: 1, fallidos: 0 });
    const [a, b] = f.mock.calls as unknown as [string, RequestInit][];
    expect(b[1].body).toBe(a[1].body);
    expect((b[1].headers as Record<string, string>)["Idempotency-Key"]).toBe(
      (a[1].headers as Record<string, string>)["Idempotency-Key"],
    );
  });

  it("409 invalid_idempotent_request (misma llave, otro contenido: ya se aceptó antes) cuenta como enviado", async () => {
    const sb = fakeAdmin([aviso()]);
    crearClienteAdminMock.mockReturnValue(sb);
    resend([409, "invalid_idempotent_request"]);
    expect(await procesarAvisos()).toEqual({ enviados: 1, fallidos: 0 });
    expect(llamadas(sb, "marcar_aviso")[0].p_resultado).toBe("ok");
  });

  it("409 concurrent_idempotent_requests queda para reintento: ni enviado ni fallo definitivo", async () => {
    const sb = fakeAdmin([aviso()]);
    crearClienteAdminMock.mockReturnValue(sb);
    resend([409, "concurrent_idempotent_requests"]);
    expect(await procesarAvisos()).toEqual({ enviados: 0, fallidos: 0 });
    // 'error' reprograma con espera (marcar_aviso); 'descartar' lo daría por perdido.
    expect(llamadas(sb, "marcar_aviso")).toEqual([
      { p_id: 41, p_resultado: "error", p_error: "http_409_concurrent_idempotent_requests" },
    ]);
  });

  it("cualquier otro 409 (otro código o sin código) ya no cuenta como enviado: se reintenta", async () => {
    for (const e of [[409, "otro_conflicto"], 409] as const) {
      const sb = fakeAdmin([aviso()]);
      crearClienteAdminMock.mockReturnValue(sb);
      resend(e as number | [number, string]);
      expect(await procesarAvisos()).toEqual({ enviados: 0, fallidos: 1 });
      expect(llamadas(sb, "marcar_aviso")[0]).toMatchObject({ p_resultado: "error", p_error: "http_409" });
    }
  });

  it("un 500 marca error sin el token ni el HTML, y nada de eso llega a los logs", async () => {
    const espias = (["log", "warn", "error"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    const sb = fakeAdmin([aviso()]);
    crearClienteAdminMock.mockReturnValue(sb);
    resend(500);
    await procesarAvisos();
    const error = String(llamadas(sb, "marcar_aviso")[0].p_error);
    expect(error).toBe("http_500");
    const todo = espias.flatMap((e) => e.mock.calls.flat().map(String)).join("\n");
    expect(todo).not.toContain("skp_");
    expect(todo).not.toMatch(/<!DOCTYPE|<html|<table/i);
  });

  it("lo caducado se descarta sin enviarse", async () => {
    const sb = fakeAdmin([aviso({ caduca_en: new Date(Date.now() - 1000).toISOString() })]);
    crearClienteAdminMock.mockReturnValue(sb);
    const f = resend(200);
    await procesarAvisos();
    expect(f).not.toHaveBeenCalled();
    expect(llamadas(sb, "marcar_aviso")[0]).toMatchObject({ p_resultado: "descartar", p_error: "caducado" });
  });

  it("un tipo sin plantilla o sin destinatarios se descarta", async () => {
    const sb = fakeAdmin([
      aviso({ id: 50, tipo: "desconocido" }),
      aviso({ id: 51, render: renderCompleto({ para: [] }) }),
    ]);
    crearClienteAdminMock.mockReturnValue(sb);
    resend(200);
    await procesarAvisos();
    expect(llamadas(sb, "marcar_aviso")).toEqual([
      { p_id: 50, p_resultado: "descartar", p_error: "sin_plantilla" },
      { p_id: 51, p_resultado: "descartar", p_error: "sin_destinatario" },
    ]);
  });

  it("a la tienda y en correo_corregido no se emite token", async () => {
    const sb = fakeAdmin([
      aviso({ id: 60, tipo: "tienda_comprobante", para: "tienda" }),
      aviso({ id: 61, tipo: "correo_corregido" }),
    ]);
    crearClienteAdminMock.mockReturnValue(sb);
    const f = resend(200, 200);
    await procesarAvisos();
    expect(llamadas(sb, "registrar_acceso_aviso")).toHaveLength(0);
    for (const [, init] of f.mock.calls as unknown as [string, RequestInit][]) {
      expect(String(init.body)).not.toContain("skp_");
    }
  });

  /**
   * Parte 2 (0052): el cliente admin con la fila CORREGIR_ENVIO de la bitácora (y nada en las demás tablas).
   * `fila` en null: la bitácora no la tiene; con `falla`, leer la bitácora responde ese error.
   */
  function adminConBitacora(
    avisos: unknown[],
    fila: Record<string, unknown> | null,
    falla: { code: string; message: string } | null = null,
  ) {
    const lecturas: [string, string, unknown][] = [];
    return {
      lecturas,
      rpc: vi.fn(async (fn: string, _args?: Record<string, unknown>) =>
        fn === "tomar_avisos" ? { data: avisos, error: null } : { data: { ok: true }, error: null },
      ),
      from: vi.fn((tabla: string) => ({
        select: (_columnas: string) => ({
          eq: async (columna: string, valor: unknown) => {
            lecturas.push([tabla, columna, valor]);
            if (tabla === "auditoria_pedidos" && falla) return { data: null, error: falla };
            return { data: tabla === "auditoria_pedidos" && fila ? [fila] : [], error: null };
          },
        }),
      })),
    };
  }
  const PEDIDO_0052 = "00000000-0000-0000-0000-000000000052";
  const renderEnvio = () => {
    const base = renderCompleto({ tipo: "envio_corregido" });
    return { ...base, datos: { auditoria_id: 77 }, pedido: { ...base.pedido!, id: PEDIDO_0052 } };
  };
  const FILA_0052 = {
    accion: "CORREGIR_ENVIO",
    registro_id: PEDIDO_0052,
    datos_despues: {
      direccion_envio: {
        nombre_destinatario: "Ana Corregida",
        calle: "Av. Nueva 22",
        ciudad: "Chilpancingo",
        estado: "Guerrero",
        cp: "39000",
        telefono: "7445551234",
      },
      telefono: "7445551234",
      motivo: "La clienta escribió mal su dirección",
    },
  };

  it("envio_corregido: la dirección nueva sale de la bitácora, con el teléfono enmascarado y sin token", async () => {
    const sb = adminConBitacora([aviso({ id: 70, pedido_id: PEDIDO_0052, tipo: "envio_corregido", render: renderEnvio() })], FILA_0052);
    crearClienteAdminMock.mockReturnValue(sb);
    const f = resend(200);
    await procesarAvisos();
    expect(sb.lecturas).toContainEqual(["auditoria_pedidos", "id", 77]);
    expect(sb.rpc.mock.calls.filter((c) => c[0] === "registrar_acceso_aviso")).toHaveLength(0);
    expect(f).toHaveBeenCalledTimes(1);
    const cuerpo = String((f.mock.calls[0] as unknown as [string, RequestInit])[1].body);
    expect(cuerpo).toContain("Av. Nueva 22");
    expect(cuerpo).toContain("termina en 1234");
    expect(cuerpo).not.toContain("7445551234");
    expect(cuerpo).not.toContain("skp_");
  });

  it("envio_corregido con una fila de la bitácora que no es de ese pedido no sale: queda con error", async () => {
    const sb = adminConBitacora(
      [aviso({ id: 71, pedido_id: PEDIDO_0052, tipo: "envio_corregido", render: renderEnvio() })],
      { ...FILA_0052, registro_id: "00000000-0000-0000-0000-000000000099" },
    );
    crearClienteAdminMock.mockReturnValue(sb);
    const f = resend(200);
    await procesarAvisos();
    expect(f).not.toHaveBeenCalled();
    expect(sb.rpc.mock.calls.filter((c) => c[0] === "marcar_aviso").map((c) => c[1])).toContainEqual(
      expect.objectContaining({ p_id: 71, p_resultado: "error" }),
    );
  });

  const sinSuFila: [string, Record<string, unknown> | null, { code: string; message: string } | null, string][] = [
    ["es de ese pedido pero de otra acción", { ...FILA_0052, accion: "CORREGIR_CORREO" }, null, "entrega_corregida otra_fila"],
    ["no existe", null, null, "entrega_corregida otra_fila"],
    [
      "no se puede leer",
      FILA_0052,
      { code: "42501", message: "permission denied for table auditoria_pedidos" },
      "entrega_corregida 42501",
    ],
  ];
  it.each(sinSuFila)(
    "envio_corregido no sale si la fila de la bitácora %s: queda con error y se reintenta",
    async (_caso, fila, falla, motivo) => {
      const sb = adminConBitacora(
        [aviso({ id: 72, pedido_id: PEDIDO_0052, tipo: "envio_corregido", render: renderEnvio() })],
        fila,
        falla,
      );
      crearClienteAdminMock.mockReturnValue(sb);
      const f = resend(200);
      await procesarAvisos();
      expect(sb.lecturas).toContainEqual(["auditoria_pedidos", "id", 77]);
      expect(f).not.toHaveBeenCalled();
      expect(sb.rpc.mock.calls.filter((c) => c[0] === "registrar_acceso_aviso")).toHaveLength(0);
      expect(sb.rpc.mock.calls.filter((c) => c[0] === "marcar_aviso").map((c) => c[1])).toEqual([
        { p_id: 72, p_resultado: "error", p_error: motivo },
      ]);
    },
  );

  it("si registrar_acceso_aviso responde {ok:false}, no envía un enlace muerto", async () => {
    const sb = {
      rpc: vi.fn(async (fn: string, _args?: Record<string, unknown>) =>
        fn === "tomar_avisos"
          ? { data: [aviso()], error: null }
          : fn === "registrar_acceso_aviso"
            ? { data: { ok: false, error: "SIN_ACCESO" }, error: null }
            : { data: null, error: null },
      ),
    };
    crearClienteAdminMock.mockReturnValue(sb);
    const f = resend(200);
    expect(await procesarAvisos()).toEqual({ enviados: 0, fallidos: 1 });
    expect(f).not.toHaveBeenCalled();
    const marca = sb.rpc.mock.calls.find((c) => c[0] === "marcar_aviso")?.[1] as Record<string, unknown>;
    expect(marca).toMatchObject({ p_resultado: "error", p_error: "registrar_acceso_aviso sin_acceso" });
  });

  it("una plantilla incompleta marca error (reintenta) y no envía", async () => {
    const sb = fakeAdmin([aviso({ tipo: "pedido_recibido", render: renderCompleto({ proveedor: {} }) })]);
    crearClienteAdminMock.mockReturnValue(sb);
    const f = resend(200);
    expect(await procesarAvisos()).toEqual({ enviados: 0, fallidos: 1 });
    expect(f).not.toHaveBeenCalled();
    expect(llamadas(sb, "marcar_aviso")[0].p_resultado).toBe("error");
  });
});

// B4 T5 (C/H3, D4; T&C 8.5 «te mandamos fotos»): el correo de una devolución con descuento por
// daño sale con las fotos adjuntas o no sale (se reintenta).
describe("procesarAvisos · devolución con descuento: las fotos del daño van adjuntas (B4 T5)", () => {
  const RUTAS = [
    "44444444-4444-4444-8444-444444444444/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg",
    "44444444-4444-4444-8444-444444444444/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.png",
  ];
  const recibida = (datos: Record<string, unknown>) =>
    aviso({
      tipo: "devolucion_recibida",
      datos,
      render: renderCompleto({ tipo: "devolucion_recibida", datos }),
    });
  const conDescuento = (fotos: unknown = RUTAS) =>
    recibida({
      devolucion_id: "44444444-4444-4444-8444-444444444444",
      compensacion_id: "c1",
      descuento_dano: 40,
      motivo_dano: "Rayón profundo en el frente",
      fotos,
    });

  /** El cliente falso con el bucket `devoluciones`; `falla` = la ruta cuya descarga falla. */
  function conBucket(avisos: unknown[], falla?: string) {
    const sb = fakeAdmin(avisos);
    const download = vi.fn(async (ruta: string) =>
      ruta === falla
        ? { data: null, error: { message: "Object not found" } }
        : { data: new Blob([Buffer.from(`bytes de ${ruta}`)]), error: null },
    );
    const desde = vi.fn((_bucket: string) => ({ download }));
    return { sb: { ...sb, storage: { from: desde } }, llamadasRpc: sb, download, desde };
  }
  const base64 = (ruta: string) => Buffer.from(`bytes de ${ruta}`).toString("base64");

  it("descarga cada foto del bucket «devoluciones» con el cliente de servicio y la adjunta", async () => {
    const { sb, download, desde } = conBucket([conDescuento()]);
    crearClienteAdminMock.mockReturnValue(sb);
    const f = resend(200);
    expect(await procesarAvisos()).toEqual({ enviados: 1, fallidos: 0 });
    expect(desde).toHaveBeenCalledWith("devoluciones");
    expect(download.mock.calls.map((c) => c[0])).toEqual(RUTAS);
    const cuerpo = JSON.parse(String((f.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(cuerpo.attachments).toEqual([
      { filename: "foto-del-dano-1.jpg", content: base64(RUTAS[0]) },
      { filename: "foto-del-dano-2.png", content: base64(RUTAS[1]) },
    ]);
    expect(cuerpo.text).toContain("Te adjuntamos las fotos del daño.");
  });

  it("si una descarga falla, marca error (se reintenta) y NO llama a Resend ni registra el enlace", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { sb, llamadasRpc } = conBucket([conDescuento()], RUTAS[1]);
    crearClienteAdminMock.mockReturnValue(sb);
    const f = resend(200);
    expect(await procesarAvisos()).toEqual({ enviados: 0, fallidos: 1 });
    expect(f).not.toHaveBeenCalled();
    expect(llamadas(llamadasRpc, "registrar_acceso_aviso")).toHaveLength(0);
    expect(llamadas(llamadasRpc, "marcar_aviso")[0]).toMatchObject({ p_resultado: "error" });
  });

  it("una ruta que no es texto tampoco sale: se reintenta", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { sb, llamadasRpc } = conBucket([conDescuento([RUTAS[0], 7])]);
    crearClienteAdminMock.mockReturnValue(sb);
    const f = resend(200);
    expect(await procesarAvisos()).toEqual({ enviados: 0, fallidos: 1 });
    expect(f).not.toHaveBeenCalled();
    expect(llamadas(llamadasRpc, "marcar_aviso")[0]).toMatchObject({ p_resultado: "error" });
  });

  it("sin fotos (recibida sin descuento) u otro tipo de aviso: no toca el almacenamiento ni adjunta", async () => {
    const { sb, desde } = conBucket([
      recibida({ devolucion_id: "d1", compensacion_id: "c1" }),
      aviso({ id: 42, datos: { fotos: RUTAS }, render: renderCompleto({ datos: { fotos: RUTAS } }) }),
    ]);
    crearClienteAdminMock.mockReturnValue(sb);
    const f = resend(200, 200);
    expect(await procesarAvisos()).toEqual({ enviados: 2, fallidos: 0 });
    expect(desde).not.toHaveBeenCalled();
    for (const [, init] of f.mock.calls as unknown as [string, RequestInit][]) {
      expect(JSON.parse(String(init.body))).not.toHaveProperty("attachments");
    }
  });
});

// B3-bis T23 (b): el `render` lo congela la BD sin el faltante vigente; el trabajador lo agrega al
// enviar, leyendo los comprobantes del pago con la regla única de «Mi pedido» y del panel.
describe("procesarAvisos · faltante vigente en los correos que piden pagar (B3-bis T23)", () => {
  const recordatorio = () =>
    aviso({
      tipo: "recordatorio_pago",
      datos: { pago_id: "pg1" },
      render: renderCompleto({ tipo: "recordatorio_pago", datos: { pago_id: "pg1" } }),
    });
  const incompletoYOtro: FilaComprobante[] = [
    { ronda: 1, estado_revision: "rechazado", faltante: 100 },
    { ronda: 2, estado_revision: "rechazado", faltante: null },
  ];

  it("recordatorio_pago tras un «monto incompleto» y otro rechazo: pide solo lo que falta", async () => {
    const sb = fakeAdmin([recordatorio()], incompletoYOtro);
    crearClienteAdminMock.mockReturnValue(sb);
    const f = resend(200);
    expect(await procesarAvisos()).toEqual({ enviados: 1, fallidos: 0 });
    expect(sb.lecturas).toEqual([
      { tabla: "comprobantes", columnas: "ronda, estado_revision, faltante", filtro: ["pago_id", "pg1"] },
    ]);
    const cuerpo = JSON.parse(String((f.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(cuerpo.text).toContain("Recuerda transferir los $100.00 que faltan.");
    expect(cuerpo.text).toContain("Paga $100.00 a:");
    expect(cuerpo.text).not.toContain("Paga $600.00");
  });

  it("sin rechazos de «monto incompleto», el recordatorio pide el total", async () => {
    crearClienteAdminMock.mockReturnValue(fakeAdmin([recordatorio()], [{ ronda: 1, estado_revision: "rechazado", faltante: null }]));
    const f = resend(200);
    await procesarAvisos();
    const cuerpo = JSON.parse(String((f.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(cuerpo.text).toContain("Paga $600.00 a:");
    expect(cuerpo.text).not.toContain("que faltan");
  });

  it("si no puede leer los comprobantes no manda el total: marca error y se reintenta", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const sb = fakeAdmin([recordatorio()], [], { code: "57014", message: "x" });
    crearClienteAdminMock.mockReturnValue(sb);
    const f = resend(200);
    expect(await procesarAvisos()).toEqual({ enviados: 0, fallidos: 1 });
    expect(f).not.toHaveBeenCalled();
    expect(llamadas(sb, "marcar_aviso")[0]).toMatchObject({ p_resultado: "error" });
  });

  it("los avisos que no piden pagar no leen comprobantes", async () => {
    const sb = fakeAdmin([aviso()], incompletoYOtro);
    crearClienteAdminMock.mockReturnValue(sb);
    resend(200);
    await procesarAvisos();
    expect(sb.from).not.toHaveBeenCalled();
  });
});

// P5·T2 (diseño 15.1; contrato 5.11): los dos correos del chat por el trabajador. La invitada recibe su
// enlace propio con #mensajes; la cuenta, /cuenta/mensajes sin token; la tienda, el botón al panel.
// `cuerpoDe` va a nivel de módulo (Ruling PF2 del orquestador): la reutiliza el describe de P5·T3.
const cuerpoDe = (f: ReturnType<typeof resend>) =>
  JSON.parse(String((f.mock.calls[0] as unknown as [string, RequestInit])[1].body)) as {
    to: string[];
    subject: string;
    html: string;
    text: string;
    reply_to?: string;
  };

describe("procesarAvisos · los correos del chat (0053, P5·T2)", () => {
  const CONV = "00000000-0000-4000-8000-0000000000c1";
  const renderChat = (tipo: string, datos: Record<string, unknown>, numero: string | null, conCuenta: boolean): Render => {
    const base = renderCompleto();
    return renderCompleto({
      tipo,
      para: [tipo === "tienda_mensaje_nuevo" ? "tienda@ejemplo.test" : "ana@ejemplo.test"],
      tienda: { ...base.tienda, whatsapp: null },
      datos: {
        conversacion_id: CONV,
        mensaje_id: 7,
        nombre: "Ana",
        pedido_numero: numero,
        ruta: null,
        tienda_primero: false,
        ...datos,
      },
      pedido: numero ? ({ id: "00000000-0000-0000-0000-000000000001", numero } as Render["pedido"]) : null,
      con_cuenta: conCuenta,
      terminos_vigentes: null,
      renglones: [],
      pago: null,
      datos_bancarios: null,
      preventa: null,
      compensaciones: [],
      devolucion: null,
      saldo: null,
      tiempos_entrega: null,
    });
  };

  it("te_contestamos de invitada: su enlace propio con #mensajes, «Leer la respuesta», sin «Ver mi pedido»", async () => {
    const sb = fakeAdmin([
      aviso({
        tipo: "te_contestamos",
        datos: { conversacion_id: CONV, mensaje_id: 7 },
        render: renderChat("te_contestamos", {}, "SK-01023", false),
      }),
    ]);
    crearClienteAdminMock.mockReturnValue(sb);
    const f = resend(200);
    expect(await procesarAvisos()).toEqual({ enviados: 1, fallidos: 0 });
    expect(llamadas(sb, "registrar_acceso_aviso")).toHaveLength(1);
    const cuerpo = cuerpoDe(f);
    expect(cuerpo.subject).toBe("Saskesita te contestó");
    expect(cuerpo.text).toContain(`Leer la respuesta: ${SITIO}/p/${TOKEN_41}#mensajes`);
    expect(cuerpo.html).toContain(`href="${SITIO}/p/${TOKEN_41}#mensajes"`);
    expect(cuerpo.text).not.toContain("Ver mi pedido");
    expect(cuerpo.text).not.toContain("WhatsApp");
  });

  it("te_contestamos de cuenta: sin pedido no registra enlace y el botón va a /cuenta/mensajes", async () => {
    const sb = fakeAdmin([
      aviso({
        tipo: "te_contestamos",
        pedido_id: null,
        datos: { conversacion_id: CONV, mensaje_id: 7 },
        render: renderChat("te_contestamos", { ruta: "/cuenta/mensajes" }, null, true),
      }),
    ]);
    crearClienteAdminMock.mockReturnValue(sb);
    const f = resend(200);
    expect(await procesarAvisos()).toEqual({ enviados: 1, fallidos: 0 });
    expect(llamadas(sb, "registrar_acceso_aviso")).toHaveLength(0);
    const cuerpo = cuerpoDe(f);
    expect(cuerpo.text).toContain(`Leer la respuesta: ${SITIO}/cuenta/mensajes`);
    expect(cuerpo.text).toContain("léelo en Mi cuenta → Mensajes.");
    expect(`${cuerpo.html}${cuerpo.text}`).not.toContain("skp_");
    expect(`${cuerpo.html}${cuerpo.text}`).not.toContain("/p/");
  });

  it("tienda_mensaje_nuevo: a la tienda, sin token ni reply_to, con el botón al panel", async () => {
    const sb = fakeAdmin([
      aviso({
        id: 42,
        tipo: "tienda_mensaje_nuevo",
        para: "tienda",
        datos: { conversacion_id: CONV, mensaje_id: 7 },
        render: renderChat("tienda_mensaje_nuevo", { ruta: `/panel/mensajes/${CONV}` }, "SK-01023", false),
      }),
    ]);
    crearClienteAdminMock.mockReturnValue(sb);
    const f = resend(200);
    expect(await procesarAvisos()).toEqual({ enviados: 1, fallidos: 0 });
    expect(llamadas(sb, "registrar_acceso_aviso")).toHaveLength(0);
    const cuerpo = cuerpoDe(f);
    expect(cuerpo.to).toEqual(["tienda@ejemplo.test"]);
    expect(cuerpo.subject).toBe("Tienes un mensaje nuevo de Ana (pedido SK-01023)");
    expect(cuerpo.text).toContain(`Abrir en el panel: ${SITIO}/panel/mensajes/${CONV}`);
    expect(cuerpo.reply_to).toBeUndefined();
    expect(`${cuerpo.html}${cuerpo.text}`).not.toContain("skp_");
  });
});

// P5·T3 (diseño 13.3, «Cómo lleva cada correo al chat»; 15.1): el recordatorio de quien ya no puede
// subir lleva «Escribir un mensaje»: a #mensajes con su enlace propio o, si el pedido es de una cuenta,
// a «Mi cuenta → Mensajes» con su pedido.
describe("procesarAvisos · botonChat del recordatorio sin subida (0053, P5·T3)", () => {
  const sinSubida = (cambios: Partial<Render> = {}) =>
    aviso({
      tipo: "recordatorio_pago",
      datos: { pago_id: "pg1", sin_subida: true },
      render: renderCompleto({ tipo: "recordatorio_pago", datos: { pago_id: "pg1", sin_subida: true }, ...cambios }),
    });

  it("de invitada: «Escribir un mensaje» con su enlace propio y #mensajes, en lugar de «Ver mi pedido»", async () => {
    crearClienteAdminMock.mockReturnValue(fakeAdmin([sinSubida()]));
    const f = resend(200);
    expect(await procesarAvisos()).toEqual({ enviados: 1, fallidos: 0 });
    const { html, text } = cuerpoDe(f);
    expect(text).toContain(`Escribir un mensaje: ${SITIO}/p/${TOKEN_41}#mensajes`);
    expect(html).toContain(`href="${SITIO}/p/${TOKEN_41}#mensajes"`);
    expect(text).not.toContain("Ver mi pedido");
  });

  it("con con_cuenta: a /cuenta/mensajes?pedido=… y el correo no trae /p/", async () => {
    crearClienteAdminMock.mockReturnValue(fakeAdmin([sinSubida({ con_cuenta: true })]));
    const f = resend(200);
    expect(await procesarAvisos()).toEqual({ enviados: 1, fallidos: 0 });
    const { html, text } = cuerpoDe(f);
    expect(text).toContain(`Escribir un mensaje: ${SITIO}/cuenta/mensajes?pedido=SK-01023`);
    expect(html).toContain(`href="${SITIO}/cuenta/mensajes?pedido=SK-01023"`);
    expect(`${html}${text}`).not.toContain("/p/");
  });
});
