/**
 * 3i · Contrato de las acciones de cobro (acciones-revision.ts). Sin BD: se verifica qué RPC se llama, con qué
 * argumentos, cómo se traduce el error y que los avisos se disparan con after().
 */
import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({
  createClient: vi.fn(),
  crearClienteAdmin: vi.fn(),
  exigirMismoOrigen: vi.fn(),
  firmaCoincide: vi.fn(),
  updateTag: vi.fn(),
  after: vi.fn(),
  capturarError: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: m.createClient }));
vi.mock("@/lib/supabase/admin", () => ({ crearClienteAdmin: m.crearClienteAdmin }));
vi.mock("@/lib/seguridad/origen", () => ({ exigirMismoOrigen: m.exigirMismoOrigen }));
// Se conservan las constantes reales de 3g; solo se controla la firma de bytes.
vi.mock("@/lib/archivos/firma-archivo", async (original) => ({
  ...(await original<typeof import("@/lib/archivos/firma-archivo")>()),
  firmaCoincide: m.firmaCoincide,
}));
vi.mock("next/cache", () => ({ updateTag: m.updateTag }));
vi.mock("next/server", () => ({ after: m.after }));
vi.mock("@/lib/avisos/procesar", () => ({ procesarAvisos: vi.fn() }));
vi.mock("@/lib/observabilidad", () => ({ capturarError: m.capturarError }));

import {
  aprobarRevisionAction,
  cerrarRevisionSinAvisoAction,
  confirmarAdjuntoPanelAction,
  extenderPlazoAction,
  extenderPlazosMasivoAction,
  loViEnMiBancoAction,
  prepararAdjuntoPanelAction,
  rechazarRevisionAction,
  registrarClientaEscribioAction,
} from "@/lib/datos/acciones-revision";
import { mensajeDeError } from "@/lib/errores/codigos";
import { clienteFalso, servicioFalso } from "../helpers/panel-falso";

const PAGO = "11111111-1111-4111-8111-111111111111";
const PEDIDO = "22222222-2222-4222-8222-222222222222";
const OTRO = "33333333-3333-4333-8333-333333333333";
const CONCEPTO_PAGO = { pagos: { pedido_id: PEDIDO } };
const ARCHIVO = "44444444-4444-4444-8444-444444444444";
const PAGO_CERRADO = "Este pago ya está cerrado y no acepta comprobante. Recarga la página para ver qué se puede hacer.";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("aprobarRevisionAction", () => {
  it("llama aprobar_revision con la ronda, refresca el catálogo y deja los avisos para después", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    const r = await aprobarRevisionAction({
      pagoId: PAGO,
      pedidoId: PEDIDO,
      comprobanteIds: ["c1", "c2"],
      montoRecibido: 850,
      referencia: "   ",
      modo: "surtir",
      fechaTransferencia: null,
    });
    expect(r.ok).toBe(true);
    expect(m.exigirMismoOrigen).toHaveBeenCalledTimes(1);
    expect(sb.rpc).toHaveBeenCalledWith("aprobar_revision", {
      p_pago_id: PAGO,
      p_comprobante_ids: ["c1", "c2"],
      p_monto_recibido: 850,
      p_referencia: null,
      p_modo: "surtir",
      p_fecha_transferencia: undefined,
    });
    expect(m.updateTag).toHaveBeenCalledWith("productos");
    expect(m.after).toHaveBeenCalledTimes(1);
  });

  it("un error de la BD vuelve como código y no dispara avisos", async () => {
    m.createClient.mockResolvedValue(
      clienteFalso({ aprobar_revision: { data: null, error: { message: "REVISION_CAMBIO" } } }),
    );
    const r = await aprobarRevisionAction({
      pagoId: PAGO,
      pedidoId: PEDIDO,
      comprobanteIds: ["c1"],
      montoRecibido: 900,
      referencia: "BNET01",
      modo: "registrar_y_compensar",
      fechaTransferencia: "2026-11-20",
    });
    expect(r).toMatchObject({ ok: false, codigo: "REVISION_CAMBIO" });
    expect(m.after).not.toHaveBeenCalled();
    expect(m.updateTag).not.toHaveBeenCalled();
  });
});

