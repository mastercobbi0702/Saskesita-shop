/**
 * 3j · Contrato de las acciones de dinero (acciones-compensaciones.ts). Sin BD:
 * qué RPC se llama y con qué argumentos, que la CLABE solo la pide la
 * administradora, que la subida al bucket `reembolsos` se firma dentro de la
 * carpeta de la compensación y que un archivo falso se borra.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({
  createClient: vi.fn(),
  crearClienteAdmin: vi.fn(),
  exigirMismoOrigen: vi.fn(),
  firmaCoincide: vi.fn(),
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
vi.mock("next/server", () => ({ after: m.after }));
vi.mock("@/lib/avisos/procesar", () => ({ procesarAvisos: vi.fn() }));
vi.mock("@/lib/observabilidad", () => ({ capturarError: m.capturarError }));

import {
  cancelarCompensacionAction,
  confirmarOfertasRetrasoAction,
  confirmarReembolsoLegadoAction,
  marcarEfectivoAction,
  marcarTransferidaAction,
  prepararComprobanteReembolsoAction,
  registrarBonificacionPedidoAction,
  registrarCompensacionManualAction,
  registrarEleccionAction,
  verClabeAction,
} from "@/lib/datos/acciones-compensaciones";
import { clienteFalso, servicioFalso } from "../helpers/panel-falso";

const COMP = "11111111-1111-4111-8111-111111111111";
const PEDIDO = "22222222-2222-4222-8222-222222222222";
const OTRA = "33333333-3333-4333-8333-333333333333";
const CLABE = "012180001234567899";
const ARCHIVO = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("verClabeAction", () => {
  it("devuelve la CLABE completa a la administradora", async () => {
    m.createClient.mockResolvedValue(
      clienteFalso({}, { compensacion_cuentas: { clabe: CLABE, titular: "Ana Pérez", banco: "BBVA" } }),
    );
    const r = await verClabeAction(COMP);
    expect(m.exigirMismoOrigen).toHaveBeenCalledTimes(1);
    expect(r).toEqual({ ok: true, datos: { clabe: CLABE, titular: "Ana Pérez", banco: "BBVA" } });
  });

  it("sin rol de administradora no lee nada", async () => {
    const sb = clienteFalso({ es_personal: { data: false, error: null } });
    m.createClient.mockResolvedValue(sb);
    expect(await verClabeAction(COMP)).toMatchObject({ ok: false, codigo: "ROL_INSUFICIENTE" });
    expect(sb.rpc).toHaveBeenCalledWith("es_personal", { p_roles: ["administradora"] });
    expect(sb.from).not.toHaveBeenCalled();
  });

  it("una CLABE ya purgada es CLABE_INVALIDA", async () => {
    m.createClient.mockResolvedValue(clienteFalso({}, { compensacion_cuentas: { clabe: null } }));
    expect(await verClabeAction(COMP)).toMatchObject({ ok: false, codigo: "CLABE_INVALIDA" });
  });

  // B4-bis T17 (n.º 5): con el panel abierto la clienta cambió a saldo a favor y se borró la CLABE.
  it.each(["credito_emitido", "credito_pendiente_cuenta"])(
    "sin CLABE porque la clienta cambió a saldo a favor (%s): CAMBIO_A_SALDO, no «La CLABE no es válida»",
    async (estado) => {
      m.createClient.mockResolvedValue(clienteFalso({}, { compensacion_cuentas: null, compensaciones: { estado } }));
      expect(await verClabeAction(COMP)).toMatchObject({
        ok: false,
        codigo: "CAMBIO_A_SALDO",
        error: expect.stringMatching(/^La clienta cambió a saldo a favor/),
      });
    },
  );
});

describe("registrarEleccionAction", () => {
  it("normaliza la CLABE, recorta y deja los avisos para después", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    const r = await registrarEleccionAction({
      compensacionId: COMP,
      pedidoId: PEDIDO,
      opcion: "reembolso",
      clabe: " 0121 8000 1234 5678 99 ",
      titular: "  Ana Pérez ",
      banco: " BBVA ",
      telefonoCoincide: true,
      nota: "  Me escribió del teléfono del pedido  ",
    });
    expect(r.ok).toBe(true);
    expect(sb.rpc).toHaveBeenCalledWith("registrar_eleccion_compensacion", {
      p_id: COMP,
      p_opcion: "reembolso",
      p_clabe: CLABE,
      p_titular: "Ana Pérez",
      p_banco: "BBVA",
      p_telefono_coincide: true,
      p_nota: "Me escribió del teléfono del pedido",
    });
    expect(m.after).toHaveBeenCalledTimes(1);
  });

  it("saldo a favor no manda CLABE y un error de la BD vuelve como código", async () => {
    const sb = clienteFalso({
      registrar_eleccion_compensacion: { data: { ok: false, error: "TELEFONO_NO_COINCIDE" }, error: null },
    });
    m.createClient.mockResolvedValue(sb);
    const r = await registrarEleccionAction({
      compensacionId: COMP,
      pedidoId: PEDIDO,
      opcion: "credito",
      clabe: "",
      titular: "",
      banco: "",
      telefonoCoincide: false,
      nota: "Lo pidió por WhatsApp",
    });
    expect(r).toMatchObject({ ok: false, codigo: "TELEFONO_NO_COINCIDE" });
    expect(sb.rpc).toHaveBeenCalledWith(
      "registrar_eleccion_compensacion",
      expect.objectContaining({ p_clabe: null, p_titular: null, p_banco: null }),
    );
    expect(m.after).not.toHaveBeenCalled();
  });
});

describe("prepararComprobanteReembolsoAction", () => {
  it("rechaza un tipo o tamaño inválido sin tocar la BD", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    expect(
      await prepararComprobanteReembolsoAction({ compensacionId: COMP, mime: "text/html", tamano: 10 }),
    ).toMatchObject({ ok: false, codigo: "ARCHIVO_INVALIDO" });
    expect(
      await prepararComprobanteReembolsoAction({
        compensacionId: COMP,
        mime: "application/pdf",
        tamano: 5 * 1024 * 1024 + 1,
      }),
    ).toMatchObject({ ok: false, codigo: "ARCHIVO_INVALIDO" });
    expect(sb.rpc).not.toHaveBeenCalled();
  });

  it("firma la subida en reembolsos/<compensación>/<uuid>.<ext>", async () => {
    m.createClient.mockResolvedValue(clienteFalso());
    const s = servicioFalso();
    m.crearClienteAdmin.mockReturnValue(s.cliente);
    const r = await prepararComprobanteReembolsoAction({ compensacionId: COMP, mime: "image/png", tamano: 100 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.datos.ruta).toMatch(new RegExp(`^${COMP}/[0-9a-f-]{36}\\.png$`));
    expect(s.cliente.storage.from).toHaveBeenCalledWith("reembolsos");
    expect(s.bucket.createSignedUploadUrl).toHaveBeenCalledWith(r.datos.ruta);
  });

  it("un tipo heredado de Object («constructor») no es un tipo de archivo", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    for (const mime of ["constructor", "toString", "__proto__"]) {
      expect(await prepararComprobanteReembolsoAction({ compensacionId: COMP, mime, tamano: 100 })).toMatchObject({
        ok: false,
        codigo: "ARCHIVO_INVALIDO",
      });
    }
    expect(sb.rpc).not.toHaveBeenCalled();
  });

  it("una compensación que no es un uuid no arma ruta", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    expect(
      await prepararComprobanteReembolsoAction({ compensacionId: "../otra", mime: "image/png", tamano: 100 }),
    ).toMatchObject({ ok: false, codigo: "RUTA_INVALIDA" });
    expect(sb.rpc).not.toHaveBeenCalled();
  });

  it("sin rol de administradora no firma nada", async () => {
    m.createClient.mockResolvedValue(clienteFalso({ es_personal: { data: false, error: null } }));
    const s = servicioFalso();
    m.crearClienteAdmin.mockReturnValue(s.cliente);
    expect(
      await prepararComprobanteReembolsoAction({ compensacionId: COMP, mime: "image/png", tamano: 100 }),
    ).toMatchObject({ ok: false, codigo: "ROL_INSUFICIENTE" });
    expect(s.bucket.createSignedUploadUrl).not.toHaveBeenCalled();
  });

  it("si Storage no firma, avisa a Sentry y devuelve un código claro", async () => {
    m.createClient.mockResolvedValue(clienteFalso());
    const s = servicioFalso();
    s.bucket.createSignedUploadUrl.mockResolvedValueOnce({ data: null, error: { message: "bucket caído" } } as never);
    m.crearClienteAdmin.mockReturnValue(s.cliente);
    const r = await prepararComprobanteReembolsoAction({ compensacionId: COMP, mime: "image/png", tamano: 100 });
    expect(r).toMatchObject({ ok: false, codigo: "ERROR_DESCONOCIDO" });
    expect(m.capturarError).toHaveBeenCalledWith(
      "panel.reembolso.comprobante.firmar",
      expect.anything(),
      expect.objectContaining({ compensacionId: COMP }),
    );
  });
});

describe("marcarTransferidaAction", () => {
  const BYTES = new TextEncoder().encode("%PDF-1.4 reembolso");

  it("sin archivo manda la referencia y ruta nula", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    const r = await marcarTransferidaAction({ compensacionId: COMP, pedidoId: PEDIDO, referencia: " BNET0001 ", ruta: null });
    expect(r.ok).toBe(true);
    expect(sb.rpc).toHaveBeenCalledWith("marcar_compensacion_transferida", {
      p_id: COMP,
      p_referencia: "BNET0001",
      p_ruta: null,
      p_medio: "transferencia",
    });
    expect(m.after).toHaveBeenCalledTimes(1);
  });

  it("D12: devuelto por Mercado Pago manda p_medio mercadopago con el folio", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    const r = await marcarTransferidaAction({
      compensacionId: COMP, pedidoId: PEDIDO, referencia: "1324567890", ruta: null, medio: "mercadopago",
    });
    expect(r.ok).toBe(true);
    expect(sb.rpc).toHaveBeenCalledWith("marcar_compensacion_transferida", {
      p_id: COMP,
      p_referencia: "1324567890",
      p_ruta: null,
      p_medio: "mercadopago",
    });
  });

  it("una ruta de otra compensación no se descarga", async () => {
    m.createClient.mockResolvedValue(clienteFalso());
    const s = servicioFalso(BYTES);
    m.crearClienteAdmin.mockReturnValue(s.cliente);
    const r = await marcarTransferidaAction({
      compensacionId: COMP,
      pedidoId: PEDIDO,
      referencia: "BNET0001",
      ruta: `${OTRA}/${ARCHIVO}.pdf`,
    });
    expect(r).toMatchObject({ ok: false, codigo: "RUTA_INVALIDA" });
    expect(s.bucket.download).not.toHaveBeenCalled();
  });

  it.each([
    ["extensión heredada de Object", `${COMP}/${ARCHIVO}.constructor`],
    ["jpeg (el cliente solo genera jpg)", `${COMP}/${ARCHIVO}.jpeg`],
    ["extensión en mayúsculas", `${COMP}/${ARCHIVO}.PDF`],
    ["subcarpeta extra", `${COMP}/otra/${ARCHIVO}.pdf`],
    ["recorrido con ..", `${COMP}/../${OTRA}/${ARCHIVO}.pdf`],
    ["nombre que no es uuid", `${COMP}/comprobante.pdf`],
    ["doble extensión", `${COMP}/${ARCHIVO}.pdf.png`],
  ])("ruta mal formada (%s) es RUTA_INVALIDA y no se descarga", async (_caso, ruta) => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    const s = servicioFalso(BYTES);
    m.crearClienteAdmin.mockReturnValue(s.cliente);
    const r = await marcarTransferidaAction({ compensacionId: COMP, pedidoId: PEDIDO, referencia: "BNET0001", ruta });
    expect(r).toMatchObject({ ok: false, codigo: "RUTA_INVALIDA" });
    expect(s.bucket.download).not.toHaveBeenCalled();
    expect(sb.rpc).not.toHaveBeenCalledWith("marcar_compensacion_transferida", expect.anything());
  });

  it("sin rol de administradora no descarga, no borra y no llama a la RPC", async () => {
    const sb = clienteFalso({ es_personal: { data: false, error: null } });
    m.createClient.mockResolvedValue(sb);
    const s = servicioFalso(BYTES);
    m.crearClienteAdmin.mockReturnValue(s.cliente);
    const r = await marcarTransferidaAction({
      compensacionId: COMP, pedidoId: PEDIDO, referencia: "BNET0001", ruta: `${COMP}/${ARCHIVO}.pdf`,
    });
    expect(r).toMatchObject({ ok: false, codigo: "ROL_INSUFICIENTE" });
    expect(sb.rpc).toHaveBeenCalledWith("es_personal", { p_roles: ["administradora"] });
    expect(sb.rpc).not.toHaveBeenCalledWith("marcar_compensacion_transferida", expect.anything());
    expect(s.cliente.storage.from).not.toHaveBeenCalled();
    expect(s.bucket.download).not.toHaveBeenCalled();
    expect(s.bucket.remove).not.toHaveBeenCalled();
    expect(m.capturarError).not.toHaveBeenCalled();
    expect(m.after).not.toHaveBeenCalled();
  });

  it("con ruta y sin service role es SOLO_SERVIDOR", async () => {
    m.createClient.mockResolvedValue(clienteFalso());
    m.crearClienteAdmin.mockReturnValue(null);
    expect(
      await marcarTransferidaAction({
        compensacionId: COMP, pedidoId: PEDIDO, referencia: "BNET0001", ruta: `${COMP}/${ARCHIVO}.pdf`,
      }),
    ).toMatchObject({ ok: false, codigo: "SOLO_SERVIDOR" });
  });

  it("si Storage no entrega el archivo, avisa a Sentry y es ARCHIVO_INVALIDO", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    const s = servicioFalso(BYTES);
    s.bucket.download.mockResolvedValueOnce({ data: null, error: { message: "Object not found" } } as never);
    m.crearClienteAdmin.mockReturnValue(s.cliente);
    const r = await marcarTransferidaAction({
      compensacionId: COMP, pedidoId: PEDIDO, referencia: "BNET0001", ruta: `${COMP}/${ARCHIVO}.pdf`,
    });
    expect(r).toMatchObject({ ok: false, codigo: "ARCHIVO_INVALIDO" });
    expect(m.capturarError).toHaveBeenCalledWith(
      "panel.reembolso.comprobante.descargar",
      expect.anything(),
      expect.objectContaining({ compensacionId: COMP }),
    );
    expect(sb.rpc).not.toHaveBeenCalledWith("marcar_compensacion_transferida", expect.anything());
  });

  it("si los bytes no son del tipo, borra el objeto y no registra", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    const s = servicioFalso(BYTES);
    m.crearClienteAdmin.mockReturnValue(s.cliente);
    m.firmaCoincide.mockReturnValue(false);
    const ruta = `${COMP}/${ARCHIVO}.pdf`;
    const r = await marcarTransferidaAction({ compensacionId: COMP, pedidoId: PEDIDO, referencia: "BNET0001", ruta });
    expect(r).toMatchObject({ ok: false, codigo: "ARCHIVO_INVALIDO" });
    expect(s.bucket.remove).toHaveBeenCalledWith([ruta]);
    expect(sb.rpc).not.toHaveBeenCalledWith("marcar_compensacion_transferida", expect.anything());
  });

  it("si el borrado del archivo falso falla, avisa a Sentry y sigue siendo ARCHIVO_INVALIDO", async () => {
    m.createClient.mockResolvedValue(clienteFalso());
    const s = servicioFalso(BYTES);
    s.bucket.remove.mockResolvedValueOnce({ data: null, error: { message: "sin permiso" } } as never);
    m.crearClienteAdmin.mockReturnValue(s.cliente);
    m.firmaCoincide.mockReturnValue(false);
    const r = await marcarTransferidaAction({
      compensacionId: COMP, pedidoId: PEDIDO, referencia: "BNET0001", ruta: `${COMP}/${ARCHIVO}.pdf`,
    });
    expect(r).toMatchObject({ ok: false, codigo: "ARCHIVO_INVALIDO" });
    expect(m.capturarError).toHaveBeenCalledWith(
      "panel.reembolso.comprobante.borrar",
      expect.anything(),
      expect.objectContaining({ compensacionId: COMP }),
    );
  });

  it("si la RPC rechaza, el comprobante subido se borra", async () => {
    const sb = clienteFalso({
      marcar_compensacion_transferida: { data: { ok: false, error: "DISPONIBLE_DESDE_FUTURO" }, error: null },
    });
    m.createClient.mockResolvedValue(sb);
    const s = servicioFalso(BYTES);
    m.crearClienteAdmin.mockReturnValue(s.cliente);
    m.firmaCoincide.mockReturnValue(true);
    const ruta = `${COMP}/${ARCHIVO}.pdf`;
    const r = await marcarTransferidaAction({ compensacionId: COMP, pedidoId: PEDIDO, referencia: "BNET0001", ruta });
    expect(r).toMatchObject({ ok: false, codigo: "DISPONIBLE_DESDE_FUTURO" });
    expect(m.firmaCoincide).toHaveBeenCalledWith(expect.any(Uint8Array), "application/pdf");
    expect(sb.rpc).toHaveBeenCalledWith("marcar_compensacion_transferida", expect.objectContaining({ p_ruta: ruta }));
    expect(s.bucket.remove).toHaveBeenCalledWith([ruta]);
  });

  it("si la RPC rechaza y el borrado falla, avisa a Sentry y devuelve el código de la RPC", async () => {
    const sb = clienteFalso({
      marcar_compensacion_transferida: { data: { ok: false, error: "DISPONIBLE_DESDE_FUTURO" }, error: null },
    });
    m.createClient.mockResolvedValue(sb);
    const s = servicioFalso(BYTES);
    s.bucket.remove.mockResolvedValueOnce({ data: null, error: { message: "sin permiso" } } as never);
    m.crearClienteAdmin.mockReturnValue(s.cliente);
    m.firmaCoincide.mockReturnValue(true);
    const r = await marcarTransferidaAction({
      compensacionId: COMP, pedidoId: PEDIDO, referencia: "BNET0001", ruta: `${COMP}/${ARCHIVO}.pdf`,
    });
    expect(r).toMatchObject({ ok: false, codigo: "DISPONIBLE_DESDE_FUTURO" });
    expect(m.capturarError).toHaveBeenCalledWith(
      "panel.reembolso.comprobante.borrar",
      expect.anything(),
      expect.objectContaining({ compensacionId: COMP }),
    );
  });
});

// B4 T7 (C/H4; T&C 10.7, D7): la clienta pudo cambiar a saldo a favor con el panel abierto. La RPC
// responde OPCION_NO_DISPONIBLE (sin SQL nuevo); la acción mira el estado y lo dice claro.
describe("marcar transferido o entregado después de que la clienta cambió a saldo a favor (B4 T7)", () => {
  const NO_DISPONIBLE = { data: { ok: false, error: "OPCION_NO_DISPONIBLE" }, error: null };
  const AVISO = /^La clienta cambió a saldo a favor; no transfieras ni entregues el efectivo\./;

  it.each(["credito_emitido", "credito_pendiente_cuenta"])("transferencia con la compensación en %s: CAMBIO_A_SALDO", async (estado) => {
    const sb = clienteFalso({ marcar_compensacion_transferida: NO_DISPONIBLE }, { compensaciones: { estado } });
    m.createClient.mockResolvedValue(sb);
    const r = await marcarTransferidaAction({ compensacionId: COMP, pedidoId: PEDIDO, referencia: "BNET0001", ruta: null });
    expect(r).toMatchObject({ ok: false, codigo: "CAMBIO_A_SALDO", error: expect.stringMatching(AVISO) });
    expect(sb.from).toHaveBeenCalledWith("compensaciones");
    expect(m.after).not.toHaveBeenCalled();
  });

  it("efectivo con la compensación ya en saldo a favor: CAMBIO_A_SALDO", async () => {
    const sb = clienteFalso({ marcar_compensacion_transferida: NO_DISPONIBLE }, { compensaciones: { estado: "credito_emitido" } });
    m.createClient.mockResolvedValue(sb);
    const r = await marcarEfectivoAction({
      compensacionId: COMP, pedidoId: PEDIDO, entregadoEn: "2026-11-27T18:00:00.000Z",
      puntoEntrega: "Galerías Diana", nota: "Se lo entregué en mano",
    });
    expect(r).toMatchObject({ ok: false, codigo: "CAMBIO_A_SALDO" });
  });

  it("otro estado (cancelada o reabierta) sigue siendo OPCION_NO_DISPONIBLE", async () => {
    for (const estado of ["cancelada", "esperando_eleccion"]) {
      m.createClient.mockResolvedValue(
        clienteFalso({ marcar_compensacion_transferida: NO_DISPONIBLE }, { compensaciones: { estado } }),
      );
      const r = await marcarTransferidaAction({ compensacionId: COMP, pedidoId: PEDIDO, referencia: "BNET0001", ruta: null });
      expect(r, estado).toMatchObject({ ok: false, codigo: "OPCION_NO_DISPONIBLE" });
    }
  });

  it("con otro error no consulta el estado", async () => {
    const sb = clienteFalso({
      marcar_compensacion_transferida: { data: { ok: false, error: "DISPONIBLE_DESDE_FUTURO" }, error: null },
    });
    m.createClient.mockResolvedValue(sb);
    const r = await marcarTransferidaAction({ compensacionId: COMP, pedidoId: PEDIDO, referencia: "BNET0001", ruta: null });
    expect(r).toMatchObject({ ok: false, codigo: "DISPONIBLE_DESDE_FUTURO" });
    expect(sb.from).not.toHaveBeenCalled();
  });
});

describe("efectivo, cancelar, bonificación, manual y propuestas", () => {
  it("efectivo manda medio, fecha, punto y nota sin referencia", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    await marcarEfectivoAction({
      compensacionId: COMP,
      pedidoId: PEDIDO,
      entregadoEn: "2026-11-27T18:00:00.000Z",
      puntoEntrega: "Galerías Diana",
      nota: "Se lo entregué en mano",
    });
    expect(sb.rpc).toHaveBeenCalledWith("marcar_compensacion_transferida", {
      p_id: COMP,
      p_referencia: null,
      p_ruta: null,
      p_medio: "efectivo",
      p_entregado_en: "2026-11-27T18:00:00.000Z",
      p_punto_entrega: "Galerías Diana",
      p_nota: "Se lo entregué en mano",
    });
  });

  it("cancelar recorta la nota", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    await cancelarCompensacionAction({ compensacionId: COMP, pedidoId: PEDIDO, nota: "  Duplicada  " });
    expect(sb.rpc).toHaveBeenCalledWith("cancelar_compensacion", { p_id: COMP, p_nota: "Duplicada" });
  });


  it("la compensación manual devuelve el id y manda la fecha del reclamo", async () => {
    const sb = clienteFalso({ registrar_compensacion_manual: { data: OTRA, error: null } });
    m.createClient.mockResolvedValue(sb);
    const r = await registrarCompensacionManualAction({
      pedidoId: PEDIDO,
      causa: "defecto",
      monto: 250,
      opciones: ["reembolso", "credito"],
      nota: "Caja rota al abrir",
      reclamadoEn: "2026-11-20T15:00:00.000Z",
      devolucionId: COMP,
    });
    expect(r).toEqual({ ok: true, datos: OTRA });
    expect(sb.rpc).toHaveBeenCalledWith("registrar_compensacion_manual", {
      p_pedido_id: PEDIDO,
      p_causa: "defecto",
      p_monto_de_pago: 250,
      p_opciones: ["reembolso", "credito"],
      p_nota: "Caja rota al abrir",
      p_reclamado_en: "2026-11-20T15:00:00.000Z",
      p_devolucion_id: COMP,
    });
  });

  it("confirmar propuestas devuelve cuántas salieron; sin ids no llama a la BD", async () => {
    const sb = clienteFalso({ confirmar_ofertas_retraso: { data: 2, error: null } });
    m.createClient.mockResolvedValue(sb);
    expect(await confirmarOfertasRetrasoAction([COMP, OTRA])).toEqual({ ok: true, datos: 2 });
    expect(await confirmarOfertasRetrasoAction([])).toMatchObject({ ok: false, codigo: "OPCION_NO_DISPONIBLE" });
    // La RPC revisa el rol; con [] no se llama a nada.
    expect(sb.rpc).toHaveBeenCalledTimes(1);
  });
});

// B4 T9 (C/H5; T&C 9.4, D8): la bonificación se registra desde el pedido (0048 §5.3), aparte de la bolsa.
describe("registrarBonificacionPedidoAction (B4 T9)", () => {
  const DATOS = {
    pedidoId: PEDIDO,
    supuesto: "entrega_tardia" as const,
    monto: 100.004,
    reclamadoEn: "2026-11-20T15:00:00.000Z",
    nota: "  Llegó 10 días tarde; la pidió por WhatsApp  ",
    itemIds: [] as string[],
  };

  it("llama a registrar_bonificacion_pedido con los parámetros exactos y deja los avisos para después", async () => {
    const sb = clienteFalso({
      registrar_bonificacion_pedido: {
        data: { ok: true, ya_registrada: false, compensacion_id: COMP, monto: 100, base: 500 },
        error: null,
      },
    });
    m.createClient.mockResolvedValue(sb);
    const r = await registrarBonificacionPedidoAction(DATOS);
    expect(m.exigirMismoOrigen).toHaveBeenCalledTimes(1);
    expect(r).toEqual({
      ok: true,
      datos: { ok: true, ya_registrada: false, compensacion_id: COMP, monto: 100, base: 500 },
    });
    expect(sb.rpc).toHaveBeenCalledTimes(1);
    expect(sb.rpc).toHaveBeenCalledWith("registrar_bonificacion_pedido", {
      p_pedido_id: PEDIDO,
      p_supuesto: "entrega_tardia",
      p_monto: 100,
      p_reclamado_en: "2026-11-20T15:00:00.000Z",
      p_nota: "Llegó 10 días tarde; la pidió por WhatsApp",
      p_item_ids: null,
    });
    expect(m.after).toHaveBeenCalledTimes(1);
  });

  // B4-bis T16 (n.º 4): cada id es UNA pieza; el repetido elige otra pieza del mismo renglón.
  it("con piezas las manda tal cual: el id repetido es otra pieza", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    await registrarBonificacionPedidoAction({ ...DATOS, supuesto: "defecto", monto: 50, itemIds: [COMP, OTRA, COMP] });
    expect(sb.rpc).toHaveBeenCalledWith(
      "registrar_bonificacion_pedido",
      expect.objectContaining({ p_supuesto: "defecto", p_monto: 50, p_item_ids: [COMP, OTRA, COMP] }),
    );
  });

  // B4-bis T16 (n.º 5): «ya registrada» trae el monto y la base de la que ya estaba.
  it("ya registrada: devuelve el monto y la base de la que ya estaba", async () => {
    const datos = { ok: true, ya_registrada: true, compensacion_id: COMP, monto: 120, base: 600 };
    m.createClient.mockResolvedValue(clienteFalso({ registrar_bonificacion_pedido: { data: datos, error: null } }));
    expect(await registrarBonificacionPedidoAction(DATOS)).toEqual({ ok: true, datos });
  });

  it("un monto de 0, negativo o que no es número no llega a la BD (fuera de rango)", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    for (const monto of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(await registrarBonificacionPedidoAction({ ...DATOS, monto })).toMatchObject({
        ok: false,
        codigo: "BONIFICACION_FUERA_DE_RANGO",
      });
    }
    expect(sb.rpc).not.toHaveBeenCalled();
  });

  it("sin fecha del reclamo no llega a la BD; el rango lo decide la BD y vuelve como código", async () => {
    const sb = clienteFalso({ registrar_bonificacion_pedido: { data: null, error: { message: "BONIFICACION_FUERA_DE_RANGO" } } });
    m.createClient.mockResolvedValue(sb);
    // La fecha en que la pidió es parte de la constancia (LFPC 93: desde ahí corren los plazos).
    for (const reclamadoEn of ["", "no es fecha"]) {
      expect(await registrarBonificacionPedidoAction({ ...DATOS, reclamadoEn })).toMatchObject({
        ok: false,
        codigo: "CONSTANCIA_REQUERIDA",
      });
    }
    expect(sb.rpc).not.toHaveBeenCalled();
    const r = await registrarBonificacionPedidoAction({ ...DATOS, monto: 10 });
    expect(r).toMatchObject({
      ok: false,
      codigo: "BONIFICACION_FUERA_DE_RANGO",
      error: "La bonificación debe ser de al menos el 20 % de lo pagado y no más de lo pagado.",
    });
    expect(m.after).not.toHaveBeenCalled();
  });

  // B4-bis T17 (n.º 6): AVISO_FUTURO se entiende en este formulario («Fecha y hora en que la pidió»).
  it("AVISO_FUTURO habla de la fecha y hora en que la clienta la pidió", async () => {
    m.createClient.mockResolvedValue(
      clienteFalso({ registrar_bonificacion_pedido: { data: null, error: { message: "AVISO_FUTURO" } } }),
    );
    expect(await registrarBonificacionPedidoAction(DATOS)).toMatchObject({
      ok: false,
      codigo: "AVISO_FUTURO",
      error: "La fecha y hora en que la clienta pidió la bonificación no pueden ser posteriores a este momento.",
    });
  });
});

describe("confirmarReembolsoLegadoAction («Ya lo reembolsé por fuera»)", () => {
  type FallasLegado = { pedido?: boolean; conteo?: "error" | "nulo"; update?: boolean; bitacora?: boolean };
  function servicioLegado(requiere: boolean, vivas: number, fallas: FallasLegado = {}) {
    const err = { message: "falla" };
    const insert = vi.fn(async () => ({ error: fallas.bitacora ? err : null }));
    const actualizado = vi.fn(async () => ({ error: fallas.update ? err : null }));
    const eq2 = vi.fn(() => ({ eq: actualizado }));
    const update = vi.fn(() => ({ eq: eq2 }));
    const conteo = {
      count: fallas.conteo === "nulo" ? null : vivas,
      error: fallas.conteo === "error" ? err : null,
    };
    const from = vi.fn((tabla: string) => {
      if (tabla === "pedidos") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () =>
                fallas.pedido
                  ? { data: null, error: err }
                  : { data: { id: PEDIDO, requiere_reembolso: requiere }, error: null },
            }),
          }),
          update,
        };
      }
      if (tabla === "compensaciones") {
        return { select: () => ({ eq: () => ({ not: async () => conteo }) }) };
      }
      return { insert };
    });
    return { cliente: { from }, from, insert, update, actualizado };
  }

  function sesionJefa() {
    return {
      ...clienteFalso(),
      auth: { getUser: async () => ({ data: { user: { id: "uid-jefa" } }, error: null }) },
    };
  }

  it("quita la marca y deja la constancia con la actora en la bitácora", async () => {
    m.createClient.mockResolvedValue(sesionJefa());
    const s = servicioLegado(true, 0);
    m.crearClienteAdmin.mockReturnValue(s.cliente);
    const r = await confirmarReembolsoLegadoAction({ pedidoId: PEDIDO, referencia: "SPEI 123", nota: "Le devolví en octubre" });
    expect(r.ok).toBe(true);
    expect(s.update).toHaveBeenCalledWith({ requiere_reembolso: false });
    // El UPDATE solo pega si la marca sigue puesta (otra pestaña pudo quitarla antes).
    expect(s.actualizado).toHaveBeenCalledWith("requiere_reembolso", true);
    expect(s.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        tabla: "pedidos",
        registro_id: PEDIDO,
        accion: "REEMBOLSO_FUERA_DEL_SITIO",
        actor_auth_uid: "uid-jefa",
        datos_despues: { requiere_reembolso: false, referencia: "SPEI 123", nota: "Le devolví en octubre" },
      }),
    );
  });

  it("con una compensación viva o sin la marca no hace nada; sin constancia, tampoco", async () => {
    m.createClient.mockResolvedValue(sesionJefa());
    const conViva = servicioLegado(true, 1);
    m.crearClienteAdmin.mockReturnValue(conViva.cliente);
    expect(
      await confirmarReembolsoLegadoAction({ pedidoId: PEDIDO, referencia: "SPEI 123", nota: "Le devolví en octubre" }),
    ).toMatchObject({ ok: false, codigo: "OPCION_NO_DISPONIBLE" });
    expect(conViva.update).not.toHaveBeenCalled();

    const sinMarca = servicioLegado(false, 0);
    m.crearClienteAdmin.mockReturnValue(sinMarca.cliente);
    expect(
      await confirmarReembolsoLegadoAction({ pedidoId: PEDIDO, referencia: "SPEI 123", nota: "Le devolví en octubre" }),
    ).toMatchObject({ ok: false, codigo: "OPCION_NO_DISPONIBLE" });

    expect(
      await confirmarReembolsoLegadoAction({ pedidoId: PEDIDO, referencia: "x", nota: "ok" }),
    ).toMatchObject({ ok: false, codigo: "CONSTANCIA_REQUERIDA" });
  });

  const DATOS = { pedidoId: PEDIDO, referencia: "SPEI 123", nota: "Le devolví en octubre" };

  it("sin rol de administradora no lee ni escribe con service role", async () => {
    const sb = { ...sesionJefa(), rpc: clienteFalso({ es_personal: { data: false, error: null } }).rpc };
    m.createClient.mockResolvedValue(sb);
    const s = servicioLegado(true, 0);
    m.crearClienteAdmin.mockReturnValue(s.cliente);
    expect(await confirmarReembolsoLegadoAction(DATOS)).toMatchObject({ ok: false, codigo: "ROL_INSUFICIENTE" });
    expect(sb.rpc).toHaveBeenCalledWith("es_personal", { p_roles: ["administradora"] });
    expect(s.from).not.toHaveBeenCalled();
    expect(s.update).not.toHaveBeenCalled();
    expect(s.insert).not.toHaveBeenCalled();
  });

  it("sin service role es SOLO_SERVIDOR", async () => {
    m.createClient.mockResolvedValue(sesionJefa());
    m.crearClienteAdmin.mockReturnValue(null);
    expect(await confirmarReembolsoLegadoAction(DATOS)).toMatchObject({ ok: false, codigo: "SOLO_SERVIDOR" });
  });

  it.each([
    ["no lee el pedido", { pedido: true }],
    ["no puede contar las compensaciones (error)", { conteo: "error" }],
    ["no puede contar las compensaciones (count nulo)", { conteo: "nulo" }],
    ["falla el UPDATE", { update: true }],
  ] as [string, FallasLegado][])("si %s, es ERROR_DESCONOCIDO y no queda constancia", async (_caso, fallas) => {
    m.createClient.mockResolvedValue(sesionJefa());
    const s = servicioLegado(true, 0, fallas);
    m.crearClienteAdmin.mockReturnValue(s.cliente);
    expect(await confirmarReembolsoLegadoAction(DATOS)).toMatchObject({ ok: false, codigo: "ERROR_DESCONOCIDO" });
    // Sin conteo confiable, ni siquiera se intenta quitar la marca (dinero doble).
    if (fallas.pedido || fallas.conteo) expect(s.update).not.toHaveBeenCalled();
    expect(s.insert).not.toHaveBeenCalled();
  });

  it("si la bitácora falla, la marca ya se quitó: sigue ok y avisa a Sentry", async () => {
    m.createClient.mockResolvedValue(sesionJefa());
    const s = servicioLegado(true, 0, { bitacora: true });
    m.crearClienteAdmin.mockReturnValue(s.cliente);
    expect(await confirmarReembolsoLegadoAction(DATOS)).toEqual({ ok: true, datos: { ok: true } });
    expect(s.update).toHaveBeenCalledWith({ requiere_reembolso: false });
    expect(m.capturarError).toHaveBeenCalledWith(
      "panel.reembolso_legado.bitacora",
      expect.anything(),
      expect.objectContaining({ pedidoId: PEDIDO, referencia: "SPEI 123" }),
    );
  });
});
