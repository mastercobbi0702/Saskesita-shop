/**
 * 3j · Contrato de Configuración (acciones-config.ts): lista blanca, mezcla de
 * sub-claves, bitácora con la actora, compuertas de Mercado Pago, reglas
 * legales, pruebas de correo y días inhábiles. Sin BD.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({
  createClient: vi.fn(),
  crearClienteAdmin: vi.fn(),
  exigirMismoOrigen: vi.fn(),
  obtenerUsuarioAdmin: vi.fn(),
  updateTag: vi.fn(),
  after: vi.fn(),
  capturarError: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: m.createClient }));
vi.mock("@/lib/supabase/admin", () => ({ crearClienteAdmin: m.crearClienteAdmin }));
vi.mock("@/lib/seguridad/origen", () => ({ exigirMismoOrigen: m.exigirMismoOrigen }));
vi.mock("@/lib/auth/roles", () => ({ obtenerUsuarioAdmin: m.obtenerUsuarioAdmin }));
vi.mock("next/cache", () => ({ updateTag: m.updateTag }));
vi.mock("next/server", () => ({ after: m.after }));
vi.mock("@/lib/avisos/procesar", () => ({ procesarAvisos: vi.fn() }));
vi.mock("@/lib/observabilidad", () => ({ capturarError: m.capturarError }));

import {
  agregarDiaInhabilAction,
  enviarPruebaCorreoAction,
  guardarConfigAction,
  guardarReglasLegalesAction,
  publicarTerminosAction,
} from "@/lib/datos/acciones-config";
import { clienteFalso, type RespuestaRpc } from "../helpers/panel-falso";

/** Sesión falsa: `configuracion` devuelve `actuales[clave]` y guarda con `upsert`. */
function sesion(actuales: Record<string, unknown> = {}, rpcs: Record<string, RespuestaRpc> = {}) {
  const base = clienteFalso(rpcs);
  const upsert = vi.fn(async () => ({ error: null }));
  const from = vi.fn(() => ({
    select: () => ({
      eq: (_columna: string, clave: string) => ({
        maybeSingle: async () => ({ data: clave in actuales ? { valor: actuales[clave] } : null, error: null }),
      }),
    }),
    upsert,
  }));
  const sb = {
    rpc: base.rpc,
    from,
    auth: { getUser: async () => ({ data: { user: { id: "uid-jefa" } }, error: null }) },
  };
  m.createClient.mockResolvedValue(sb);
  return { sb, upsert };
}

function bitacora() {
  const insert = vi.fn(async () => ({ error: null }));
  m.crearClienteAdmin.mockReturnValue({ from: vi.fn(() => ({ insert })) });
  return insert;
}

const PROVEEDOR = {
  nombre_comercial: "Saskesita",
  tipo_persona: "moral",
  titular_o_razon_social: "Saskesita SA de CV",
  rfc: "abc800101ab1",
  domicilio: { calle: "Costera", numero: "100", colonia: "Centro", cp: "39300", municipio: "Acapulco", estado: "Guerrero" },
  telefono: "744-123-4567",
  correo: "hola@saskesita.com.mx",
};