describe("rechazarRevisionAction", () => {
  it("con monto incompleto manda el tipo y lo que falta", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    await rechazarRevisionAction({
      pagoId: PAGO,
      pedidoId: PEDIDO,
      comprobanteIds: ["c1"],
      motivo: "  Faltan 120 pesos  ",
      montoIncompleto: true,
      faltante: 120,
    });
    expect(sb.rpc).toHaveBeenCalledWith("rechazar_revision", {
      p_pago_id: PAGO,
      p_comprobante_ids: ["c1"],
      p_motivo: "Faltan 120 pesos",
      p_tipo: "monto_incompleto",
      p_faltante: 120,
    });
    expect(m.after).toHaveBeenCalledTimes(1);
  });

  it("un faltante igual o mayor que el total vuelve como FALTANTE_INVALIDO, con su mensaje, y no dispara avisos (B3-bis T22)", async () => {
    m.createClient.mockResolvedValue(
      clienteFalso({ rechazar_revision: { data: null, error: { message: "FALTANTE_INVALIDO" } } }),
    );
    const r = await rechazarRevisionAction({
      pagoId: PAGO,
      pedidoId: PEDIDO,
      comprobanteIds: ["c1"],
      motivo: "Faltan 900 pesos",
      montoIncompleto: true,
      faltante: 900,
    });
    expect(r).toEqual({
      ok: false,
      codigo: "FALTANTE_INVALIDO",
      error:
        "Lo que falta debe ser mayor que cero, menor que el total del pago y no más de lo que faltaba antes: cuenta todo lo que llegó, también lo que ya se le devolvió.",
    });
    expect(m.capturarError).not.toHaveBeenCalled();
    expect(m.after).not.toHaveBeenCalled();
  });

  it("un rechazo común no manda faltante", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    await rechazarRevisionAction({
      pagoId: PAGO,
      pedidoId: PEDIDO,
      comprobanteIds: ["c1"],
      motivo: "No se lee la imagen",
      montoIncompleto: false,
      faltante: 50,
    });
    expect(sb.rpc).toHaveBeenCalledWith(
      "rechazar_revision",
      expect.objectContaining({ p_tipo: "otro", p_faltante: undefined }),
    );
  });
});

describe("cerrarRevisionSinAvisoAction", () => {
  it("cierra la ronda sin correo", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    const r = await cerrarRevisionSinAvisoAction({
      pagoId: PAGO,
      motivo: "duplicado",
      nota: "Ya lo aprobé en el SK-01020",
    });
    expect(r.ok).toBe(true);
    expect(sb.rpc).toHaveBeenCalledWith("cerrar_revision_sin_aviso", {
      p_pago_id: PAGO,
      p_motivo: "duplicado",
      p_nota: "Ya lo aprobé en el SK-01020",
    });
    expect(m.after).not.toHaveBeenCalled();
  });
});

