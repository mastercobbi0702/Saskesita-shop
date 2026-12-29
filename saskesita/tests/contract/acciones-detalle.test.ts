/**
 * 3i · Contrato de las acciones del detalle del pedido: cancelar con destino y
 * constancia, «la clienta canceló», llegada por renglón, cancelar preventa, lo
 * de existencia, corregir correo y marcar un aviso como rebotado.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({
  createClient: vi.fn(),
  exigirMismoOrigen: vi.fn(),
  updateTag: vi.fn(),
  after: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: m.createClient }));
vi.mock("@/lib/seguridad/origen", () => ({ exigirMismoOrigen: m.exigirMismoOrigen }));
vi.mock("next/cache", () => ({ updateTag: m.updateTag }));
vi.mock("next/server", () => ({ after: m.after }));
vi.mock("@/lib/avisos/procesar", () => ({ procesarAvisos: vi.fn() }));
vi.mock("@/lib/observabilidad", () => ({ capturarError: vi.fn() }));

import {
  cancelarPedidoAction,
  cancelarSoloPreventaAction,
  registrarCancelacionClientaAction,
} from "@/lib/datos/acciones-cancelacion";
import {
  corregirCorreoAction,
  corregirEnvioAction,
  marcarAvisoRebotadoAction,
  reenviarEnlaceAction,
} from "@/lib/datos/acciones-enlaces-panel";
import { FUERA_DE_ZONA_PANEL } from "@/lib/panel/correccion-envio";
import {
  cancelarPreventaAction,
  enviarLoDeExistenciaAction,
  iniciarPlazoLiquidacionAction,
  marcarExistenciaEntregadaAction,
  registrarLlegadaAction,
  registrarPedidoExistenciaAction,
} from "@/lib/datos/acciones-preventa";
import { clienteFalso } from "../helpers/panel-falso";

const PEDIDO = "22222222-2222-4222-8222-222222222222";
const R1 = "55555555-5555-4555-8555-555555555555";
const AVISADO = "2026-11-28T16:00:00.000Z";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("cancelarPedidoAction", () => {
  it("sin constancia ofrece la elección y repone el catálogo; la causa va como código y la nota interna aparte", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    const r = await cancelarPedidoAction({
      pedidoId: PEDIDO,
      causa: "error_inventario",
      notaInterna: "  Se vendió en el bazar y no se descontó  ",
      destino: "ofrecer_eleccion",
      constancia: null,
    });
    expect(r.ok).toBe(true);
    expect(sb.rpc).toHaveBeenCalledWith("cancelar_pedido_panel", {
      p_pedido_id: PEDIDO,
      p_motivo: "error_inventario",
      p_destino: "ofrecer_eleccion",
      p_constancia: undefined,
      p_nota_interna: "Se vendió en el bazar y no se descontó",
    });
    expect(m.updateTag).toHaveBeenCalledWith("productos");
    expect(m.after).toHaveBeenCalledTimes(1);
  });

  it("sin nota interna no manda texto vacío (B4 T3)", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    await cancelarPedidoAction({
      pedidoId: PEDIDO,
      causa: "danada_antes_envio",
      notaInterna: "   ",
      destino: "ofrecer_eleccion",
      constancia: null,
    });
    expect(sb.rpc).toHaveBeenCalledWith(
      "cancelar_pedido_panel",
      expect.objectContaining({ p_motivo: "danada_antes_envio", p_nota_interna: undefined }),
    );
  });

  it("con destino crédito manda la constancia y traduce CONSTANCIA_REQUERIDA", async () => {
    const sb = clienteFalso({
      cancelar_pedido_panel: { data: null, error: { message: "CONSTANCIA_REQUERIDA" } },
    });
    m.createClient.mockResolvedValue(sb);
    const constancia = { medio: "whatsapp" as const, fecha: AVISADO, telefono_coincide: true, nota: "" };
    const r = await cancelarPedidoAction({ pedidoId: PEDIDO, causa: "paquete_perdido", destino: "credito", constancia });
    expect(sb.rpc).toHaveBeenCalledWith(
      "cancelar_pedido_panel",
      expect.objectContaining({ p_motivo: "paquete_perdido", p_destino: "credito", p_constancia: constancia }),
    );
    expect(r).toMatchObject({ ok: false, codigo: "CONSTANCIA_REQUERIDA" });
    expect(m.after).not.toHaveBeenCalled();
  });

  it("traduce CAUSA_NO_APLICA", async () => {
    const sb = clienteFalso({
      cancelar_pedido_panel: { data: null, error: { message: "CAUSA_NO_APLICA" } },
    });
    m.createClient.mockResolvedValue(sb);
    const r = await cancelarPedidoAction({
      pedidoId: PEDIDO,
      causa: "paquete_regreso",
      destino: "ofrecer_eleccion",
      constancia: null,
    });
    expect(r).toMatchObject({ ok: false, codigo: "CAUSA_NO_APLICA" });
  });
});

describe("registrarCancelacionClientaAction", () => {
  it("todo el pedido no manda renglones; solo la preventa, sí", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    const base = { pedidoId: PEDIDO, origen: "whatsapp" as const, avisadoEn: AVISADO, telefonoCoincide: true, nota: "Escribió que ya no lo quiere" };
    await registrarCancelacionClientaAction({ ...base, itemIds: null });
    await registrarCancelacionClientaAction({ ...base, itemIds: [R1] });
    expect(sb.rpc).toHaveBeenNthCalledWith(1, "cancelar_por_clienta_panel", {
      p_pedido_id: PEDIDO,
      p_origen: "whatsapp",
      p_avisado_en: AVISADO,
      p_telefono_coincide: true,
      p_nota: "Escribió que ya no lo quiere",
      p_item_ids: undefined,
    });
    expect(sb.rpc).toHaveBeenNthCalledWith(
      2,
      "cancelar_por_clienta_panel",
      expect.objectContaining({ p_item_ids: [R1] }),
    );
  });
});

/** B5-bis T14 (T&C 8.1–8.3 y 7.4): «Cancelar solo la preventa (la clienta lo pidió)». */
describe("cancelarSoloPreventaAction", () => {
  const base = { pedidoId: PEDIDO, origen: "correo" as const, avisadoEn: AVISADO, telefonoCoincide: true, nota: "  Pidió cancelar la preventa  " };

  it("sin comprobante en revisión no manda lo que llegó; con él, monto, fecha y referencia", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    await cancelarSoloPreventaAction(base);
    await cancelarSoloPreventaAction({ ...base, recibido: { monto: 50, fechaTransferencia: "2026-12-18", referencia: " REF-1 " } });
    expect(sb.rpc).toHaveBeenNthCalledWith(1, "cancelar_solo_preventa_panel", {
      p_pedido_id: PEDIDO,
      p_origen: "correo",
      p_avisado_en: AVISADO,
      p_telefono_coincide: true,
      p_nota: "Pidió cancelar la preventa",
      p_monto_recibido: undefined,
      p_fecha_transferencia: undefined,
      p_referencia: undefined,
    });
    expect(sb.rpc).toHaveBeenNthCalledWith(
      2,
      "cancelar_solo_preventa_panel",
      expect.objectContaining({ p_monto_recibido: 50, p_fecha_transferencia: "2026-12-18", p_referencia: "REF-1" }),
    );
    expect(m.updateTag).toHaveBeenCalledWith("productos");
  });

  it("traduce el código de la BD y no avisa", async () => {
    const sb = clienteFalso({
      cancelar_solo_preventa_panel: { data: { ok: false, error: "COMPROBANTE_POR_REVISAR" }, error: null },
    });
    m.createClient.mockResolvedValue(sb);
    const r = await cancelarSoloPreventaAction(base);
    expect(r).toMatchObject({ ok: false, codigo: "COMPROBANTE_POR_REVISAR" });
    expect(m.after).not.toHaveBeenCalled();
  });
});

