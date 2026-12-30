/**
 * 3j · Contrato de las acciones de devoluciones (acciones-devoluciones.ts).
 * Sin BD: número de pedido normalizado, argumentos de cada RPC, renglones
 * cancelados fuera, reingreso que invalida el catálogo y avisos con after().
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({
  createClient: vi.fn(),
  exigirMismoOrigen: vi.fn(),
  updateTag: vi.fn(),
  after: vi.fn(),
  crearClienteAdmin: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: m.createClient }));
vi.mock("@/lib/seguridad/origen", () => ({ exigirMismoOrigen: m.exigirMismoOrigen }));
vi.mock("next/cache", () => ({ updateTag: m.updateTag }));
vi.mock("next/server", () => ({ after: m.after }));
vi.mock("@/lib/avisos/procesar", () => ({ procesarAvisos: vi.fn() }));
vi.mock("@/lib/observabilidad", () => ({ capturarError: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ crearClienteAdmin: m.crearClienteAdmin }));
// P6·T7: la búsqueda suma los mensajes que sirven de constancia (diseño 17.6).
const leer = vi.hoisted(() => ({ mensajesParaConstancia: vi.fn(async (_p: string) => [] as unknown[]) }));
vi.mock("@/lib/chat/leer", () => leer);

import {
  buscarPedidoDevolucionAction,
  marcarDevolucionEnviadaAction,
  marcarDevolucionRecibidaAction,
  prepararFotoDevolucionAction,
  recibirConDescuentoAction,
  rechazarDevolucionAction,
  registrarDevolucionAction,
} from "@/lib/datos/acciones-devoluciones";
import { clienteFalso, servicioFalso } from "../helpers/panel-falso";

const PEDIDO = "22222222-2222-4222-8222-222222222222";
const DEV = "44444444-4444-4444-8444-444444444444";
const ITEM = "55555555-5555-4555-8555-555555555555";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("buscarPedidoDevolucionAction", () => {
  it("un número que no es de pedido no consulta la BD", async () => {
    expect(await buscarPedidoDevolucionAction("hola")).toMatchObject({ ok: false, codigo: "PEDIDO_INEXISTENTE" });
    expect(m.createClient).not.toHaveBeenCalled();
  });

  it("devuelve los renglones vivos del pedido", async () => {
    m.createClient.mockResolvedValue(
      clienteFalso({}, {
        pedidos: {
          id: PEDIDO,
          numero: "SK-01023",
          estado: "entregado",
          existencia_enviada_en: null,
          pedido_items: [
            { id: ITEM, producto_nombre: "Figura Kuromi", variante_desc: "Única", cantidad: 1, cancelado_en: null, es_preventa: false },
            { id: "otro", producto_nombre: "Llavero", variante_desc: null, cantidad: 2, cancelado_en: "2026-11-01T00:00:00Z", es_preventa: false },
          ],
        },
      }),
    );
    expect(await buscarPedidoDevolucionAction("#1023")).toEqual({
      ok: true,
      datos: {
        pedidoId: PEDIDO,
        numero: "SK-01023",
        estado: "entregado",
        soloExistencia: false,
        renglones: [{ id: ITEM, descripcion: "Figura Kuromi · Única", cantidad: 1, esPreventa: false }],
        mensajes: [],
      },
    });
  });

  // B4 T10 (C/H8): un mixto atrasado con lo de existencia ya enviado espera la preventa; el
  // registro solo deja marcar las piezas de existencia (la BD rechaza la preventa).
  it("mixto que espera la preventa con lo de existencia enviado: soloExistencia y es_preventa por renglón", async () => {
    m.createClient.mockResolvedValue(
      clienteFalso({}, {
        pedidos: {
          id: PEDIDO,
          numero: "SK-01023",
          estado: "preventa_anticipo",
          existencia_enviada_en: "2026-12-10T18:00:00Z",
          pedido_items: [
            { id: ITEM, producto_nombre: "Figura Kuromi", variante_desc: null, cantidad: 1, cancelado_en: null, es_preventa: false },
            { id: "pv", producto_nombre: "Figura Pochacco", variante_desc: null, cantidad: 1, cancelado_en: null, es_preventa: true },
          ],
        },
      }),
    );
    const r = await buscarPedidoDevolucionAction("SK-01023");
    expect(r).toMatchObject({
      ok: true,
      datos: {
        soloExistencia: true,
        renglones: [
          { id: ITEM, esPreventa: false },
          { id: "pv", esPreventa: true },
        ],
      },
    });
    // Sin lo de existencia enviado, o ya enviada la preventa, no.
    for (const [estado, enviada] of [["preventa_anticipo", null], ["enviado", "2026-12-10T18:00:00Z"]] as const) {
      m.createClient.mockResolvedValue(
        clienteFalso({}, {
          pedidos: { id: PEDIDO, numero: "SK-01023", estado, existencia_enviada_en: enviada, pedido_items: [] },
        }),
      );
      expect(await buscarPedidoDevolucionAction("SK-01023"), `${estado}`).toMatchObject({ datos: { soloExistencia: false } });
    }
  });

  it("si no existe lo dice sin más datos", async () => {
    m.createClient.mockResolvedValue(clienteFalso());
    expect(await buscarPedidoDevolucionAction("SK-09999")).toMatchObject({ ok: false, codigo: "PEDIDO_INEXISTENTE" });
  });
});

describe("registrar, enviada, recibida y rechazar", () => {
  it("registrar manda null si no se eligieron piezas y devuelve el id", async () => {
    const sb = clienteFalso({ registrar_devolucion_panel: { data: { devolucion_id: DEV, ya_existia: false }, error: null } });
    m.createClient.mockResolvedValue(sb);
    const r = await registrarDevolucionAction({
      pedidoId: PEDIDO,
      tipo: "revocacion",
      origen: "whatsapp",
      avisadoEn: "2026-11-27T17:30:00.000Z",
      itemIds: [],
      nota: "  Me escribió por WhatsApp  ",
    });
    expect(r).toEqual({ ok: true, datos: DEV });
    expect(sb.rpc).toHaveBeenCalledWith("registrar_devolucion_panel", {
      p_pedido_id: PEDIDO,
      p_tipo: "revocacion",
      p_origen: "whatsapp",
      p_avisado_en: "2026-11-27T17:30:00.000Z",
      p_item_ids: null,
      p_nota: "Me escribió por WhatsApp",
    });
    expect(m.after).toHaveBeenCalledTimes(1);
  });

  // B7-ter T1 (D-b): si la base devolvió la solicitud que ya había, el panel lo dice y no recarga.
  // Revisión: la que ya había puede ser la misma (doble clic, o la misma hora y tipo aunque ya se haya
  // resuelto) o una revocación abierta: el texto ya no dice que siempre es «una solicitud abierta».
  it("si ya había una solicitud abierta, no la da por registrada: lo dice", async () => {
    const sb = clienteFalso({ registrar_devolucion_panel: { data: { devolucion_id: DEV, ya_existia: true }, error: null } });
    m.createClient.mockResolvedValue(sb);
    const r = await registrarDevolucionAction({
      pedidoId: PEDIDO,
      tipo: "revocacion",
      origen: "whatsapp",
      avisadoEn: "2026-11-27T17:30:00.000Z",
      itemIds: [ITEM],
      nota: "Quiere devolver otra pieza",
    });
    expect(r).toEqual({
      ok: false,
      codigo: "SOLICITUD_YA_ABIERTA",
      error:
        "Esta solicitud ya estaba registrada (con el mismo mensaje o la misma hora) o hay una devolución de este pedido que sigue abierta; no se creó otra. Si es otro mensaje, regístralo con su propia hora; otra devolución se registra cuando se resuelva la abierta.",
    });
    expect(m.after).not.toHaveBeenCalled();
  });

  it("enviada sin guía manda null", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    await marcarDevolucionEnviadaAction({
      devolucionId: DEV,
      pedidoId: PEDIDO,
      guia: "  ",
      enviadoEn: "2026-11-27T17:30:00.000Z",
    });
    expect(sb.rpc).toHaveBeenCalledWith("marcar_devolucion_enviada", {
      p_devolucion_id: DEV,
      p_guia: null,
      p_enviado_en: "2026-11-27T17:30:00.000Z",
    });
  });

  it("recibida invalida el catálogo (reingreso) y manda el punto si fue en persona", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    const r = await marcarDevolucionRecibidaAction({
      devolucionId: DEV,
      pedidoId: PEDIDO,
      nota: "Llegó completa",
      puntoEntrega: "Zócalo de Acapulco",
    });
    expect(r.ok).toBe(true);
    expect(sb.rpc).toHaveBeenCalledWith("marcar_devolucion_recibida", {
      p_devolucion_id: DEV,
      p_nota: "Llegó completa",
      p_punto_entrega: "Zócalo de Acapulco",
    });
    expect(m.updateTag).toHaveBeenCalledWith("productos");
    expect(m.after).toHaveBeenCalledTimes(1);
  });

  it("un error de la BD no invalida nada", async () => {
    m.createClient.mockResolvedValue(
      clienteFalso({ marcar_devolucion_recibida: { data: { ok: false, error: "DEVOLUCION_NO_RECIBIBLE" }, error: null } }),
    );
    const r = await marcarDevolucionRecibidaAction({ devolucionId: DEV, pedidoId: PEDIDO, nota: "x", puntoEntrega: null });
    expect(r).toMatchObject({ ok: false, codigo: "DEVOLUCION_NO_RECIBIBLE" });
    expect(m.updateTag).not.toHaveBeenCalled();
    expect(m.after).not.toHaveBeenCalled();
  });

  it("rechazar manda el motivo de la lista cerrada", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    await rechazarDevolucionAction({ devolucionId: DEV, pedidoId: PEDIDO, motivo: "incompleta", nota: "Faltó la caja " });
    expect(sb.rpc).toHaveBeenCalledWith("rechazar_devolucion", {
      p_devolucion_id: DEV,
      p_motivo: "incompleta",
      p_nota: "Faltó la caja",
    });
  });

  // B4 T6 (C/H3; D2): «pieza usada» ya no rechaza (va por descuento con fotos); una reclamación
  // que no procede lleva la explicación que lee la clienta.
  it("rechazar una reclamación manda «no_procede» con la explicación", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    await rechazarDevolucionAction({
      devolucionId: DEV,
      pedidoId: PEDIDO,
      motivo: "no_procede",
      nota: "El rayón no viene de fábrica",
    });
    expect(sb.rpc).toHaveBeenCalledWith("rechazar_devolucion", {
      p_devolucion_id: DEV,
      p_motivo: "no_procede",
      p_nota: "El rayón no viene de fábrica",
    });
    type Motivo = Parameters<typeof rechazarDevolucionAction>[0]["motivo"];
    // @ts-expect-error «pieza_usada» ya no es un motivo de rechazo (D2): tsc lo rechaza.
    const usada: Motivo = "pieza_usada";
    expect(usada).toBe("pieza_usada");
  });
});

// B4 T5 (C/H3; T&C 8.4 y 8.5; D4): fotos del daño en el bucket privado «devoluciones» y
// «Recibir con descuento por daño», solo la administradora.
describe("prepararFotoDevolucionAction (B4 T5, D4)", () => {
  it("solo PNG, JPG o WEBP de hasta 4 MB: lo demás no se firma ni consulta la BD", async () => {
    const malos: [string, number][] = [
      ["application/pdf", 100],
      ["text/html", 100],
      ["constructor", 100],
      ["image/png", 0],
      ["image/jpeg", 4 * 1024 * 1024 + 1],
    ];
    for (const [mime, tamano] of malos) {
      expect(await prepararFotoDevolucionAction({ devolucionId: DEV, mime, tamano }), `${mime} ${tamano}`).toMatchObject({
        ok: false,
        codigo: "FOTOS_REQUERIDAS",
        error: "Sube de 1 a 4 fotos del daño (PNG, JPG o WEBP de hasta 4 MB).",
      });
    }
    expect(m.createClient).not.toHaveBeenCalled();
    expect(m.crearClienteAdmin).not.toHaveBeenCalled();
  });

  it("una devolución que no es un uuid no arma ruta", async () => {
    expect(
      await prepararFotoDevolucionAction({ devolucionId: "../otra", mime: "image/png", tamano: 100 }),
    ).toMatchObject({ ok: false, codigo: "RUTA_INVALIDA" });
    expect(m.crearClienteAdmin).not.toHaveBeenCalled();
  });

  it("exige a la administradora antes de tocar el almacenamiento", async () => {
    const sb = clienteFalso({ es_personal: { data: false, error: null } });
    m.createClient.mockResolvedValue(sb);
    expect(await prepararFotoDevolucionAction({ devolucionId: DEV, mime: "image/png", tamano: 100 })).toMatchObject({
      ok: false,
      codigo: "ROL_INSUFICIENTE",
    });
    expect(sb.rpc).toHaveBeenCalledWith("es_personal", { p_roles: ["administradora"] });
    expect(m.crearClienteAdmin).not.toHaveBeenCalled();
  });

  it("firma la subida en devoluciones/<devolución>/<uuid>.<ext>", async () => {
    m.createClient.mockResolvedValue(clienteFalso());
    for (const [mime, ext] of [["image/jpeg", "jpg"], ["image/png", "png"], ["image/webp", "webp"]] as const) {
      const s = servicioFalso();
      m.crearClienteAdmin.mockReturnValue(s.cliente);
      const r = await prepararFotoDevolucionAction({ devolucionId: DEV, mime, tamano: 4 * 1024 * 1024 });
      expect(r.ok, mime).toBe(true);
      if (!r.ok) continue;
      expect(r.datos.ruta).toMatch(new RegExp(`^${DEV}/[0-9a-f-]{36}\\.${ext}$`));
      expect(r.datos.token).toBe("tok");
      expect(s.cliente.storage.from).toHaveBeenCalledWith("devoluciones");
      expect(s.bucket.createSignedUploadUrl).toHaveBeenCalledWith(r.datos.ruta);
    }
  });

  it("si Storage no firma, error genérico", async () => {
    m.createClient.mockResolvedValue(clienteFalso());
    m.crearClienteAdmin.mockReturnValue(servicioFalso(undefined, { firma: true }).cliente);
    expect(await prepararFotoDevolucionAction({ devolucionId: DEV, mime: "image/png", tamano: 10 })).toMatchObject({
      ok: false,
      codigo: "ERROR_DESCONOCIDO",
    });
  });
});

describe("recibirConDescuentoAction (B4 T5, C/H3)", () => {
  const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
  const FOTO = `${DEV}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg`;
  const FOTO2 = `${DEV}/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.jpg`;
  const base = {
    devolucionId: DEV,
    pedidoId: PEDIDO,
    descuento: 40,
    motivo: "  Rayón profundo en el frente  ",
    fotos: [FOTO, FOTO2],
    nota: "  Llegó rayada  ",
    puntoEntrega: null,
    reingresar: false,
  };
  const OK = { ok: true, estado: "compensada", compensacion_id: "c1", total: true, monto_compensacion: 210 };

  it("revisa los bytes de cada foto ANTES de la RPC y la llama con los parámetros exactos", async () => {
    const sb = clienteFalso({ recibir_devolucion_con_descuento: { data: OK, error: null } });
    m.createClient.mockResolvedValue(sb);
    const s = servicioFalso(JPG);
    m.crearClienteAdmin.mockReturnValue(s.cliente);
    const r = await recibirConDescuentoAction(base);
    expect(r).toEqual({ ok: true, datos: OK });
    expect(s.cliente.storage.from).toHaveBeenCalledWith("devoluciones");
    expect(s.bucket.download.mock.calls.map((c: unknown[]) => c[0])).toEqual([FOTO, FOTO2]);
    const orden = sb.rpc.mock.invocationCallOrder.at(-1)!;
    expect(Math.max(...s.bucket.download.mock.invocationCallOrder)).toBeLessThan(orden);
    expect(sb.rpc).toHaveBeenLastCalledWith("recibir_devolucion_con_descuento", {
      p_devolucion_id: DEV,
      p_descuento: 40,
      p_motivo: "Rayón profundo en el frente",
      p_fotos: [FOTO, FOTO2],
      p_nota: "Llegó rayada",
      p_punto_entrega: undefined,
      p_reingresar: false,
    });
    expect(s.bucket.remove).not.toHaveBeenCalled();
    // D6: por omisión la pieza dañada no vuelve a la venta; el catálogo no cambia.
    expect(m.updateTag).not.toHaveBeenCalled();
    expect(m.after).toHaveBeenCalledTimes(1);
  });

  it("con «La pieza se puede volver a vender» y punto de entrega, invalida el catálogo", async () => {
    const sb = clienteFalso({ recibir_devolucion_con_descuento: { data: OK, error: null } });
    m.createClient.mockResolvedValue(sb);
    m.crearClienteAdmin.mockReturnValue(servicioFalso(JPG).cliente);
    await recibirConDescuentoAction({ ...base, reingresar: true, puntoEntrega: "Zócalo de Acapulco" });
    expect(sb.rpc).toHaveBeenLastCalledWith(
      "recibir_devolucion_con_descuento",
      expect.objectContaining({ p_punto_entrega: "Zócalo de Acapulco", p_reingresar: true }),
    );
    expect(m.updateTag).toHaveBeenCalledWith("productos");
  });

  it("bytes que no son la imagen que dice su ruta: borra las fotos y no llama la RPC", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    const s = servicioFalso(new Uint8Array([0x25, 0x50, 0x44, 0x46]));
    m.crearClienteAdmin.mockReturnValue(s.cliente);
    expect(await recibirConDescuentoAction(base)).toMatchObject({ ok: false, codigo: "FOTOS_REQUERIDAS" });
    expect(s.bucket.remove).toHaveBeenCalledWith([FOTO, FOTO2]);
    expect(sb.rpc).not.toHaveBeenCalledWith("recibir_devolucion_con_descuento", expect.anything());
    expect(m.after).not.toHaveBeenCalled();
  });

  it("si una foto no se puede descargar, no llama la RPC", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    m.crearClienteAdmin.mockReturnValue(servicioFalso(JPG, { descarga: true }).cliente);
    expect(await recibirConDescuentoAction(base)).toMatchObject({ ok: false, codigo: "FOTOS_REQUERIDAS" });
    expect(sb.rpc).not.toHaveBeenCalledWith("recibir_devolucion_con_descuento", expect.anything());
  });

  it("sin fotos, con más de 4 o repetidas: FOTOS_REQUERIDAS; una ruta de otra devolución: RUTA_INVALIDA", async () => {
    m.createClient.mockResolvedValue(clienteFalso());
    m.crearClienteAdmin.mockReturnValue(servicioFalso(JPG).cliente);
    const cinco = [1, 2, 3, 4, 5].map((i) => `${DEV}/0000000${i}-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg`);
    for (const fotos of [[], cinco, [FOTO, FOTO]]) {
      expect(await recibirConDescuentoAction({ ...base, fotos }), String(fotos.length)).toMatchObject({
        ok: false,
        codigo: "FOTOS_REQUERIDAS",
      });
    }
    const ajenas = [
      `${PEDIDO}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg`,
      `${DEV}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.pdf`,
      `${DEV}/../aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg`,
    ];
    for (const ruta of ajenas) {
      expect(await recibirConDescuentoAction({ ...base, fotos: [ruta] }), ruta).toMatchObject({
        ok: false,
        codigo: "RUTA_INVALIDA",
      });
    }
    expect(m.crearClienteAdmin).not.toHaveBeenCalled();
  });

  it("sin ser administradora no toca el almacenamiento", async () => {
    const sb = clienteFalso({ es_personal: { data: false, error: null } });
    m.createClient.mockResolvedValue(sb);
    expect(await recibirConDescuentoAction(base)).toMatchObject({ ok: false, codigo: "ROL_INSUFICIENTE" });
    expect(sb.rpc).toHaveBeenCalledWith("es_personal", { p_roles: ["administradora"] });
    expect(m.crearClienteAdmin).not.toHaveBeenCalled();
  });

  it("si la BD lo rechaza (pasa del tope), borra las fotos y no invalida ni avisa nada", async () => {
    m.createClient.mockResolvedValue(
      clienteFalso({ recibir_devolucion_con_descuento: { data: null, error: { message: "DESCUENTO_EXCEDE_TOPE" } } }),
    );
    const s = servicioFalso(JPG);
    m.crearClienteAdmin.mockReturnValue(s.cliente);
    expect(await recibirConDescuentoAction(base)).toMatchObject({
      ok: false,
      codigo: "DESCUENTO_EXCEDE_TOPE",
      error: "El descuento pasa del tope permitido para esas piezas.",
    });
    expect(s.bucket.remove).toHaveBeenCalledWith([FOTO, FOTO2]);
    expect(m.updateTag).not.toHaveBeenCalled();
    expect(m.after).not.toHaveBeenCalled();
  });

  it("con un error que no es un rechazo de la RPC (la red), no borra: la devolución pudo quedar con ellas", async () => {
    m.createClient.mockResolvedValue(
      clienteFalso({ recibir_devolucion_con_descuento: { data: null, error: { message: "TypeError: fetch failed" } } }),
    );
    const s = servicioFalso(JPG);
    m.crearClienteAdmin.mockReturnValue(s.cliente);
    expect(await recibirConDescuentoAction(base)).toMatchObject({ ok: false });
    expect(s.bucket.remove).not.toHaveBeenCalled();
  });
});

describe("constancia por mensaje en la tienda web (P6·T7; diseño 17.6)", () => {
  const MENSAJE = {
    id: 42,
    conversacion_id: "11111111-1111-4111-8111-111111111111",
    creado_en: "2026-12-28T18:30:00Z",
    texto: "Llegó rota",
    sobre_este_pedido: true,
    fotos: 1,
  };

  it("la búsqueda trae los mensajes del pedido para «¿Cuál mensaje?»", async () => {
    m.createClient.mockResolvedValue(
      clienteFalso({}, {
        pedidos: { id: PEDIDO, numero: "SK-01023", estado: "entregado", existencia_enviada_en: null, pedido_items: [] },
      }),
    );
    leer.mensajesParaConstancia.mockResolvedValueOnce([MENSAJE]);
    expect(await buscarPedidoDevolucionAction("SK-01023")).toMatchObject({ ok: true, datos: { mensajes: [MENSAJE] } });
    expect(leer.mensajesParaConstancia).toHaveBeenCalledWith(PEDIDO);
  });

  it("con mensaje manda «chat:<id>» y la hora nula (la pone la base)", async () => {
    const sb = clienteFalso({ registrar_devolucion_panel: { data: { devolucion_id: DEV, ya_existia: false }, error: null } });
    m.createClient.mockResolvedValue(sb);
    const r = await registrarDevolucionAction({
      pedidoId: PEDIDO,
      tipo: "defecto",
      origen: "chat:42",
      avisadoEn: null,
      itemIds: [ITEM],
      nota: "Mensaje en la tienda web n.º 42: «Llegó rota»",
    });
    expect(r).toEqual({ ok: true, datos: DEV });
    expect(sb.rpc).toHaveBeenCalledWith("registrar_devolucion_panel", {
      p_pedido_id: PEDIDO,
      p_tipo: "defecto",
      p_origen: "chat:42",
      p_avisado_en: null,
      p_item_ids: [ITEM],
      p_nota: "Mensaje en la tienda web n.º 42: «Llegó rota»",
    });
  });
});