describe("registrarClientaEscribioAction (B3 T12, A/H3)", () => {
  it("llama registrar_clienta_escribio con la hora y la nota, sin disparar avisos", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    const r = await registrarClientaEscribioAction({
      pagoId: PAGO,
      escribioEn: "2026-12-19T16:30:00.000Z",
      nota: "  Me mandó su comprobante por WhatsApp  ",
    });
    expect(r.ok).toBe(true);
    expect(m.exigirMismoOrigen).toHaveBeenCalledTimes(1);
    expect(sb.rpc).toHaveBeenCalledWith("registrar_clienta_escribio", {
      p_pago_id: PAGO,
      p_escribio_en: "2026-12-19T16:30:00.000Z",
      p_nota: "Me mandó su comprobante por WhatsApp",
    });
    // Sin correo (D3): «Mi pedido» lo dice.
    expect(m.after).not.toHaveBeenCalled();
  });

  it("traduce PAGO_CON_INTENTOS", async () => {
    m.createClient.mockResolvedValue(
      clienteFalso({ registrar_clienta_escribio: { data: null, error: { message: "PAGO_CON_INTENTOS" } } }),
    );
    const r = await registrarClientaEscribioAction({
      pagoId: PAGO,
      escribioEn: "2026-12-19T16:30:00.000Z",
      nota: "Me escribió por WhatsApp",
    });
    expect(r).toEqual({ ok: false, codigo: "PAGO_CON_INTENTOS", error: mensajeDeError("PAGO_CON_INTENTOS") });
    // B3-bis T20 (c): la RPC también deja marcar con 8 comprobantes, no solo tras 3 rechazos.
    expect(r.ok ? "" : r.error).toBe(
      "La clienta todavía puede subir comprobantes desde el sitio; esto solo se marca cuando ya no puede subir más (3 rechazos u 8 comprobantes).",
    );
  });

  it("MOTIVO_INVALIDO dice qué falta en este formulario (la hora y la nota), no «Elige un motivo de la lista.»", async () => {
    m.createClient.mockResolvedValue(
      clienteFalso({ registrar_clienta_escribio: { data: null, error: { message: "MOTIVO_INVALIDO" } } }),
    );
    const r = await registrarClientaEscribioAction({
      pagoId: PAGO,
      escribioEn: "2026-12-19T16:30:00.000Z",
      nota: "hola",
    });
    expect(r).toEqual({
      ok: false,
      codigo: "MOTIVO_INVALIDO",
      error: "Escribe la hora del mensaje y una nota de al menos 5 letras.",
    });
    // El texto global no cambia: los formularios con lista lo siguen usando.
    expect(mensajeDeError("MOTIVO_INVALIDO")).toBe("Elige un motivo de la lista.");
  });
});