/**
 * B7-quater T1 ([7] y [8]): «vacía = hoy» y «vacío = ahora» los pone la BASE (`v_hoy` de la tienda y
 * `now()`), no el navegador ni el servidor de Next: con el campo vacío la acción manda nulo. Así no
 * queda la ventana de los relojes (el de la computadora de la dueña adelantado, o el del servidor de
 * Next unos segundos delante del de la base justo después de la medianoche de la tienda), en la que la
 * base veía la fecha o la hora como futura. Una fecha o una hora escrita pasa tal cual.
 */
describe("la fecha y la hora vacías las pone la base: la acción manda nulo", () => {
  it("cancelarPedidoAction: constancia con la fecha vacía → nula; escrita, tal cual", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    const constancia = { medio: "whatsapp" as const, fecha: "", telefono_coincide: true, nota: "Prefiero saldo a favor" };
    await cancelarPedidoAction({ pedidoId: PEDIDO, causa: "danada_antes_envio", destino: "credito", constancia });
    await cancelarPedidoAction({
      pedidoId: PEDIDO,
      causa: "danada_antes_envio",
      destino: "credito",
      constancia: { ...constancia, fecha: "2026-12-18" },
    });
    expect(sb.rpc).toHaveBeenNthCalledWith(
      1,
      "cancelar_pedido_panel",
      expect.objectContaining({ p_constancia: { ...constancia, fecha: null } }),
    );
    expect(sb.rpc).toHaveBeenNthCalledWith(
      2,
      "cancelar_pedido_panel",
      expect.objectContaining({ p_constancia: { ...constancia, fecha: "2026-12-18" } }),
    );
    // El objeto de quien llamó no se toca.
    expect(constancia.fecha).toBe("");
  });

  it("cancelarSoloPreventaAction: la fecha de la transferencia vacía → nula; escrita, tal cual", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    const base = { pedidoId: PEDIDO, origen: "whatsapp" as const, avisadoEn: AVISADO, telefonoCoincide: true, nota: "Ya no quiero la preventa" };
    await cancelarSoloPreventaAction({ ...base, recibido: { monto: 50, fechaTransferencia: "" } });
    await cancelarSoloPreventaAction({ ...base, recibido: { monto: 50, fechaTransferencia: "2026-12-18" } });
    expect(sb.rpc).toHaveBeenNthCalledWith(
      1,
      "cancelar_solo_preventa_panel",
      expect.objectContaining({ p_monto_recibido: 50, p_fecha_transferencia: null }),
    );
    expect(sb.rpc).toHaveBeenNthCalledWith(
      2,
      "cancelar_solo_preventa_panel",
      expect.objectContaining({ p_fecha_transferencia: "2026-12-18" }),
    );
  });

  it("«Cuándo avisó» y «Cuándo lo pidió» vacíos → p_avisado_en nulo; escritos, tal cual", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    const clienta = { pedidoId: PEDIDO, origen: "whatsapp" as const, telefonoCoincide: true, nota: "Escribió que ya no lo quiere" };
    await registrarCancelacionClientaAction({ ...clienta, avisadoEn: null, itemIds: null });
    await cancelarSoloPreventaAction({ ...clienta, avisadoEn: null });
    await registrarPedidoExistenciaAction({ pedidoId: PEDIDO, origen: "correo", avisadoEn: null, nota: "Lo pidió por correo" });
    await registrarCancelacionClientaAction({ ...clienta, avisadoEn: AVISADO, itemIds: null });
    const enviados = sb.rpc.mock.calls.map(([fn, args]) => [fn, (args as { p_avisado_en?: unknown }).p_avisado_en]);
    expect(enviados).toEqual([
      ["cancelar_por_clienta_panel", null],
      ["cancelar_solo_preventa_panel", null],
      ["enviar_existencia_mixto", null],
      ["cancelar_por_clienta_panel", AVISADO],
    ]);
  });
});

