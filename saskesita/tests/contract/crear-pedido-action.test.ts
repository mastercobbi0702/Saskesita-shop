/**
 * 3h · Contrato de `crearPedidoAction` (spec §3.8, mapa §1 «3h»):
 *  - compuerta `version_esquema() ≥ 36` y service role, o «mantenimiento»;
 *  - Mercado Pago solo con token y bandera (METODO_NO_DISPONIBLE);
 *  - con la tienda encendida, exige la casilla de privacidad (la BD no la guarda);
 *  - llama `crear_pedido` con service role y el `auth_uid` de `auth.getUser()`;
 *  - el anticipo viaja solo si se eligió (y con 2 decimales);
 *  - fija `sk_token` con la vida que da `abrir_acceso`;
 *  - `after(procesarAvisos({pedidoId}))` y NINGÚN correo directo;
 *  - con Mercado Pago, devuelve el enlace de pago;
 *  - los códigos de negocio se traducen con el `mensajeDeError` REAL (residual 3 de 3g);
 *  - B2 T6 (A/H1): manda el precio de cada renglón, el anticipo mínimo de la
 *    preventa y las cifras que vio la clienta (`esperado`); con PRECIO_CAMBIO
 *    devuelve el mensaje del producto y `precioCambio: true`;
 *  - B2 T13 (CAT-06/8): con el pedido creado invalida `productos` con
 *    `updateTag` (la ficha deja de vender la pieza al momento); con error, nada.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const m = vi.hoisted(() => ({
  after: vi.fn(),
  versionEsquema: vi.fn(),
  crearClienteAdmin: vi.fn(),
  getUser: vi.fn(),
  obtenerConfigCheckout: vi.fn(),
  crearPreferencia: vi.fn(),
  fijarCookieAcceso: vi.fn(),
  procesarAvisos: vi.fn(),
  dentroDelLimite: vi.fn(),
  capturarError: vi.fn(),
  enviarCorreo: vi.fn(),
  updateTag: vi.fn(),
}));

vi.mock("next/server", () => ({ after: m.after }));
vi.mock("next/cache", () => ({ updateTag: m.updateTag, revalidateTag: vi.fn(), unstable_cache: <T,>(f: T) => f }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ origin: "https://tienda.test" }),
  cookies: async () => ({ get: () => undefined, set: vi.fn() }),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: m.getUser } }) }));
vi.mock("@/lib/supabase/admin", () => ({ crearClienteAdmin: m.crearClienteAdmin }));
vi.mock("@/lib/datos/pedidos", () => ({ obtenerConfigCheckout: m.obtenerConfigCheckout }));
vi.mock("@/lib/datos/version-esquema", () => ({ versionEsquema: m.versionEsquema, ESQUEMA_MINIMO: 36 }));
vi.mock("@/lib/pagos/mercadopago", () => ({
  mercadoPagoActivo: (c: { mercadoPagoActivo: boolean }) => c.mercadoPagoActivo,
  crearPreferencia: m.crearPreferencia,
}));
vi.mock("@/lib/acceso/cookie", () => ({ fijarCookieAcceso: m.fijarCookieAcceso, leerTokenPedido: vi.fn(), olvidarCookie: vi.fn() }));
vi.mock("@/lib/avisos/procesar", () => ({ procesarAvisos: m.procesarAvisos }));
vi.mock("@/lib/seguridad/rate-limit", () => ({ dentroDelLimite: m.dentroDelLimite, ipDeCabeceras: async () => "1.2.3.4" }));
vi.mock("@/lib/observabilidad", () => ({ capturarError: m.capturarError }));
vi.mock("@/lib/correo/resend", () => ({ correoActivo: () => true, enviarCorreo: m.enviarCorreo }));

import { crearPedidoAction, type EntradaPedido } from "@/lib/datos/acciones-pedido";
import { mensajeDeError } from "@/lib/errores/codigos";

const MANTENIMIENTO = "La tienda está en mantenimiento. Inténtalo de nuevo en unos minutos.";
const RESPUESTA = { numero: "SK-01023", token: "skp_abc", a_pagar_hoy: 1050, pago_vence_en: "2026-12-02T18:00:00Z" };
const ENTRADA: EntradaPedido = {
  email: "ana@ejemplo.com",
  nombre: "Ana",
  direccion: { calle: "Calle 1", ciudad: "Acapulco", estado: "Guerrero", cp: "39300" },
  paqueteria: "estafeta",
  metodoPago: "transferencia_manual",
  items: [
    { varianteId: "v1", cantidad: 1, precio: 600, anticipo: null },
    { varianteId: "v2", cantidad: 1, precio: 999.999, anticipo: 450.556, anticipoMinimo: 300.004 },
  ],
  esperado: { total: 1800, hoy: 1250.556, aPagar: 1250.556 },
};

function fakeAdmin(rpcs: Record<string, { data: unknown; error: unknown }>) {
  const rpc = vi.fn(async (nombre: string, ..._args: unknown[]) => rpcs[nombre] ?? { data: null, error: null });
  const single = vi.fn(async () => ({ data: { id: "pedido-uuid" }, error: null }));
  const from = vi.fn(() => ({ select: () => ({ eq: () => ({ single }) }) }));
  return { rpc, from };
}

let admin: ReturnType<typeof fakeAdmin>;
beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset();
  m.versionEsquema.mockResolvedValue(36);
  admin = fakeAdmin({
    crear_pedido: { data: RESPUESTA, error: null },
    abrir_acceso: { data: { numero: "SK-01023", expira_en: "2026-12-28T00:00:00Z" }, error: null },
  });
  m.crearClienteAdmin.mockReturnValue(admin);
  m.getUser.mockResolvedValue({ data: { user: null } });
  m.obtenerConfigCheckout.mockResolvedValue({ pedidoConfiableActivo: false, mercadoPagoActivo: false });
  m.dentroDelLimite.mockResolvedValue(true);
});

describe("3h · crearPedidoAction", () => {
  it("con un esquema anterior a 0036 responde mantenimiento y alerta", async () => {
    m.versionEsquema.mockResolvedValue(35);
    expect(await crearPedidoAction(ENTRADA)).toEqual({ ok: false, error: MANTENIMIENTO });
    expect(m.capturarError).toHaveBeenCalledWith("pedido.crear.esquema_viejo", expect.anything());
    expect(m.crearClienteAdmin).not.toHaveBeenCalled();
    // Sin la función (antes de la 0036) o con la BD caída, versionEsquema lanza: también mantenimiento.
    m.versionEsquema.mockRejectedValue(new Error("version_esquema: no existe"));
    expect(await crearPedidoAction(ENTRADA)).toEqual({ ok: false, error: MANTENIMIENTO });
    expect(m.crearClienteAdmin).not.toHaveBeenCalled();
    expect(m.updateTag).not.toHaveBeenCalled();
  });

  it("sin service role responde mantenimiento", async () => {
    m.crearClienteAdmin.mockReturnValue(null);
    expect(await crearPedidoAction(ENTRADA)).toEqual({ ok: false, error: MANTENIMIENTO });
  });

  it("Mercado Pago apagado: METODO_NO_DISPONIBLE sin llamar a la BD", async () => {
    expect(await crearPedidoAction({ ...ENTRADA, metodoPago: "mercadopago" })).toEqual({
      ok: false,
      error: mensajeDeError("METODO_NO_DISPONIBLE"),
    });
    expect(admin.rpc).not.toHaveBeenCalledWith("crear_pedido", expect.anything());
  });

  it("tienda encendida sin la casilla de privacidad: no crea el pedido", async () => {
    m.obtenerConfigCheckout.mockResolvedValue({ pedidoConfiableActivo: true, mercadoPagoActivo: false });
    const r = await crearPedidoAction({ ...ENTRADA, aceptaTerminos: true });
    expect(r).toEqual({ ok: false, error: "Para continuar, confirma que leíste el Aviso de privacidad." });
    expect(admin.rpc).not.toHaveBeenCalledWith("crear_pedido", expect.anything());
  });

  it("camino feliz: service role, auth_uid, casillas, anticipo, cookie, avisos y sin correo directo", async () => {
    m.getUser.mockResolvedValue({ data: { user: { id: "u-1" } } });
    const r = await crearPedidoAction({ ...ENTRADA, aceptaTerminos: true, aceptaPrivacidad: true, aceptaPenaPreventa: true });
    expect(r).toEqual({ ok: true, numero: "SK-01023", urlPago: null });
    expect(m.dentroDelLimite).toHaveBeenCalledWith(admin, "checkout:1.2.3.4", 20, 60);
    const [, args] = admin.rpc.mock.calls.find(([n]) => n === "crear_pedido")!;
    const payload = (args as { payload: Record<string, unknown> }).payload;
    expect(payload).toMatchObject({ auth_uid: "u-1", acepta_terminos: true, acepta_privacidad: true, acepta_pena_preventa: true });
    expect(payload.items).toEqual([
      { variante_id: "v1", cantidad: 1, precio: 600 },
      { variante_id: "v2", cantidad: 1, precio: 1000, anticipo: 450.56, anticipo_minimo: 300 },
    ]);
    // B2 T6: lo que vio la clienta, en centavos; crear_pedido lo compara al centavo.
    expect(payload.esperado).toEqual({ total: 1800, hoy: 1250.56, a_pagar: 1250.56 });
    expect(admin.rpc).toHaveBeenCalledWith("abrir_acceso", { p_token: "skp_abc" });
    expect(m.fijarCookieAcceso).toHaveBeenCalledWith("SK-01023", "skp_abc", "2026-12-28T00:00:00Z");
    expect(m.after).toHaveBeenCalledTimes(1);
    await (m.after.mock.calls[0][0] as () => Promise<void>)();
    expect(m.procesarAvisos).toHaveBeenCalledWith({ pedidoId: "pedido-uuid" });
    expect(m.enviarCorreo).not.toHaveBeenCalled();
    expect(m.crearPreferencia).not.toHaveBeenCalled();
    // B2 T13: el pedido apartó piezas; la ficha y el catálogo se leen frescos ya.
    expect(m.updateTag).toHaveBeenCalledTimes(1);
    expect(m.updateTag).toHaveBeenCalledWith("productos");
  });

  it("Mercado Pago encendido: crea la preferencia con el monto y el plazo del servidor", async () => {
    m.obtenerConfigCheckout.mockResolvedValue({ pedidoConfiableActivo: false, mercadoPagoActivo: true });
    m.crearPreferencia.mockResolvedValue({ url: "https://mp/pago" });
    const r = await crearPedidoAction({ ...ENTRADA, metodoPago: "mercadopago" });
    expect(r).toEqual({ ok: true, numero: "SK-01023", urlPago: "https://mp/pago" });
    expect(m.crearPreferencia).toHaveBeenCalledWith({
      numero: "SK-01023",
      descripcion: "Pedido SK-01023 · Saskesita",
      monto: 1050,
      email: "ana@ejemplo.com",
      baseUrl: "https://tienda.test",
      venceEn: "2026-12-02T18:00:00Z",
    });
  });

  it("Mercado Pago lanza (corte de red): el pedido ya existe, responde ok sin enlace y alerta", async () => {
    m.obtenerConfigCheckout.mockResolvedValue({ pedidoConfiableActivo: false, mercadoPagoActivo: true });
    const corte = new TypeError("fetch failed");
    m.crearPreferencia.mockRejectedValue(corte);
    const r = await crearPedidoAction({ ...ENTRADA, metodoPago: "mercadopago" });
    expect(r).toEqual({ ok: true, numero: "SK-01023", urlPago: null });
    expect(m.capturarError).toHaveBeenCalledWith("pago.mp.iniciar_fallo", corte, { numero: "SK-01023" });
    // El pedido existe aunque falle Mercado Pago: también invalida.
    expect(m.updateTag).toHaveBeenCalledWith("productos");
  });

  it("errores: los de negocio se traducen sin alertar; los inesperados alertan", async () => {
    admin.rpc.mockImplementation(async (n: string) =>
      n === "crear_pedido" ? { data: null, error: { message: "FALTA_ACEPTAR_TERMINOS" } } : { data: null, error: null },
    );
    expect(await crearPedidoAction(ENTRADA)).toEqual({ ok: false, error: mensajeDeError("FALTA_ACEPTAR_TERMINOS") });
    expect(m.capturarError).not.toHaveBeenCalled();
    expect(m.updateTag).not.toHaveBeenCalled();

    admin.rpc.mockImplementation(async (n: string) =>
      n === "crear_pedido" ? { data: null, error: { message: "algo raro" } } : { data: null, error: null },
    );
    expect(await crearPedidoAction(ENTRADA)).toEqual({ ok: false, error: "No se pudo crear el pedido. Inténtalo de nuevo." });
    expect(m.capturarError).toHaveBeenCalledWith("pedido.crear.fallo_inesperado", expect.anything(), { codigo: "" });
    expect(m.updateTag).not.toHaveBeenCalled();
  });

  it("un interbloqueo (40P01) se reintenta UNA vez; si se repite, mensaje genérico con alerta", async () => {
    let llamadas = 0;
    admin.rpc.mockImplementation(async (n: string) => {
      if (n === "abrir_acceso") return { data: { numero: "SK-01023", expira_en: "2026-12-28T00:00:00Z" }, error: null };
      if (n !== "crear_pedido") return { data: null, error: null };
      llamadas += 1;
      return llamadas === 1
        ? { data: null, error: { code: "40P01", message: "deadlock detected" } }
        : { data: RESPUESTA, error: null };
    });
    expect(await crearPedidoAction(ENTRADA)).toMatchObject({ ok: true, numero: "SK-01023" });
    expect(llamadas).toBe(2);

    llamadas = 0;
    admin.rpc.mockImplementation(async (n: string) => {
      if (n !== "crear_pedido") return { data: null, error: null };
      llamadas += 1;
      return { data: null, error: { code: "40P01", message: "deadlock detected" } };
    });
    expect(await crearPedidoAction(ENTRADA)).toEqual({ ok: false, error: "No se pudo crear el pedido. Inténtalo de nuevo." });
    expect(llamadas).toBe(2);
    expect(m.capturarError).toHaveBeenCalledWith("pedido.crear.fallo_inesperado", expect.anything(), { codigo: "40P01" });
  });

  it("un error de Postgres que no es de negocio (22P02) da el mensaje genérico aunque cite un código", async () => {
    admin.rpc.mockImplementation(async (n: string) =>
      n === "crear_pedido"
        ? { data: null, error: { code: "22P02", message: 'invalid input syntax for type integer: "SIN_STOCK"' } }
        : { data: null, error: null },
    );
    expect(await crearPedidoAction(ENTRADA)).toEqual({ ok: false, error: "No se pudo crear el pedido. Inténtalo de nuevo." });
    expect(m.capturarError).toHaveBeenCalledWith("pedido.crear.fallo_inesperado", expect.anything(), { codigo: "22P02" });
  });

  // Residual 3 de 3g: antes cada código de `crear_pedido` caía a una tabla local de la acción.
  it.each([
    "CANTIDAD_EXCEDIDA", "CARRITO_VACIO", "CONTRA_ENTREGA_FUERA_ZONA", "CUPON_AGOTADO", "CUPON_EXPIRADO",
    "CUPON_INVALIDO", "CUPON_MINIMO_NO_ALCANZADO", "DIRECCION_REQUERIDA", "LIMITE_PIEZAS_EXCEDIDO",
    "METODO_INVALIDO", "NOMBRE_REQUERIDO", "PAQUETERIA_INVALIDA", "PRODUCTO_NO_DISPONIBLE",
    "EMAIL_INVALIDO", "VARIANTE_INEXISTENTE", "VARIANTE_DUPLICADA", "SIN_STOCK", "DEMASIADOS_INTENTOS",
    "PREVENTA_SIN_CONTRA_ENTREGA", "CUPON_NO_APLICA_PREVENTA", "ANTICIPO_INVALIDO", "ANTICIPO_FUERA_DE_RANGO",
    "PREVENTA_SIN_FECHA", "DEMASIADOS_PEDIDOS_SIN_PAGO", "DEMASIADOS_PEDIDOS_ABIERTOS", "METODO_NO_DISPONIBLE",
    "FALTA_ACEPTAR_TERMINOS", "FALTA_ACEPTAR_PENA_PREVENTA", "TELEFONO_REQUERIDO",
  ])("el código %s de crear_pedido se traduce a su mensaje propio, sin alertar", async (codigo) => {
    admin.rpc.mockImplementation(async (n: string) =>
      n === "crear_pedido" ? { data: null, error: { code: "P0001", message: codigo } } : { data: null, error: null },
    );
    const r = await crearPedidoAction(ENTRADA);
    // Revisión de B7 T8: el tope de la 3.7 dice «escríbenos»; el checkout pone el contacto junto al mensaje.
    expect(r).toEqual({
      ok: false,
      error: mensajeDeError(codigo),
      ...(codigo === "DEMASIADOS_PEDIDOS_ABIERTOS" ? { escribenos: true } : {}),
    });
    expect(mensajeDeError(codigo)).not.toBe(mensajeDeError("NO_EXISTE_ESTE_CODIGO"));
    expect(m.capturarError).not.toHaveBeenCalled();
    expect(m.updateTag).not.toHaveBeenCalled();
  });
});

describe("B2 T6 · crearPedidoAction con PRECIO_CAMBIO (A/H1)", () => {
  const err = (details?: object) => ({
    data: null,
    error: { code: "P0001", message: "PRECIO_CAMBIO", ...(details ? { details: JSON.stringify(details) } : {}) },
  });

  it("con el producto en el detalle: su mensaje y precioCambio, sin alertar", async () => {
    admin.rpc.mockImplementation(async (n: string) =>
      n === "crear_pedido"
        ? err({ productos: [{ producto: "Figura", variante_id: "v1", campo: "precio" }] })
        : { data: null, error: null },
    );
    expect(await crearPedidoAction(ENTRADA)).toEqual({
      ok: false,
      error: "El precio de Figura cambió; revisa tu resumen antes de confirmar.",
      precioCambio: true,
    });
    expect(m.capturarError).not.toHaveBeenCalled();
    expect(admin.rpc).not.toHaveBeenCalledWith("abrir_acceso", expect.anything());
    expect(m.updateTag).not.toHaveBeenCalled();
  });

  it("cambió el total (envío o saldo) o no hay detalle: el mensaje general y precioCambio", async () => {
    admin.rpc.mockImplementation(async (n: string) =>
      n === "crear_pedido" ? err({ productos: [], total: 900, hoy: 900, a_pagar: 900, envio: 250 }) : { data: null, error: null },
    );
    expect(await crearPedidoAction(ENTRADA)).toEqual({
      ok: false,
      error: mensajeDeError("PRECIO_CAMBIO"),
      precioCambio: true,
    });
    admin.rpc.mockImplementation(async (n: string) => (n === "crear_pedido" ? err() : { data: null, error: null }));
    expect(await crearPedidoAction(ENTRADA)).toEqual({
      ok: false,
      error: mensajeDeError("PRECIO_CAMBIO"),
      precioCambio: true,
    });
    expect(m.capturarError).not.toHaveBeenCalled();
  });
});

describe("B2 T8 · crearPedidoAction con contra entrega y WhatsApp (A/H5)", () => {
  const CONTRA_ENTREGA: EntradaPedido = {
    ...ENTRADA,
    metodoPago: "contra_entrega",
    direccion: { ...ENTRADA.direccion, puntoEntrega: "Zócalo de Acapulco" },
  };
  const payloadEnviado = () => {
    const [, args] = admin.rpc.mock.calls.find(([n]) => n === "crear_pedido")!;
    return (args as { payload: Record<string, unknown> }).payload;
  };

  it.each([
    ["sin teléfono", undefined],
    ["con un teléfono incompleto", "744"],
  ])("%s: el mensaje del WhatsApp y la RPC no se llama (tienda apagada o encendida)", async (_caso, telefono) => {
    for (const activo of [false, true]) {
      m.obtenerConfigCheckout.mockResolvedValue({ pedidoConfiableActivo: activo, mercadoPagoActivo: false });
      const r = await crearPedidoAction({ ...CONTRA_ENTREGA, telefono, aceptaTerminos: true, aceptaPrivacidad: true });
      expect(r).toEqual({ ok: false, error: "Para pago contra entrega necesitamos tu WhatsApp (10 dígitos)." });
    }
    expect(admin.rpc).not.toHaveBeenCalledWith("crear_pedido", expect.anything());
  });

  it("con «+52 744 123 4567» viaja en 10 dígitos, también en la dirección", async () => {
    const r = await crearPedidoAction({ ...CONTRA_ENTREGA, telefono: "+52 744 123 4567" });
    expect(r).toMatchObject({ ok: true });
    const payload = payloadEnviado();
    expect(payload.telefono).toBe("7441234567");
    expect((payload.direccion as { telefono: string }).telefono).toBe("7441234567");
  });

  it("un teléfono que no es texto (llamada a mano) no truena: contra entrega pide el WhatsApp; transferencia lo ignora", async () => {
    const numero = 7441234567 as unknown as string;
    expect(await crearPedidoAction({ ...CONTRA_ENTREGA, telefono: numero })).toEqual({
      ok: false,
      error: "Para pago contra entrega necesitamos tu WhatsApp (10 dígitos).",
    });
    expect(admin.rpc).not.toHaveBeenCalledWith("crear_pedido", expect.anything());
    expect(await crearPedidoAction({ ...ENTRADA, telefono: numero })).toMatchObject({ ok: true });
    expect(payloadEnviado().telefono).toBeNull();
  });

  it("con transferencia el teléfono sigue siendo opcional; si viene completo, también se normaliza", async () => {
    expect(await crearPedidoAction(ENTRADA)).toMatchObject({ ok: true });
    expect(payloadEnviado().telefono).toBeNull();
    admin.rpc.mockClear();
    expect(await crearPedidoAction({ ...ENTRADA, telefono: "744 123 4567" })).toMatchObject({ ok: true });
    expect(payloadEnviado().telefono).toBe("7441234567");
  });
});

describe("fase 5 · crearPedidoAction con cierre, cupo y límite", () => {
  const err = (message: string, details: object) => ({
    data: null,
    error: { code: "P0001", message, details: JSON.stringify(details) },
  });

  it("cupo: mensaje con los lugares y el ajuste del carrito, sin alertar", async () => {
    admin.rpc.mockImplementation(async (n: string) =>
      n === "crear_pedido"
        ? err("PREVENTA_SIN_CUPO", { producto: "Figura", variantes: ["v2"], lugares: 1 })
        : { data: null, error: null },
    );
    expect(await crearPedidoAction(ENTRADA)).toEqual({
      ok: false,
      error: "Solo queda 1 lugar en esta preventa (Figura).",
      ajuste: { varianteIds: ["v2"], maximo: 1 },
    });
    expect(m.capturarError).not.toHaveBeenCalled();
  });

  it("límite por persona y cierre", async () => {
    admin.rpc.mockImplementation(async () => err("PREVENTA_LIMITE_PERSONA", { producto: "Figura", variantes: ["v2"], limite: 2, ya: 2 }));
    expect(await crearPedidoAction(ENTRADA)).toMatchObject({
      ok: false,
      error: "Puedes apartar hasta 2 piezas de este producto (Figura); ya tienes 2.",
      ajuste: { maximo: 0 },
    });
    admin.rpc.mockImplementation(async () => err("PREVENTA_CERRADA", { producto: "Figura", variantes: ["v2"] }));
    expect(await crearPedidoAction(ENTRADA)).toMatchObject({ ok: false, error: "Esta preventa ya cerró (Figura)." });
  });
});