describe("prepararAdjuntoPanelAction", () => {
  it("rechaza un tipo de archivo que no es imagen ni PDF sin tocar la BD", async () => {
    const sb = clienteFalso({}, CONCEPTO_PAGO);
    m.createClient.mockResolvedValue(sb);
    const r = await prepararAdjuntoPanelAction({ pagoId: PAGO, mime: "text/html", tamano: 10 });
    expect(r).toMatchObject({ ok: false, codigo: "ARCHIVO_INVALIDO" });
    expect(sb.rpc).not.toHaveBeenCalled();
  });

  it("rechaza un archivo de más de 5 MB", async () => {
    m.createClient.mockResolvedValue(clienteFalso({}, CONCEPTO_PAGO));
    const r = await prepararAdjuntoPanelAction({
      pagoId: PAGO,
      mime: "application/pdf",
      tamano: 5 * 1024 * 1024 + 1,
    });
    expect(r).toMatchObject({ ok: false, codigo: "ARCHIVO_INVALIDO" });
  });

  it("sin rol de personal no firma nada", async () => {
    m.createClient.mockResolvedValue(
      clienteFalso({ es_personal: { data: false, error: null } }, CONCEPTO_PAGO),
    );
    const s = servicioFalso();
    m.crearClienteAdmin.mockReturnValue(s.cliente);
    const r = await prepararAdjuntoPanelAction({ pagoId: PAGO, mime: "image/png", tamano: 100 });
    expect(r).toMatchObject({ ok: false, codigo: "ROL_INSUFICIENTE" });
    expect(s.bucket.createSignedUploadUrl).not.toHaveBeenCalled();
  });

  it("firma la subida dentro de pedidos/<pedido>/<pago>/ con la extensión del MIME", async () => {
    m.createClient.mockResolvedValue(clienteFalso({}, CONCEPTO_PAGO));
    const s = servicioFalso();
    m.crearClienteAdmin.mockReturnValue(s.cliente);
    const r = await prepararAdjuntoPanelAction({ pagoId: PAGO, mime: "application/pdf", tamano: 100 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.datos.ruta).toMatch(new RegExp(`^pedidos/${PEDIDO}/${PAGO}/[0-9a-f-]{36}\\.pdf$`));
    expect(r.datos.token).toBe("tok");
    expect(s.bucket.createSignedUploadUrl).toHaveBeenCalledWith(r.datos.ruta);
  });

  it("si Storage no firma, registra el error y responde ERROR_DESCONOCIDO", async () => {
    m.createClient.mockResolvedValue(clienteFalso({}, CONCEPTO_PAGO));
    m.crearClienteAdmin.mockReturnValue(servicioFalso(undefined, { firma: true }).cliente);
    const r = await prepararAdjuntoPanelAction({ pagoId: PAGO, mime: "image/png", tamano: 100 });
    expect(r).toMatchObject({ ok: false, codigo: "ERROR_DESCONOCIDO" });
    expect(m.capturarError).toHaveBeenCalledWith("panel.adjunto.firma", expect.anything(), expect.any(Object));
  });
});

describe("confirmarAdjuntoPanelAction", () => {
  const BYTES = new TextEncoder().encode("%PDF-1.4 prueba");

  it("una ruta de otro pedido no se descarga", async () => {
    m.createClient.mockResolvedValue(clienteFalso({}, CONCEPTO_PAGO));
    const s = servicioFalso(BYTES);
    m.crearClienteAdmin.mockReturnValue(s.cliente);
    const r = await confirmarAdjuntoPanelAction({
      pagoId: PAGO,
      ruta: `pedidos/${OTRO}/${PAGO}/${ARCHIVO}.pdf`,
      nota: "",
      fechaTransferencia: null,
    });
    expect(r).toMatchObject({ ok: false, codigo: "RUTA_INVALIDA" });
    expect(s.bucket.download).not.toHaveBeenCalled();
  });

  it("si los bytes no coinciden con el tipo, borra solo ese objeto", async () => {
    const sb = clienteFalso({}, CONCEPTO_PAGO);
    m.createClient.mockResolvedValue(sb);
    const s = servicioFalso(BYTES);
    m.crearClienteAdmin.mockReturnValue(s.cliente);
    m.firmaCoincide.mockReturnValue(false);
    const ruta = `pedidos/${PEDIDO}/${PAGO}/${ARCHIVO}.pdf`;
    const r = await confirmarAdjuntoPanelAction({ pagoId: PAGO, ruta, nota: "", fechaTransferencia: null });
    expect(r).toMatchObject({ ok: false, codigo: "ARCHIVO_INVALIDO" });
    expect(s.bucket.remove).toHaveBeenCalledWith([ruta]);
    expect(sb.rpc).not.toHaveBeenCalledWith("adjuntar_comprobante_panel", expect.anything());
  });

  it.each([
    ["nombre que no es un UUID", `a.pdf`],
    ["extensión heredada del prototipo", `${ARCHIVO}.constructor`],
    ["extensión que no es de comprobante", `${ARCHIVO}.html`],
    ["subcarpeta", `x/${ARCHIVO}.pdf`],
    ["salida de la carpeta", `../${ARCHIVO}.pdf`],
  ])("la ruta con %s no se descarga", async (_caso, nombre) => {
    m.createClient.mockResolvedValue(clienteFalso({}, CONCEPTO_PAGO));
    const s = servicioFalso(BYTES);
    m.crearClienteAdmin.mockReturnValue(s.cliente);
    const r = await confirmarAdjuntoPanelAction({
      pagoId: PAGO,
      ruta: `pedidos/${PEDIDO}/${PAGO}/${nombre}`,
      nota: "",
      fechaTransferencia: null,
    });
    expect(r).toMatchObject({ ok: false, codigo: "RUTA_INVALIDA" });
    expect(s.bucket.download).not.toHaveBeenCalled();
  });

  it("si Storage no descarga, registra el error y responde ARCHIVO_INVALIDO", async () => {
    m.createClient.mockResolvedValue(clienteFalso({}, CONCEPTO_PAGO));
    m.crearClienteAdmin.mockReturnValue(servicioFalso(BYTES, { descarga: true }).cliente);
    const r = await confirmarAdjuntoPanelAction({
      pagoId: PAGO,
      ruta: `pedidos/${PEDIDO}/${PAGO}/${ARCHIVO}.pdf`,
      nota: "",
      fechaTransferencia: null,
    });
    expect(r).toMatchObject({ ok: false, codigo: "ARCHIVO_INVALIDO" });
    expect(m.capturarError).toHaveBeenCalledWith("panel.adjunto.descarga", expect.anything(), expect.any(Object));
  });

  it("si Storage no borra el archivo inválido, lo registra y sigue respondiendo ARCHIVO_INVALIDO", async () => {
    m.createClient.mockResolvedValue(clienteFalso({}, CONCEPTO_PAGO));
    m.crearClienteAdmin.mockReturnValue(servicioFalso(BYTES, { borrado: true }).cliente);
    m.firmaCoincide.mockReturnValue(false);
    const r = await confirmarAdjuntoPanelAction({
      pagoId: PAGO,
      ruta: `pedidos/${PEDIDO}/${PAGO}/${ARCHIVO}.pdf`,
      nota: "",
      fechaTransferencia: null,
    });
    expect(r).toMatchObject({ ok: false, codigo: "ARCHIVO_INVALIDO" });
    expect(m.capturarError).toHaveBeenCalledWith("panel.adjunto.borrado", expect.anything(), expect.any(Object));
  });

  it("con bytes válidos registra el adjunto con su SHA-256", async () => {
    const sb = clienteFalso({}, CONCEPTO_PAGO);
    m.createClient.mockResolvedValue(sb);
    m.crearClienteAdmin.mockReturnValue(servicioFalso(BYTES).cliente);
    m.firmaCoincide.mockReturnValue(true);
    const ruta = `pedidos/${PEDIDO}/${PAGO}/${ARCHIVO}.pdf`;
    const r = await confirmarAdjuntoPanelAction({
      pagoId: PAGO,
      ruta,
      nota: "",
      fechaTransferencia: "2026-11-27",
    });
    expect(r.ok).toBe(true);
    expect(m.firmaCoincide).toHaveBeenCalledWith(expect.any(Uint8Array), "application/pdf");
    expect(sb.rpc).toHaveBeenCalledWith("adjuntar_comprobante_panel", {
      p_pago_id: PAGO,
      p_ruta: ruta,
      p_nota: "Comprobante de WhatsApp",
      p_sha256: createHash("sha256").update(BYTES).digest("hex"),
      p_fecha_transferencia: "2026-11-27",
    });
    expect(m.after).toHaveBeenCalledTimes(1);
  });

  // B7-bis T5 (revisión): el saldo que cerró el vencimiento y la BD no reabre (_revertir_pena_preventa
  // regresa null): el comprobante no se registra, así que el archivo ya subido sobra.
  it("si la BD no acepta comprobante en ese pago (PAGO_NO_ACEPTA_COMPROBANTE), borra el archivo y dice que está cerrado", async () => {
    const sb = clienteFalso(
      { adjuntar_comprobante_panel: { data: null, error: { message: "PAGO_NO_ACEPTA_COMPROBANTE" } } },
      CONCEPTO_PAGO,
    );
    m.createClient.mockResolvedValue(sb);
    const s = servicioFalso(BYTES);
    m.crearClienteAdmin.mockReturnValue(s.cliente);
    m.firmaCoincide.mockReturnValue(true);
    const ruta = `pedidos/${PEDIDO}/${PAGO}/${ARCHIVO}.pdf`;
    const r = await confirmarAdjuntoPanelAction({ pagoId: PAGO, ruta, nota: "", fechaTransferencia: "2026-11-27" });
    expect(r).toEqual({ ok: false, codigo: "PAGO_NO_ACEPTA_COMPROBANTE", error: PAGO_CERRADO });
    expect(s.bucket.remove).toHaveBeenCalledWith([ruta]);
    expect(m.after).not.toHaveBeenCalled();
  });
});

describe("loViEnMiBancoAction", () => {
  it("exige una nota de 5 caracteres o más", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    const r = await loViEnMiBancoAction({ pagoId: PAGO, pedidoId: PEDIDO, nota: "ok", fechaTransferencia: null });
    expect(r).toMatchObject({ ok: false, codigo: "MOTIVO_INVALIDO" });
    expect(sb.rpc).not.toHaveBeenCalled();
  });

  it("registra un comprobante sin archivo", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    await loViEnMiBancoAction({
      pagoId: PAGO,
      pedidoId: PEDIDO,
      nota: "Lo vi en BBVA a las 10:15",
      fechaTransferencia: "2026-11-27",
    });
    expect(sb.rpc).toHaveBeenCalledWith("adjuntar_comprobante_panel", {
      p_pago_id: PAGO,
      p_ruta: null,
      p_nota: "Lo vi en BBVA a las 10:15",
      p_sha256: null,
      p_fecha_transferencia: "2026-11-27",
    });
  });

  it("si la BD no acepta comprobante en ese pago, dice que está cerrado (no «no se paga con comprobante»)", async () => {
    m.createClient.mockResolvedValue(
      clienteFalso({ adjuntar_comprobante_panel: { data: null, error: { message: "PAGO_NO_ACEPTA_COMPROBANTE" } } }),
    );
    const r = await loViEnMiBancoAction({
      pagoId: PAGO,
      pedidoId: PEDIDO,
      nota: "Lo vi en BBVA a las 10:15",
      fechaTransferencia: "2026-11-27",
    });
    expect(r).toEqual({ ok: false, codigo: "PAGO_NO_ACEPTA_COMPROBANTE", error: PAGO_CERRADO });
  });
});