describe("preventa", () => {
  it("registra la llegada de los renglones marcados", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    await registrarLlegadaAction(PEDIDO, [R1]);
    expect(sb.rpc).toHaveBeenCalledWith("registrar_llegada", { p_pedido_id: PEDIDO, p_item_ids: [R1] });
    expect(m.updateTag).toHaveBeenCalledWith("productos");
  });

  it("sin disponible para apartar vuelve SIN_STOCK_PREVENTA", async () => {
    m.createClient.mockResolvedValue(
      clienteFalso({ registrar_llegada: { data: { ok: false, error: "SIN_STOCK_PREVENTA" }, error: null } }),
    );
    expect(await registrarLlegadaAction(PEDIDO, [R1])).toMatchObject({ ok: false, codigo: "SIN_STOCK_PREVENTA" });
  });

  it("cancela renglones de preventa por proveedor; la nota interna viaja en p_motivo, sin espacios", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    await cancelarPreventaAction({ pedidoId: PEDIDO, itemIds: [R1], causa: "proveedor", notaInterna: "  Descontinuado  " });
    expect(sb.rpc).toHaveBeenCalledWith("cancelar_preventa_renglones", {
      p_pedido_id: PEDIDO,
      p_item_ids: [R1],
      p_causa: "proveedor",
      p_motivo: "Descontinuado",
    });
  });

  it("B4 T13 · sin nota interna también cancela (la clienta lee la etiqueta fija de la causa)", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    await cancelarPreventaAction({ pedidoId: PEDIDO, itemIds: [R1], causa: "retraso" });
    expect(sb.rpc).toHaveBeenCalledWith("cancelar_preventa_renglones", {
      p_pedido_id: PEDIDO,
      p_item_ids: [R1],
      p_causa: "retraso",
      p_motivo: "",
    });
  });

  it("registra que la clienta pidió lo de existencia y luego lo envía con guía", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    await registrarPedidoExistenciaAction({ pedidoId: PEDIDO, origen: "correo", avisadoEn: AVISADO, nota: "Lo pidió por correo" });
    await enviarLoDeExistenciaAction({ pedidoId: PEDIDO, paqueteria: "estafeta", guia: "  EST123  " });
    expect(sb.rpc).toHaveBeenCalledWith("enviar_existencia_mixto", {
      p_pedido_id: PEDIDO,
      p_origen: "correo",
      p_avisado_en: AVISADO,
      p_nota: "Lo pidió por correo",
    });
    expect(sb.rpc).toHaveBeenCalledWith("enviar_lo_de_existencia", {
      p_pedido_id: PEDIDO,
      p_paqueteria: "estafeta",
      p_guia: "EST123",
    });
    expect(m.after).toHaveBeenCalledTimes(2);
  });

  // B4 T10 (C/H8; D12 y D13): la fecha desde la que corren sus 5 días hábiles; sin correo.
  it("«Lo de existencia ya se entregó» llama a marcar_existencia_entregada y no encola avisos", async () => {
    const sb = clienteFalso({ marcar_existencia_entregada: { data: { ok: true }, error: null } });
    m.createClient.mockResolvedValue(sb);
    expect(await marcarExistenciaEntregadaAction(PEDIDO)).toMatchObject({ ok: true });
    expect(sb.rpc).toHaveBeenCalledWith("marcar_existencia_entregada", { p_pedido_id: PEDIDO });
    expect(m.after).not.toHaveBeenCalled();
  });
});