beforeEach(() => {
  vi.clearAllMocks();
  m.obtenerUsuarioAdmin.mockResolvedValue({ nombre: "Jefa", rol: "administradora", activo: true });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("guardarConfigAction", () => {
  it("sin ser administradora no escribe", async () => {
    m.obtenerUsuarioAdmin.mockResolvedValue({ nombre: "Aux", rol: "auxiliar", activo: true });
    const { upsert } = sesion();
    expect(await guardarConfigAction("horario_atencion", { texto: "lunes a viernes" })).toEqual({
      ok: false,
      error: "No tienes permiso para esta acción.",
    });
    expect(upsert).not.toHaveBeenCalled();
    expect(m.exigirMismoOrigen).toHaveBeenCalledTimes(1);
  });

  it("pedido_confiable no se escribe desde el panel (es del encendido)", async () => {
    const { upsert } = sesion();
    expect(await guardarConfigAction("pedido_confiable", { activo: true })).toEqual({
      ok: false,
      error: "Clave de configuración no válida.",
    });
    expect(upsert).not.toHaveBeenCalled();
  });

  it("el proveedor incompleto no se guarda; completo se guarda normalizado y con bitácora", async () => {
    const { upsert } = sesion({ proveedor: {} });
    const insert = bitacora();
    const malo = await guardarConfigAction("proveedor", { ...PROVEEDOR, rfc: "XYZ" });
    expect(malo).toMatchObject({ ok: false });
    expect(upsert).not.toHaveBeenCalled();

    expect(await guardarConfigAction("proveedor", PROVEEDOR)).toEqual({ ok: true });
    const normal = { ...PROVEEDOR, rfc: "ABC800101AB1", telefono: "7441234567" };
    expect(upsert).toHaveBeenCalledWith({ clave: "proveedor", valor: normal }, { onConflict: "clave" });
    expect(insert).toHaveBeenCalledWith({
      tabla: "configuracion",
      registro_id: null,
      accion: "UPDATE",
      datos_antes: { clave: "proveedor", valor: {} },
      datos_despues: { clave: "proveedor", valor: normal },
      actor_auth_uid: "uid-jefa",
    });
    expect(m.updateTag).toHaveBeenCalledWith("config");
  });

  it("de plazos mezcla solo las dos sub-claves legales con el valor actual", async () => {
    const { upsert } = sesion({
      plazos: { transferencia_horas: 48, pena_preventa_tope: "todo_lo_adelantado", envio_extra_lo_paga_clienta: true },
    });
    bitacora();
    expect(
      await guardarConfigAction("plazos", {
        pena_preventa_tope: "anticipo_minimo",
        envio_extra_lo_paga_clienta: false,
        transferencia_horas: 1,
      }),
    ).toEqual({ ok: true });
    expect(upsert).toHaveBeenCalledWith(
      {
        clave: "plazos",
        valor: { transferencia_horas: 48, pena_preventa_tope: "anticipo_minimo", envio_extra_lo_paga_clienta: false },
      },
      { onConflict: "clave" },
    );
  });

  it("sin la fila base de plazos no escribe nada", async () => {
    const { upsert } = sesion({});
    const r = await guardarConfigAction("plazos", { pena_preventa_tope: "anticipo_minimo", envio_extra_lo_paga_clienta: true });
    expect(r.ok).toBe(false);
    expect(upsert).not.toHaveBeenCalled();
  });

  it("Mercado Pago no se enciende sin sus compuertas", async () => {
    vi.stubEnv("MERCADOPAGO_ACCESS_TOKEN", "");
    vi.stubEnv("MERCADOPAGO_WEBHOOK_SECRET", "");
    const { upsert } = sesion({ mercadopago: { activo: false }, pedido_confiable: { activo: false } });
    const r = await guardarConfigAction("mercadopago", { activo: true });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toContain("MERCADOPAGO_ACCESS_TOKEN");
    expect(r.error).toContain("Primero se enciende la tienda nueva");
    expect(upsert).not.toHaveBeenCalled();
  });

  it("Mercado Pago se enciende con las cuatro compuertas, y apagarlo siempre se puede", async () => {
    vi.stubEnv("MERCADOPAGO_ACCESS_TOKEN", "APP_USR-prueba");
    vi.stubEnv("MERCADOPAGO_WEBHOOK_SECRET", "secreto");
    const { upsert } = sesion(
      { mercadopago: { activo: false }, pedido_confiable: { activo: true } },
      { obtener_terminos: { data: { version: "1.1", texto: "4.1 También puedes pagar con Mercado Pago." }, error: null } },
    );
    bitacora();
    expect(await guardarConfigAction("mercadopago", { activo: true })).toEqual({ ok: true });
    expect(upsert).toHaveBeenCalledWith({ clave: "mercadopago", valor: { activo: true } }, { onConflict: "clave" });

    vi.stubEnv("MERCADOPAGO_ACCESS_TOKEN", "");
    expect(await guardarConfigAction("mercadopago", { activo: false })).toEqual({ ok: true });
  });

  it("si la bitácora falla, el cambio queda y se avisa a Sentry", async () => {
    sesion({ horario_atencion: { texto: "antes" } });
    m.crearClienteAdmin.mockReturnValue({
      from: vi.fn(() => ({ insert: vi.fn(async () => ({ error: { message: "caída" } })) })),
    });
    expect(await guardarConfigAction("horario_atencion", { texto: "lunes a viernes de 11 a 17" })).toEqual({ ok: true });
    expect(m.capturarError).toHaveBeenCalledWith("panel.config.bitacora", expect.anything(), {
      clave: "horario_atencion",
    });
  });
});

// B6 T7 (D11): en el panel, guardar el Aviso de privacidad es publicarlo; con corchetes del borrador no se guarda.
describe("guardarConfigAction · Aviso de privacidad", () => {
  it("con corchetes del borrador no se publica ni llega a la BD", async () => {
    const { upsert } = sesion({ legal_aviso_privacidad: { contenido: "Aviso anterior." } });
    expect(
      await guardarConfigAction("legal_aviso_privacidad", { contenido: "Vigente desde el [FECHA DEL AVISO]" }),
    ).toEqual({
      ok: false,
      error: "Antes de publicar, llena o borra lo que está entre corchetes: [FECHA DEL AVISO]",
    });
    expect(upsert).not.toHaveBeenCalled();
  });

  it("sin corchetes se publica e invalida legales", async () => {
    const { upsert } = sesion({ legal_aviso_privacidad: { contenido: "Aviso anterior." } });
    bitacora();
    const contenido = "Vigente desde el 15 de enero de 2027 · Versión 1\n\nLee los [Términos](/legal/terminos).";
    expect(await guardarConfigAction("legal_aviso_privacidad", { contenido })).toEqual({ ok: true });
    expect(upsert).toHaveBeenCalledWith(
      { clave: "legal_aviso_privacidad", valor: { contenido } },
      { onConflict: "clave" },
    );
    expect(m.updateTag).toHaveBeenCalledWith("legales");
  });
});

describe("reglas legales, pruebas de correo y días inhábiles", () => {
  it("las reglas legales escriben sus cuatro claves; una regla inválida no escribe nada", async () => {
    const { upsert } = sesion({ plazos: { transferencia_horas: 48 } });
    bitacora();
    const reglas = {
      regla: "saldo_a_favor",
      legado: "saldo_a_favor",
      tope: "todo_lo_adelantado",
      envioExtraPagaClienta: true,
      consentimientoClabe: false,
      revocacionDescuentaEnvio: false,
    };
    expect(await guardarReglasLegalesAction({ ...reglas, regla: "pena" })).toMatchObject({ ok: false });
    expect(upsert).not.toHaveBeenCalled();

    expect(await guardarReglasLegalesAction(reglas)).toEqual({ ok: true });
    expect(upsert.mock.calls.map((c) => (c as unknown as [{ clave: string }])[0].clave)).toEqual([
      "preventa_no_liquidada",
      "preventa_no_liquidada_legado",
      "plazos",
      "banderas_legales",
    ]);
  });

  it("la prueba inmediata dispara el trabajador; la programada no", async () => {
    const { sb } = sesion({}, { enviar_aviso_prueba: { data: 41, error: null } });
    expect(await enviarPruebaCorreoAction(false)).toEqual({ ok: true, datos: 41 });
    expect(sb.rpc).toHaveBeenCalledWith("enviar_aviso_prueba", { p_programado: false });
    expect(m.after).toHaveBeenCalledTimes(1);
    await enviarPruebaCorreoAction(true);
    expect(sb.rpc).toHaveBeenCalledWith("enviar_aviso_prueba", { p_programado: true });
    expect(m.after).toHaveBeenCalledTimes(1);
  });

  it("agregar un día inhábil valida la fecha y llama a la RPC", async () => {
    const { sb } = sesion();
    expect(await agregarDiaInhabilAction({ fecha: "mañana", motivo: "Vacaciones" })).toMatchObject({
      ok: false,
      codigo: "MOTIVO_INVALIDO",
    });
    expect(sb.rpc).not.toHaveBeenCalled();
    // Texto propio (H11): ni «Elige un motivo de la lista» ni una fecha que Postgres no recibiría.
    expect(await agregarDiaInhabilAction({ fecha: "2026-02-30", motivo: "Vacaciones" })).toMatchObject({
      error: "La fecha no es válida.",
    });
    expect(await agregarDiaInhabilAction({ fecha: "2026-12-26", motivo: " ab " })).toMatchObject({
      codigo: "MOTIVO_INVALIDO",
      error: "El motivo debe tener de 3 a 120 caracteres.",
    });
    expect(sb.rpc).not.toHaveBeenCalled();
    sb.rpc.mockResolvedValueOnce({ data: null, error: null });
    expect((await agregarDiaInhabilAction({ fecha: "2026-12-26", motivo: "  Vacaciones  " })).ok).toBe(true);
    expect(sb.rpc).toHaveBeenCalledWith("agregar_dia_inhabil", { p_fecha: "2026-12-26", p_motivo: "Vacaciones" });
  });
});

describe("publicarTerminosAction (A.3: versiones inmutables)", () => {
  it("con marcadores del borrador no llega a la BD", async () => {
    const { sb } = sesion();
    const r = await publicarTerminosAction({
      version: "1.0",
      texto: "## 1. Quién te vende\n[NOMBRE COMERCIAL], RFC [RFC].",
      incluyePenaL2: false,
    });
    expect(r).toMatchObject({ ok: false, codigo: "TEXTO_CON_PENDIENTES" });
    if (r.ok) return;
    expect(r.error).toContain("[NOMBRE COMERCIAL]");
    expect(sb.rpc).not.toHaveBeenCalled();
  });

  it("publica con los saltos de línea normalizados e invalida legales y config", async () => {
    const { sb } = sesion({}, {
      publicar_terminos: {
        data: { ok: true, version: "1.1", publicado_en: "2026-12-01T18:00:00Z", sha256: "a".repeat(64) },
        error: null,
      },
    });
    const r = await publicarTerminosAction({
      version: " 1.1 ",
      texto: "## 1. Quién te vende\r\nSaskesita.",
      incluyePenaL2: true,
    });
    expect(r.ok).toBe(true);
    expect(sb.rpc).toHaveBeenCalledWith("publicar_terminos", {
      p_version: "1.1",
      p_texto: "## 1. Quién te vende\nSaskesita.",
      p_incluye_pena_l2: true,
    });
    expect(m.updateTag).toHaveBeenCalledWith("legales");
    expect(m.updateTag).toHaveBeenCalledWith("config");
  });

  it("una versión que no es mayor que la vigente vuelve como VERSION_INVALIDA", async () => {
    sesion({}, { publicar_terminos: { data: null, error: { message: "VERSION_INVALIDA" } } });
    expect(
      await publicarTerminosAction({ version: "1.0", texto: "## Términos\nTexto.", incluyePenaL2: false }),
    ).toMatchObject({ ok: false, codigo: "VERSION_INVALIDA" });
    expect(m.updateTag).not.toHaveBeenCalled();
  });
});