describe("plazos", () => {
  it("extiende un pago", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    await extenderPlazoAction({ pagoId: PAGO, pedidoId: PEDIDO, horas: 24, motivo: "Su banco falló" });
    expect(sb.rpc).toHaveBeenCalledWith("extender_plazo_pago", {
      p_pago_id: PAGO,
      p_horas: 24,
      p_motivo: "Su banco falló",
    });
    expect(m.after).toHaveBeenCalledTimes(1);
  });

  it("extiende en bloque y devuelve cuántos pagos movió", async () => {
    m.createClient.mockResolvedValue(
      clienteFalso({ extender_plazos_masivo: { data: 4, error: null } }),
    );
    const r = await extenderPlazosMasivoAction({ horas: 24, motivo: "Se cayó la subida" });
    expect(r).toEqual({ ok: true, datos: 4 });
  });

  it("el tope acumulado vuelve con las horas que quedan y no dispara avisos", async () => {
    // `details` es el JSON real que manda la BD (0036): con un entero suelto el mock mentiría.
    m.createClient.mockResolvedValue(
      clienteFalso({
        extender_plazo_pago: {
          data: null,
          error: { message: "TOPE_AMPLIACION", details: '{"horas_restantes":68}' },
        },
      }),
    );
    const r = await extenderPlazoAction({ pagoId: PAGO, pedidoId: PEDIDO, horas: 100, motivo: "Su banco falló" });
    expect(r).toMatchObject({ ok: false, codigo: "TOPE_AMPLIACION" });
    // «ampliar 68 h más», no solo «68 h»: el texto general dice «(168 h)» y lo contiene.
    expect(r.ok ? "" : r.error).toContain("ampliar 68 h más");
    expect(m.after).not.toHaveBeenCalled();
  });

  it("con un comprobante en revisión no se amplía y no dispara avisos", async () => {
    m.createClient.mockResolvedValue(
      clienteFalso({
        extender_plazo_pago: { data: null, error: { message: "COMPROBANTE_EN_REVISION" } },
      }),
    );
    const r = await extenderPlazoAction({ pagoId: PAGO, pedidoId: PEDIDO, horas: 24, motivo: "Su banco falló" });
    expect(r).toMatchObject({ ok: false, codigo: "COMPROBANTE_EN_REVISION" });
    expect(m.after).not.toHaveBeenCalled();
  });

  it("en bloque acepta que el RPC devuelva también los omitidos", async () => {
    m.createClient.mockResolvedValue(
      clienteFalso({ extender_plazos_masivo: { data: { ampliados: 3, omitidos: 2 }, error: null } }),
    );
    const r = await extenderPlazosMasivoAction({ horas: 24, motivo: "Se cayó la subida" });
    expect(r).toEqual({ ok: true, datos: { ampliados: 3, omitidos: 2 } });
  });
});