describe("correo y avisos", () => {
  it("corrige el correo y traduce CORREO_INVALIDO", async () => {
    const sb = clienteFalso({
      corregir_correo_pedido: { data: { ok: false, error: "CORREO_INVALIDO" }, error: null },
    });
    m.createClient.mockResolvedValue(sb);
    const r = await corregirCorreoAction(PEDIDO, "  mal@  ", "  Se equivocó  ");
    expect(sb.rpc).toHaveBeenCalledWith("corregir_correo_pedido", {
      p_pedido_id: PEDIDO,
      p_email: "mal@",
      p_motivo: "Se equivocó",
    });
    expect(r).toMatchObject({ ok: false, codigo: "CORREO_INVALIDO" });
  });

  it("marca un aviso como rebotado sin disparar correos", async () => {
    const sb = clienteFalso({ marcar_aviso_rebotado: { data: null, error: null } });
    m.createClient.mockResolvedValue(sb);
    const r = await marcarAvisoRebotadoAction(42, "El buzón no existe");
    expect(r.ok).toBe(true);
    expect(sb.rpc).toHaveBeenCalledWith("marcar_aviso_rebotado", { p_aviso_id: 42, p_nota: "El buzón no existe" });
    expect(m.after).not.toHaveBeenCalled();
  });
});

/** Parte 2 (0052): «Corregir» en «Dirección de envío». */
describe("datos de entrega", () => {
  const DATOS = {
    nombre_destinatario: " Ana Corregida ",
    calle: "Av. Nueva 22",
    ciudad: "Chilpancingo",
    estado: "Guerrero",
    cp: "39000",
    telefono: "744 555 1234",
    punto_entrega: "",
  };
  const MOTIVO = "La clienta se mudó";

  it("normaliza, llama a corregir_envio_pedido y al terminar procesa los avisos", async () => {
    const sb = clienteFalso({ corregir_envio_pedido: { data: { ok: true, auditoria_id: 9 }, error: null } });
    m.createClient.mockResolvedValue(sb);
    const r = await corregirEnvioAction(PEDIDO, DATOS, `  ${MOTIVO}  `);
    expect(r).toMatchObject({ ok: true });
    expect(sb.rpc).toHaveBeenCalledWith("corregir_envio_pedido", {
      p_pedido_id: PEDIDO,
      p_datos: {
        nombre_destinatario: "Ana Corregida",
        calle: "Av. Nueva 22",
        ciudad: "Chilpancingo",
        estado: "Guerrero",
        cp: "39000",
        telefono: "7445551234",
        punto_entrega: "",
      },
      p_motivo: MOTIVO,
    });
    expect(m.after).toHaveBeenCalledTimes(1);
  });

  it("lo que falta o está mal no llega a la BD, con el texto del panel", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    expect(await corregirEnvioAction(PEDIDO, { ...DATOS, calle: " " }, MOTIVO)).toEqual({
      ok: false,
      codigo: "DIRECCION_REQUERIDA",
      error: "Completa quién recibe, la calle y número, la ciudad y el código postal.",
    });
    expect(await corregirEnvioAction(PEDIDO, { ...DATOS, telefono: "12345" }, MOTIVO)).toEqual({
      ok: false,
      codigo: "TELEFONO_INVALIDO",
      error: "El teléfono debe tener 10 dígitos.",
    });
    expect(await corregirEnvioAction(PEDIDO, DATOS, "abc")).toEqual({
      ok: false,
      codigo: "MOTIVO_CORRECCION_INVALIDO",
      error: "Escribe el motivo (de 5 a 500 caracteres).",
    });
    expect(sb.rpc).not.toHaveBeenCalled();
    expect(m.after).not.toHaveBeenCalled();
  });

  it("fuera de Acapulco en contra entrega da el texto del panel; ya enviado, el suyo; sin avisos", async () => {
    m.createClient.mockResolvedValue(
      clienteFalso({ corregir_envio_pedido: { data: { ok: false, error: "CONTRA_ENTREGA_FUERA_ZONA" }, error: null } }),
    );
    expect(await corregirEnvioAction(PEDIDO, DATOS, MOTIVO)).toEqual({
      ok: false,
      codigo: "CONTRA_ENTREGA_FUERA_ZONA",
      error: FUERA_DE_ZONA_PANEL,
    });
    m.createClient.mockResolvedValue(
      clienteFalso({ corregir_envio_pedido: { data: { ok: false, error: "ENTREGA_YA_NO_EDITABLE" }, error: null } }),
    );
    expect(await corregirEnvioAction(PEDIDO, DATOS, MOTIVO)).toEqual({
      ok: false,
      codigo: "ENTREGA_YA_NO_EDITABLE",
      error: "Este pedido ya salió o está cerrado: sus datos de entrega ya no se pueden cambiar.",
    });
    m.createClient.mockResolvedValue(
      clienteFalso({ corregir_envio_pedido: { data: null, error: { message: "ROL_INSUFICIENTE" } } }),
    );
    expect(await corregirEnvioAction(PEDIDO, DATOS, MOTIVO)).toMatchObject({ ok: false, codigo: "ROL_INSUFICIENTE" });
    expect(m.after).not.toHaveBeenCalled();
  });

  it("con los mismos datos la BD responde sin_cambio: la acción lo da por bueno, sin error", async () => {
    const sb = clienteFalso({ corregir_envio_pedido: { data: { ok: true, sin_cambio: true }, error: null } });
    m.createClient.mockResolvedValue(sb);
    expect(await corregirEnvioAction(PEDIDO, DATOS, MOTIVO)).toEqual({ ok: true, datos: { ok: true, sin_cambio: true } });
    expect(sb.rpc).toHaveBeenCalledTimes(1);
  });
});

/** 3k · Tarea 17 (3i n.º 6): toda acción del detalle exige el mismo origen ANTES de tocar la BD. */
describe("exigirMismoOrigen", () => {
  const llamadas: [string, () => Promise<unknown>][] = [
    ["cancelarPedidoAction", () => cancelarPedidoAction({ pedidoId: PEDIDO, causa: "error_inventario", destino: "ofrecer_eleccion", constancia: null })],
    [
      "registrarCancelacionClientaAction",
      () => registrarCancelacionClientaAction({ pedidoId: PEDIDO, origen: "whatsapp", avisadoEn: AVISADO, telefonoCoincide: true, nota: "Escribió que ya no lo quiere", itemIds: null }),
    ],
    [
      "cancelarSoloPreventaAction",
      () => cancelarSoloPreventaAction({ pedidoId: PEDIDO, origen: "whatsapp", avisadoEn: AVISADO, telefonoCoincide: true, nota: "Pidió cancelar la preventa" }),
    ],
    ["registrarLlegadaAction", () => registrarLlegadaAction(PEDIDO, [R1])],
    ["iniciarPlazoLiquidacionAction", () => iniciarPlazoLiquidacionAction("66666666-6666-4666-8666-666666666666", PEDIDO)],
    ["cancelarPreventaAction", () => cancelarPreventaAction({ pedidoId: PEDIDO, itemIds: [R1], causa: "proveedor", notaInterna: "Descontinuado" })],
    ["registrarPedidoExistenciaAction", () => registrarPedidoExistenciaAction({ pedidoId: PEDIDO, origen: "correo", avisadoEn: AVISADO, nota: "Lo pidió por correo" })],
    ["enviarLoDeExistenciaAction", () => enviarLoDeExistenciaAction({ pedidoId: PEDIDO, paqueteria: "estafeta", guia: "EST123" })],
    ["marcarExistenciaEntregadaAction", () => marcarExistenciaEntregadaAction(PEDIDO)],
    ["reenviarEnlaceAction", () => reenviarEnlaceAction(PEDIDO, false)],
    ["corregirCorreoAction", () => corregirCorreoAction(PEDIDO, "bien@ejemplo.mx", "Se equivocó")],
    [
      "corregirEnvioAction",
      () =>
        corregirEnvioAction(
          PEDIDO,
          { nombre_destinatario: "Ana", calle: "Av. Nueva 22", ciudad: "Chilpancingo", estado: "Guerrero", cp: "39000", telefono: "", punto_entrega: "" },
          "La clienta se mudó",
        ),
    ],
    ["marcarAvisoRebotadoAction", () => marcarAvisoRebotadoAction(42, "El buzón no existe")],
  ];

  it.each(llamadas)("%s: con un origen ajeno rechaza y no llama a ninguna RPC", async (_nombre, llamar) => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    m.exigirMismoOrigen.mockRejectedValueOnce(new Error("Origen no permitido"));
    await expect(llamar()).rejects.toThrow("Origen no permitido");
    expect(sb.rpc).not.toHaveBeenCalled();
    expect(m.after).not.toHaveBeenCalled();
  });

  it.each(llamadas)("%s: con el mismo origen lo comprueba una vez y sigue", async (_nombre, llamar) => {
    m.createClient.mockResolvedValue(clienteFalso());
    await llamar();
    expect(m.exigirMismoOrigen).toHaveBeenCalledOnce();
  });
});

describe("constancia por mensaje en la tienda web (P6·T7; diseño 17.6)", () => {
  it("las cuatro mandan «chat:<id>» tal cual, sin hora (la pone la base con la del mensaje)", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    await cancelarPedidoAction({
      pedidoId: PEDIDO,
      causa: "error_inventario",
      destino: "credito",
      constancia: { medio: "chat:42", fecha: "", telefono_coincide: false, nota: "Mensaje en la tienda web n.º 42: «Hola»" },
    });
    await registrarCancelacionClientaAction({
      pedidoId: PEDIDO,
      origen: "chat:42",
      avisadoEn: null,
      telefonoCoincide: false,
      nota: "Mensaje en la tienda web n.º 42: «Hola»",
      itemIds: null,
    });
    await cancelarSoloPreventaAction({
      pedidoId: PEDIDO,
      origen: "chat:42",
      avisadoEn: null,
      telefonoCoincide: false,
      nota: "Mensaje en la tienda web n.º 42: «Hola»",
      recibido: null,
    });
    await registrarPedidoExistenciaAction({
      pedidoId: PEDIDO,
      origen: "chat:42",
      avisadoEn: null,
      nota: "Mensaje en la tienda web n.º 42: «Hola»",
    });
    const args = (nombre: string) => sb.rpc.mock.calls.find(([n]) => n === nombre)?.[1];
    expect(args("cancelar_pedido_panel")).toMatchObject({
      p_constancia: { medio: "chat:42", fecha: null, telefono_coincide: false, nota: "Mensaje en la tienda web n.º 42: «Hola»" },
    });
    for (const nombre of ["cancelar_por_clienta_panel", "cancelar_solo_preventa_panel"])
      expect(args(nombre), nombre).toMatchObject({ p_origen: "chat:42", p_avisado_en: null, p_telefono_coincide: false });
    expect(args("enviar_existencia_mixto")).toEqual({
      p_pedido_id: PEDIDO,
      p_origen: "chat:42",
      p_avisado_en: null,
      p_nota: "Mensaje en la tienda web n.º 42: «Hola»",
    });
  });
});
