/**
 * Fase 3g · «Lo que sigue» con elegir compensación, cancelar o devolver y mixto
 * atrasado (spec §4, A.1.1, A.2). Cubre los residuales de 3e que le tocan a
 * «Mi pedido»: «Solo la preventa» según `existencia_enviada` (1), el código del
 * reembolso sin fiarse de `requiere_codigo` (2), explicar por qué no hay botón
 * (5) y el cargo vencido del envío extra (F13, 3d). Sin jsdom: HTML estático,
 * con los módulos de cliente y de servidor simulados.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));
vi.mock("@/lib/datos/acciones-mi-pedido", () => ({
  prepararSubidaAction: vi.fn(),
  confirmarSubidaAction: vi.fn(),
  pedirCodigoConfirmacionAction: vi.fn(),
  elegirCompensacionAction: vi.fn(),
  reclamarCreditoAction: vi.fn(),
  solicitarCodigoCancelacionAction: vi.fn(),
  cancelarCompraAction: vi.fn(),
  solicitarDevolucionAction: vi.fn(),
  confirmarRecibidoAction: vi.fn(),
  pedirEnvioExistenciaAction: vi.fn(),
}));
vi.mock("@/lib/supabase/client", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/datos/acciones-pedido", () => ({ iniciarPagoMercadoPagoAction: vi.fn() }));

import { CancelarCompra } from "@/components/pedido/CancelarCompra";
import { EleccionCompensacion } from "@/components/pedido/EleccionCompensacion";
import { LoQueSigue, type ContextoMiPedido } from "@/components/pedido/LoQueSigue";
import { necesitaCodigo } from "@/lib/mi-pedido/reglas";
import { fechaHoraCentro } from "@/lib/plazos/formato";
import type {
  CancelarMiPedido,
  CompensacionMiPedido,
  EstadoPedido,
  MiPedido,
  OpcionCompensacion,
  PagoMiPedido,
} from "@/lib/mi-pedido/tipos";

const WA = "+52 744 000 1234";
const SOLO_PREVENTA = "Solo la preventa (lo de existencia te lo enviamos)";
const YA_SALIO = "Lo de existencia ya te lo enviamos";

const cancelar = (extra: Partial<CancelarMiPedido> = {}): CancelarMiPedido => ({
  puede_cancelar: true, solo_preventa: false, cancelar_hasta: null, devolucion: null, ...extra,
});

const tarjeta = (p: Partial<Parameters<typeof CancelarCompra>[0]> = {}) =>
  renderToStaticMarkup(
    createElement(CancelarCompra, {
      numero: "SK-01023", estado: "preventa_anticipo" as EstadoPedido, cancelar: cancelar(),
      preventaIds: ["r-preventa"], porSesion: false, activo: true, whatsapp: WA, ...p,
    }),
  );

describe("necesitaCodigo (residual 2): el espejo de elegir_compensacion", () => {
  const casos: [OpcionCompensacion, boolean, boolean][] = [
    // [opción, por sesión, ¿pide código?]
    ["reembolso", true, true], // el reembolso lo pide siempre, también con sesión
    ["reembolso", false, true],
    ["credito", true, false],
    ["credito", false, true],
    ["efectivo", true, false],
    ["efectivo", false, true],
    ["abonar_saldo", true, false],
    ["abonar_saldo", false, true],
    ["esperar", true, false], // «esperar» nunca
    ["esperar", false, false],
  ];
  it.each(casos)("%s con porSesion=%s -> pide código: %s", (opcion, porSesion, pide) => {
    expect(necesitaCodigo(opcion, porSesion)).toBe(pide);
  });
});

describe("CancelarCompra · «Solo la preventa» según lo que ya salió (residual 1)", () => {
  it("con lo de existencia ya enviado no ofrece «Solo la preventa» aunque solo_preventa sea true", () => {
    const h = tarjeta({ cancelar: cancelar({ solo_preventa: true, existencia_enviada: true }) });
    expect(h).not.toContain(SOLO_PREVENTA);
    expect(h).not.toContain("¿Qué quieres cancelar?");
    expect(h).toContain(YA_SALIO);
    // B4 T10: ahí solo se cancela la preventa, y así lo dice el botón (B5-bis T14: «Cancelar solo mi preventa»).
    expect(h).toContain("Cancelar solo mi preventa");
    expect(h).not.toContain("Cancelar mi compra");
    // T&C 8.3: se le devuelve lo que pagó por la preventa, no «el 100 % de lo que pagaste».
    expect(h).toContain("Si cancelas solo tu preventa, te devolvemos lo que pagaste por ella.");
    expect(h).not.toContain("el 100 % de lo que pagaste");
  });

  it("sin lo de existencia enviado y con solo_preventa, sí deja elegir entre todo y solo la preventa", () => {
    const h = tarjeta({ cancelar: cancelar({ solo_preventa: true, existencia_enviada: false }) });
    expect(h).toContain("¿Qué quieres cancelar?");
    expect(h).toContain(SOLO_PREVENTA);
    expect(h).not.toContain(YA_SALIO);
    // Puede cancelar todo el pedido: el botón sigue siendo «Cancelar mi compra».
    expect(h).toContain("Cancelar mi compra");
    expect(h).not.toContain("Cancelar solo mi preventa");
  });

  it("no promete «Quiero devolverlo» donde esa tarjeta no lo ofrece: manda a WhatsApp", () => {
    const h = tarjeta({ cancelar: cancelar({ existencia_enviada: true }) });
    expect(h).not.toContain("Quiero devolverlo");
    expect(h).toContain("https://wa.me/527440001234?text=");
    expect(h).toContain("WhatsApp");
  });
});

describe("CancelarCompra · por qué no hay botón (residual 5)", () => {
  const sinBoton = (estado: EstadoPedido, p: Partial<Parameters<typeof CancelarCompra>[0]> = {}) =>
    tarjeta({ estado, cancelar: cancelar({ puede_cancelar: false, existencia_enviada: true }), ...p });

  it.each(["preventa_anticipo", "pagado", "en_preparacion"] as EstadoPedido[])(
    "en %s con lo de existencia enviado explica que no se cancela en línea y ofrece WhatsApp",
    (estado) => {
      const h = sinBoton(estado);
      expect(h).toContain("Lo de existencia ya salió");
      expect(h).toContain("no se puede cancelar en línea");
      expect(h).toContain(`https://wa.me/527440001234?text=${encodeURIComponent("Hola, necesito cancelar mi pedido SK-01023.")}`);
      expect(h).not.toContain("<button");
      expect(h).not.toContain("Cancelar mi compra");
      expect(h).not.toContain("Cancelar solo mi preventa");
    },
  );

  // B5-bis T14: con un comprobante en revisión dice exactamente lo de la 8.2.
  const T_C_8_2 =
    "Si ya te enviamos lo de existencia, en línea solo puedes cancelar la preventa; mientras revisamos un comprobante, escríbenos por WhatsApp o correo.";
  it("en por_validar dice exactamente la 8.2 (mientras revisamos un comprobante, escríbenos), con WhatsApp y sin botón", () => {
    const h = sinBoton("por_validar");
    expect(h.replace(/<[^>]+>/g, "")).toContain(T_C_8_2);
    expect(h).toContain(`https://wa.me/527440001234?text=${encodeURIComponent("Hola, necesito cancelar mi pedido SK-01023.")}`);
    expect(h).not.toContain("<button");
    expect(h).not.toContain("no se puede cancelar en línea");
  });

  // B6 T10 (6; T&C 8.1 y 6.9): si lo que la frena es que su plazo para cancelar ya terminó (la gracia del
  // saldo vencida: _mi_pedido_cancelacion solo da cancelar_hasta con el saldo por pagar), dice eso y no
  // culpa al envío de lo de existencia.
  it("con el plazo para cancelar ya terminado lo dice (8.1 y 6.9), con WhatsApp y sin botón", () => {
    const hasta = "2026-12-10T05:59:59Z";
    const h = tarjeta({
      estado: "preventa_anticipo",
      cancelar: cancelar({ puede_cancelar: false, existencia_enviada: true, cancelar_hasta: hasta }),
    });
    const t = h.replace(/<[^>]+>/g, "");
    expect(t).toContain(
      `Tu plazo para cancelar terminó el ${fechaHoraCentro(hasta)}, al acabar tus días de gracia para pagar el saldo (cláusulas 8.1 y 6.9 de los términos). Si tienes dudas, escríbenos por WhatsApp.`,
    );
    expect(t).not.toContain("Lo de existencia ya salió");
    expect(h).toContain(`https://wa.me/527440001234?text=${encodeURIComponent("Hola, necesito cancelar mi pedido SK-01023.")}`);
    expect(h).not.toContain("<button");
  });

  it("sin un WhatsApp real igual lo explica, sin enlace muerto", () => {
    const h = sinBoton("por_validar", { whatsapp: null });
    expect(h).toContain(T_C_8_2);
    expect(h).not.toContain("wa.me");
  });

  it("sin lo de existencia enviado y sin plazo, la tarjeta no pinta nada (la regla de la BD no cambia)", () => {
    const h = tarjeta({ estado: "por_validar", cancelar: cancelar({ puede_cancelar: false }) });
    expect(h).toBe("");
  });

  it("ya enviado, «Ya lo recibí» sigue saliendo aunque no se pueda devolver", () => {
    const h = tarjeta({ estado: "enviado", cancelar: cancelar({ puede_cancelar: false, existencia_enviada: true }) });
    expect(h).toContain("Ya lo recibí");
  });
});

const pago = (extra: Partial<PagoMiPedido> = {}): PagoMiPedido => ({
  concepto: "envio_extra", tipo: "transferencia_manual", monto: 200, vence_en: "2099-01-01T18:00:00Z",
  puede_subir: true, motivo_no_subir: null, puede_reemplazar: false, intentos_restantes: 3,
  ronda: [], rondas_previas: [], ...extra,
});

const mixto = (cargo: NonNullable<MiPedido["mixto_atrasado"]>["cargo"]) =>
  ({ costo_envio_extra: 200, cargo }) as MiPedido["mixto_atrasado"];

const base = {
  numero: "SK-01023", estado: "preventa_anticipo", paso: "apartado", tipo: "mixto",
  metodo_pago: "transferencia_manual", creado_en: "2026-11-28T18:00:00Z", linea: [],
  renglones: [
    { id: "r-existencia", producto_nombre: "Figura A", variante_desc: null, cantidad: 1, precio_unitario: 300,
      es_preventa: false, anticipo_monto: 0, saldo_monto: 0, llegada_prometida: null, llegada_registrada_en: null,
      cancelado_en: null, cancelacion_causa: null, detalles_empaque: null },
    { id: "r-preventa", producto_nombre: "Figura B", variante_desc: null, cantidad: 1, precio_unitario: 400,
      es_preventa: true, anticipo_monto: 100, saldo_monto: 300, llegada_prometida: "2026-01-01",
      llegada_registrada_en: null, cancelado_en: null, cancelacion_causa: null, detalles_empaque: null },
  ],
  totales: { subtotal: 700, descuento: 0, envio: 0, total: 700, saldo_aplicado: 0, pagado: 400, por_pagar_ahora: 0 },
  pago: null, datos_bancarios: null,
  envio: { destinatario: "QA", calle: null, colonia: "Centro", ciudad: "Acapulco", cp: "39300",
           punto_entrega: null, paqueteria: "estafeta", guia: null, guia_existencia: null },
  cancelacion: null, compensaciones: [], cancelar: cancelar(), mixto_atrasado: null,
  terminos: { version: "1.0", aceptados_en: "2026-11-28T18:00:00Z" },
  contacto: { correo_enmascarado: "qa***@ejemplo.test", telefono_ultimos4: "0001", horario: null },
  por_sesion: false,
} as MiPedido;

const ctx: ContextoMiPedido = { activo: true, whatsapp: WA, graciaDias: 3, haySesion: false };
const html = (mi: Partial<MiPedido>) => renderToStaticMarkup(createElement(LoQueSigue, { mi: { ...base, ...mi }, ctx }));

const ESPERAR = "Esperar y recibir todo junto";
const ENVIAR_YA = "Enviarme ya lo de existencia ($200.00)";

describe("CancelarCompra con el chat (diseño 17.7): «escríbenos un mensaje», sin WhatsApp", () => {
  const CHAT = { href: "/pedido/SK-01023#mensajes" };
  const BORRADOR = 'href="/pedido/SK-01023?escribir=cancelar#mensajes"';
  const sinBotonChat = (estado: EstadoPedido, extra: Partial<CancelarMiPedido> = {}) =>
    tarjeta({ estado, chat: CHAT, cancelar: cancelar({ puede_cancelar: false, existencia_enviada: true, ...extra }) });
  const texto = (h: string) => h.replace(/<[^>]+>/g, "");

  it("lo de existencia ya salió: «Para resolverlo, escríbenos un mensaje.», con el borrador de cancelar", () => {
    const h = sinBotonChat("pagado");
    expect(texto(h)).toContain(
      "Lo de existencia ya salió, así que por ahora no se puede cancelar en línea. Para resolverlo, escríbenos un mensaje.",
    );
    expect(h).toContain(BORRADOR);
    expect(h).not.toContain("wa.me");
    expect(h).not.toContain("WhatsApp");
    expect(h).not.toContain('target="_blank"');
  });

  it("en por_validar, la 8.2 con el chat (va al abogado), sin botón", () => {
    const h = sinBotonChat("por_validar");
    expect(texto(h)).toContain(
      "Si ya te enviamos lo de existencia, en línea solo puedes cancelar la preventa; mientras revisamos un comprobante, escríbenos un mensaje.",
    );
    expect(h).toContain(BORRADOR);
    expect(h).not.toContain("WhatsApp");
    expect(h).not.toContain("<button");
  });

  it("con el plazo para cancelar ya terminado: «Si tienes dudas, escríbenos un mensaje.»", () => {
    const h = sinBotonChat("preventa_anticipo", { cancelar_hasta: "2026-12-10T05:59:59Z" });
    expect(texto(h)).toContain("Si tienes dudas, escríbenos un mensaje.");
    expect(h).toContain(BORRADOR);
    expect(h).not.toContain("WhatsApp");
  });

  it("solo la preventa: «Si no quieres esas piezas, escríbenos un mensaje.»", () => {
    const h = tarjeta({ chat: CHAT, cancelar: cancelar({ existencia_enviada: true }) });
    expect(texto(h)).toContain("Si no quieres esas piezas, escríbenos un mensaje.");
    expect(h).toContain(BORRADOR);
    expect(h).not.toContain("wa.me");
  });

  it("desde la cuenta, el borrador va con &", () => {
    const h = tarjeta({
      estado: "pagado",
      chat: { href: "/cuenta/mensajes?pedido=SK-01023" },
      cancelar: cancelar({ puede_cancelar: false, existencia_enviada: true }),
    });
    expect(h).toContain('href="/cuenta/mensajes?pedido=SK-01023&amp;escribir=cancelar"');
  });
});

describe("«Lo que sigue» · mixto atrasado y cargo del envío extra (A.1.1, F13)", () => {
  it("sin cargo ofrece esperar o enviar ya, con el costo", () => {
    const h = html({ mixto_atrasado: mixto(null) });
    expect(h).toContain(ESPERAR);
    expect(h).toContain(ENVIAR_YA);
  });

  it("con el cargo pendiente y vigente oculta la tarjeta: el pago vigente es ese cargo", () => {
    const vigente = mixto({ monto: 200, vence_en: "2099-01-01T18:00:00Z", estado: "pendiente" });
    const h = html({ mixto_atrasado: vigente, pago: pago() });
    expect(h).not.toContain(ESPERAR);
    expect(h).toContain("Paga el envío de tus piezas en existencia");
  });

  it("con el cargo vencido que el cron aún no cierra vuelve a ofrecer las dos opciones y no pide pagarlo", () => {
    const vencido = mixto({ monto: 200, vence_en: "2020-01-01T18:00:00Z", estado: "pendiente" });
    const h = html({ mixto_atrasado: vencido, pago: pago({ vence_en: "2020-01-01T18:00:00Z" }) });
    expect(h).toContain(ESPERAR);
    expect(h).toContain(ENVIAR_YA);
    expect(h).not.toContain("Paga el envío de tus piezas en existencia");
  });

  it("un cargo vencido con comprobante en revisión sigue mostrando la revisión", () => {
    const vencido = mixto({ monto: 200, vence_en: "2020-01-01T18:00:00Z", estado: "pendiente" });
    const enRevision = pago({
      vence_en: "2020-01-01T18:00:00Z",
      ronda: [{ id: null, subido_en: "2026-11-29T10:00:00Z", estado: "en_revision", propio: true }],
    });
    expect(html({ mixto_atrasado: vencido, pago: enRevision })).toContain("Comprobante en revisión");
  });

  it("con el cargo aprobado solo confirma que se enviará", () => {
    const h = html({ mixto_atrasado: mixto({ monto: 200, vence_en: null, estado: "aprobado" }) });
    expect(h).not.toContain(ESPERAR);
    expect(h).toContain("Recibimos el pago del envío de tus piezas en existencia");
  });

  it("sin mixto atrasado no pinta la tarjeta", () => {
    expect(html({ mixto_atrasado: null })).not.toContain(ESPERAR);
  });
});

describe("EleccionCompensacion · saldo a favor por reclamar", () => {
  const comp = (extra: Partial<CompensacionMiPedido> = {}): CompensacionMiPedido => ({
    id: "c1", causa: "excedente", monto_de_pago: 100, monto_de_saldo: 0, bono_pct: 0,
    opciones: ["reembolso", "credito"], estado: "credito_pendiente_cuenta", requiere_codigo: true,
    requiere_sesion: true, sin_caducidad: false, reembolso_por: "transferencia", ...extra,
  });
  const eleccion = (haySesion: boolean) =>
    renderToStaticMarkup(
      createElement(EleccionCompensacion, {
        numero: "SK-01023", c: comp(), porSesion: false, haySesion, activo: true,
      }),
    );

  it("la invitada ve cómo usarlo: crear cuenta o iniciar sesión con el correo del pedido", () => {
    const h = eleccion(false);
    expect(h).toContain("Tienes $100.00 de saldo a favor");
    expect(h).toContain("crea una cuenta o inicia sesión con el correo de este pedido");
    expect(h).toContain("Crear mi cuenta");
  });

  it("con sesión ofrece pasarlo a su cuenta", () => {
    expect(eleccion(true)).toContain("Pasar el saldo a favor a mi cuenta");
  });

  it("al elegir (esperando_eleccion) ofrece cada opción con su texto, y la de Mercado Pago sin CLABE", () => {
    const e = (c: Partial<CompensacionMiPedido>) =>
      renderToStaticMarkup(
        createElement(EleccionCompensacion, {
          numero: "SK-01023",
          c: comp({ estado: "esperando_eleccion", opciones: ["reembolso", "credito", "esperar"], ...c }),
          porSesion: false, haySesion: false, activo: true,
        }),
      );
    const transferencia = e({});
    expect(transferencia).toContain("Reembolso a mi cuenta bancaria");
    expect(transferencia).toContain("Saldo a favor en la tienda");
    expect(transferencia).toContain("Prefiero esperar");
    const mp = e({ reembolso_por: "mercadopago" });
    expect(mp).toContain("Reembolso a mi cuenta de Mercado Pago");
    expect(mp).not.toContain("Reembolso a mi cuenta bancaria");
  });
});

// B4 T9 (C/H5; T&C 9.4, D8): la bonificación se elige igual que una compensación, pero no es un reembolso.
describe("EleccionCompensacion · bonificación (B4 T9)", () => {
  const bonif = (extra: Partial<CompensacionMiPedido> = {}) =>
    renderToStaticMarkup(
      createElement(EleccionCompensacion, {
        numero: "SK-01023",
        c: {
          id: "c1", causa: "bonificacion", monto_de_pago: 100, monto_de_saldo: 0, bono_pct: 0,
          opciones: ["reembolso", "credito"], estado: "esperando_eleccion", requiere_codigo: true,
          requiere_sesion: false, sin_caducidad: false, reembolso_por: "transferencia", ...extra,
        },
        porSesion: false, haySesion: false, activo: true,
      }),
    );

  it("«Tienes $… a tu favor por una bonificación», en dinero o, si ella quiere, saldo a favor", () => {
    const h = bonif();
    expect(h).toContain("Tienes $100.00 a tu favor por una bonificación");
    expect(h).toContain("Transferencia a mi cuenta bancaria");
    expect(h).toContain("Saldo a favor en la tienda");
    expect(h).not.toContain("Reembolso a mi cuenta");
    expect(bonif({ reembolso_por: "mercadopago" })).toContain("A mi cuenta de Mercado Pago");
  });

  it("no repite que conserva la bonificación (ya es la bonificación)", () => {
    expect(bonif()).not.toContain("conservas la bonificación");
  });
});

describe("CancelarCompra · devolución compensada (revisión final 3g)", () => {
  const devolucion = { id: "d1", estado: "compensada" as const, devolver_hasta: null, enviar_antes_de: null };
  const comp = (estado: CompensacionMiPedido["estado"]): CompensacionMiPedido => ({
    id: "c1", causa: "revocacion", monto_de_pago: 300, monto_de_saldo: 0, bono_pct: 0,
    opciones: ["reembolso", "credito"], estado, requiere_codigo: true, requiere_sesion: false,
    sin_caducidad: false, reembolso_por: "transferencia",
  });
  const enDevolucion = (compensaciones: CompensacionMiPedido[]) =>
    html({ estado: "entregado", paso: "entregado", cancelar: cancelar({ puede_cancelar: false, devolucion }), compensaciones });

  it("con la compensación por elegir, manda a elegir arriba", () => {
    expect(enDevolucion([comp("esperando_eleccion")])).toContain("elige arriba cómo recibir tu dinero");
  });

  it("ya elegida, no da una instrucción que ya no aplica: dice que el reembolso está en proceso", () => {
    for (const estado of ["por_transferir", "transferido", "credito_emitido"] as const) {
      const h = enDevolucion([comp(estado)]);
      expect(h, estado).not.toContain("elige arriba");
      expect(h, estado).toContain("Tu reembolso está en proceso");
    }
  });

  it("una bonificación por elegir (B4 T9) no es el dinero de la devolución: no manda a elegirlo arriba", () => {
    const bonificacion = { ...comp("esperando_eleccion"), id: "c2", causa: "bonificacion" as const, monto_de_pago: 60 };
    const h = enDevolucion([comp("por_transferir"), bonificacion]);
    expect(h).toContain("Tienes $60.00 a tu favor por una bonificación");
    expect(h).not.toContain("elige arriba");
    expect(h).toContain("Tu reembolso está en proceso");
  });
});

// B4 T5 (C/H3; T&C 8.5): «Mi pedido» dice cuánto se descontó por un daño demostrable, por qué, y
// a dónde acudir si no está de acuerdo (Profeco, con los teléfonos de 1.5).
describe("CancelarCompra · devolución recibida con descuento por daño (B4 T5)", () => {
  const PROFECO =
    "Si no estás de acuerdo, puedes acudir a Profeco: Teléfono del Consumidor 55 5568 8722 o 800 468 8722.";
  const devolucion = (extra: Partial<NonNullable<CancelarMiPedido["devolucion"]>> = {}) =>
    cancelar({
      puede_cancelar: false,
      devolucion: { id: "d1", estado: "compensada", devolver_hasta: null, enviar_antes_de: null, ...extra },
    });

  it("muestra «Descontamos $50.00 por daño: …» y la línea de Profeco", () => {
    const h = tarjeta({
      estado: "entregado",
      cancelar: devolucion({ descuento_dano: 50, descuento_motivo: "Rayón profundo en el frente" }),
    });
    expect(h).toContain("Descontamos $50.00 por daño: Rayón profundo en el frente.");
    expect(h).toContain("Te mandamos las fotos por correo.");
    expect(h).toContain(PROFECO);
    expect(h).toContain("Tu reembolso está en proceso");
  });

  it("sin descuento no menciona ni descuento ni Profeco", () => {
    for (const extra of [{}, { descuento_dano: null, descuento_motivo: null }]) {
      const h = tarjeta({ estado: "entregado", cancelar: devolucion(extra) });
      expect(h).not.toContain("Descontamos");
      expect(h).not.toContain("Profeco");
    }
  });
});

// B4 T6, corrección (C/H3): en una revocación «recibida» no hay compensación (_recibir_devolucion
// solo la deja así sin nada que devolver; con el descuento que se come el resto, también). «Mi
// pedido» dice lo mismo que el correo devolucion_recibida y no promete un reembolso que no existe.
describe("CancelarCompra · devolución recibida sin nada que devolver (B4 T6)", () => {
  const recibida = (extra: Partial<NonNullable<CancelarMiPedido["devolucion"]>> = {}) =>
    tarjeta({
      estado: "entregado",
      cancelar: cancelar({
        puede_cancelar: false,
        devolucion: { id: "d1", estado: "recibida", devolver_hasta: null, enviar_antes_de: null, ...extra },
      }),
    });

  it("sin descuento: «No queda nada por devolverte de esas piezas.», sin reembolso", () => {
    for (const extra of [{}, { descuento_dano: null, descuento_motivo: null }]) {
      const h = recibida(extra);
      expect(h).toContain("Recibimos tu pieza. No queda nada por devolverte de esas piezas.");
      expect(h).not.toMatch(/reembolso/i);
      expect(h).not.toContain("preparando");
      expect(h).not.toContain("Descontamos");
    }
  });

  it("con el descuento que se come lo que quedaba: lo dice, sin reembolso", () => {
    const h = recibida({ descuento_dano: 20, descuento_motivo: "Rayón profundo en el frente" });
    expect(h).toContain("Recibimos tu pieza. Con el descuento no queda nada por devolverte.");
    expect(h).toContain("Descontamos $20.00 por daño: Rayón profundo en el frente.");
    expect(h).not.toMatch(/reembolso/i);
    expect(h).not.toContain("preparando");
    expect(h).not.toContain("No queda nada por devolverte de esas piezas.");
  });
});

// B4 T6 (C/H3; T&C 8.4, D3): «Mi pedido» ya no promete «te escribimos con el motivo»: lo dice, dice
// que la tienda le regresa sus piezas sin costo y a dónde acudir si no está de acuerdo.
describe("CancelarCompra · devolución rechazada con su motivo (B4 T6)", () => {
  const PROFECO =
    "Si no estás de acuerdo, puedes acudir a Profeco: Teléfono del Consumidor 55 5568 8722 o 800 468 8722.";
  const rechazada = (motivo_rechazo: NonNullable<CancelarMiPedido["devolucion"]>["motivo_rechazo"]) =>
    tarjeta({
      estado: "entregado",
      cancelar: cancelar({
        devolucion: { id: "d1", estado: "rechazada", devolver_hasta: null, enviar_antes_de: null, motivo_rechazo },
      }),
    });

  it("incompleta: el motivo, el regreso sin costo y Profeco", () => {
    const h = rechazada("incompleta");
    expect(h).toContain("No pudimos aceptar tu devolución porque las piezas llegaron incompletas.");
    expect(h).toContain("Te escribimos para regresarte tus piezas sin costo para ti.");
    expect(h).toContain(PROFECO);
    expect(h).not.toContain("te escribimos con el motivo");
  });

  it("sin_empaque: «…llegaron sin su empaque original»", () => {
    expect(rechazada("sin_empaque")).toContain(
      "No pudimos aceptar tu devolución porque las piezas llegaron sin su empaque original.",
    );
  });

  it("un rechazo viejo sin motivo de la lista nueva no inventa uno", () => {
    for (const m of ["pieza_usada", null, undefined] as const) {
      const h = rechazada(m);
      expect(h, String(m)).toContain("No pudimos aceptar tu devolución.");
      expect(h, String(m)).not.toContain("porque");
      expect(h, String(m)).toContain(PROFECO);
    }
  });
});

// B4 T7 (C/H4; T&C 10.7 y 11.1, D7): un reembolso por transferir se cambia a saldo a favor sin
// pasar por «Reabrir». La tarjeta sale solo mientras no se haya transferido y si «saldo a favor»
// está entre sus opciones; la elección original (EleccionCompensacion) ya no se repite.
describe("«Lo que sigue» · ¿Prefieres saldo a favor? (B4 T7)", () => {
  const TITULO = "¿Prefieres saldo a favor?";
  const TEXTO_10_7 =
    "Si eliges reembolso, puedes cambiar a saldo a favor mientras no te lo hayamos transferido. Si eliges saldo a favor, ya no se cambia a transferencia.";
  const comp = (extra: Partial<CompensacionMiPedido> = {}): CompensacionMiPedido => ({
    id: "c1", causa: "cancelacion_con_pago", monto_de_pago: 410, monto_de_saldo: 0, bono_pct: 0,
    opciones: ["reembolso", "credito"], estado: "por_transferir", requiere_codigo: true,
    requiere_sesion: false, sin_caducidad: false, reembolso_por: "transferencia", ...extra,
  });
  const cancelado = (compensaciones: CompensacionMiPedido[], extra: Partial<MiPedido> = {}) =>
    html({ estado: "cancelado", paso: "cancelado", cancelar: cancelar({ puede_cancelar: false }), compensaciones, ...extra });

  it("por transferir y con saldo a favor entre las opciones: ofrece cambiar, con el texto de 10.7", () => {
    const h = cancelado([comp()]);
    expect(h).toContain(TITULO);
    expect(h).toContain(TEXTO_10_7);
    expect(h).toContain("Prefiero saldo a favor");
    // No vuelve a pedir la elección completa (ni la CLABE).
    expect(h).not.toContain("¿Cómo quieres recibirlo?");
  });

  it("también si se iba a entregar en efectivo o a devolver por Mercado Pago", () => {
    expect(cancelado([comp({ opciones: ["efectivo", "reembolso", "credito"] })])).toContain(TITULO);
    expect(cancelado([comp({ reembolso_por: "mercadopago" })])).toContain(TITULO);
  });

  it("ya transferido, sin saldo a favor entre las opciones o ya en saldo a favor: no aparece", () => {
    expect(cancelado([comp({ estado: "transferido" })])).not.toContain(TITULO);
    expect(cancelado([comp({ opciones: ["reembolso"] })])).not.toContain(TITULO);
    expect(cancelado([comp({ estado: "credito_emitido" })])).not.toContain(TITULO);
    expect(cancelado([comp({ estado: "esperando_eleccion" })])).not.toContain(TITULO);
  });

  // B4-bis T16 (n.º 3): la 0048 (§11) ya deja cambiar el retraso que canceló el pedido entero.
  it("un retraso también la ofrece, aunque haya cancelado el pedido entero", () => {
    const retraso = comp({ causa: "retraso", opciones: ["reembolso", "credito", "esperar"] });
    expect(cancelado([retraso])).toContain(TITULO);
    // Con el pedido vivo (el retraso solo canceló su renglón), también.
    expect(html({ compensaciones: [retraso] })).toContain(TITULO);
  });

  // B5 T13 (9, revisión; FX-01/12): ya transferido, «Mi pedido» dice cuánto y cuándo se le devolvió
  // (antes solo decía «Tu pedido está cancelado.»). La fecha, en hora del Centro.
  describe("ya transferido: «Te devolvimos $… el …»", () => {
    const transferido = (extra: Partial<CompensacionMiPedido> = {}) =>
      comp({ estado: "transferido", monto_transferir: 410, transferido_en: "2026-12-19T18:00:00Z", ...extra });

    it("dice cuánto y qué día", () => {
      expect(cancelado([transferido()])).toContain("Te devolvimos $410.00 el 19 de diciembre de 2026.");
    });

    it("el día es el de la hora del Centro (9 p. m. del 19 en Acapulco ya es 20 en UTC)", () => {
      expect(cancelado([transferido({ transferido_en: "2026-12-20T03:00:00Z" })])).toContain(
        "Te devolvimos $410.00 el 19 de diciembre de 2026.",
      );
    });

    it("también con el pedido vivo (lo de una pieza o de un pago de más) y una línea por cada una", () => {
      const h = html({
        compensaciones: [transferido(), transferido({ id: "c2", causa: "excedente", monto_transferir: 25.5 })],
      });
      expect(h).toContain("Te devolvimos $410.00 el 19 de diciembre de 2026.");
      expect(h).toContain("Te devolvimos $25.50 el 19 de diciembre de 2026.");
    });

    it("por transferir, en saldo a favor, sin datos o una bonificación (no es una devolución): no lo dice", () => {
      for (const c of [
        comp({ monto_transferir: 410 }),
        comp({ estado: "credito_emitido" }),
        transferido({ transferido_en: null }),
        transferido({ monto_transferir: null }),
        transferido({ causa: "bonificacion" }),
      ])
        expect(cancelado([c]), `${c.causa}/${c.estado}`).not.toContain("Te devolvimos");
    });
  });

  // Revisión de B7 T8: elegir (o pasar a su cuenta, o cambiar a) saldo a favor recarga «Mi pedido» y la
  // tarjeta ya no sale; la confirmación la pinta la base, con el monto que ya recibió (con su 10 % extra).
  describe("ya en saldo a favor: «Pasamos $… a tu saldo a favor.»", () => {
    it("dice cuánto pasó a su saldo a favor, con el extra que llevaba (`credito`), no solo lo que pagó", () => {
      const h = html({ compensaciones: [comp({ estado: "credito_emitido", monto_de_pago: 700, bono_pct: 10, credito: 750 })] });
      expect(h).toContain("Pasamos $750.00 a tu saldo a favor.");
      expect(h).not.toContain("Pasamos $700.00");
    });

    it("también en un pedido cancelado y en una bonificación (no dice «devolvimos»)", () => {
      expect(cancelado([comp({ estado: "credito_emitido", credito: 410 })])).toContain("Pasamos $410.00 a tu saldo a favor.");
      const h = html({
        estado: "entregado", paso: "entregado",
        compensaciones: [comp({ causa: "bonificacion", estado: "credito_emitido", monto_de_pago: 120, credito: 120 })],
      });
      expect(h).toContain("Pasamos $120.00 a tu saldo a favor.");
      expect(h).not.toContain("Te devolvimos");
    });

    it("sin `credito` (literal viejo) usa lo que se le debía", () => {
      expect(cancelado([comp({ estado: "credito_emitido" })])).toContain("Pasamos $410.00 a tu saldo a favor.");
    });

    it("por elegir, por transferir, transferido o esperando su cuenta: no lo dice", () => {
      for (const estado of ["esperando_eleccion", "por_transferir", "transferido", "credito_pendiente_cuenta"] as const)
        expect(cancelado([comp({ estado, credito: 410 })]), estado).not.toContain("a tu saldo a favor.");
    });
  });

  // B5-bis T16 (6): la bonificación ya transferida (T&C 9.4) se dice aparte: no es una devolución.
  describe("bonificación ya transferida: «Te enviamos tu bonificación de $… el …»", () => {
    const transferido = () =>
      comp({ estado: "transferido", monto_transferir: 410, transferido_en: "2026-12-19T18:00:00Z" });
    const bonificacion = (extra: Partial<CompensacionMiPedido> = {}) =>
      comp({
        causa: "bonificacion",
        estado: "transferido",
        monto_de_pago: 120,
        monto_transferir: 120,
        transferido_en: "2026-12-20T03:00:00Z",
        ...extra,
      });

    it("dice cuánto y qué día (hora del Centro), sin «Te devolvimos»", () => {
      const h = html({ estado: "entregado", paso: "entregado", compensaciones: [bonificacion()] });
      expect(h).toContain("Te enviamos tu bonificación de $120.00 el 19 de diciembre de 2026.");
      expect(h).not.toContain("Te devolvimos");
    });

    // B6 T10 (9): entregada en efectivo (en la tienda o en un punto de entrega), no «enviada».
    it("en efectivo dice «Te entregamos…», no «Te enviamos…»", () => {
      const h = html({
        estado: "entregado",
        paso: "entregado",
        compensaciones: [bonificacion({ medio_devolucion: "efectivo" })],
      });
      expect(h).toContain("Te entregamos tu bonificación de $120.00 el 19 de diciembre de 2026.");
      expect(h).not.toContain("Te enviamos tu bonificación");
      // Por transferencia (o sin medio, de antes), lo de siempre.
      for (const medio_devolucion of ["transferencia", null] as const)
        expect(
          html({ estado: "entregado", paso: "entregado", compensaciones: [bonificacion({ medio_devolucion })] }),
          String(medio_devolucion),
        ).toContain("Te enviamos tu bonificación de $120.00 el 19 de diciembre de 2026.");
    });

    it("separado de la devolución del mismo pedido: una línea para cada una", () => {
      const h = cancelado([transferido(), bonificacion({ id: "c2" })]);
      expect(h).toContain("Te devolvimos $410.00 el 19 de diciembre de 2026.");
      expect(h).toContain("Te enviamos tu bonificación de $120.00 el 19 de diciembre de 2026.");
      expect(h).not.toContain("Te devolvimos $120.00");
    });

    it("por transferir, en saldo a favor o sin datos: no lo dice", () => {
      for (const c of [
        bonificacion({ estado: "por_transferir" }),
        bonificacion({ estado: "credito_emitido" }),
        bonificacion({ transferido_en: null }),
        bonificacion({ monto_transferir: null }),
      ])
        expect(cancelado([c]), `${c.estado}/${c.transferido_en}/${c.monto_transferir}`).not.toContain(
          "Te enviamos tu bonificación",
        );
    });
  });
});

// B4 T10 (C/H8; T&C 8.1 y 8.2, D12 y D13): en un mixto atrasado lo de existencia ya salió y el
// pedido sigue esperando la preventa. «Mi pedido» deja avisar que ya llegaron esas piezas y
// devolverlas (5 días hábiles desde que las recibió), sin tocar la preventa ni esconder su cancelación.
describe("CancelarCompra · «Tus piezas de existencia» de un mixto atrasado (B4 T10)", () => {
  const TITULO = "Tus piezas de existencia";
  const existencia = (extra: Partial<NonNullable<CancelarMiPedido["devolver_existencia"]>> = {}) => ({
    puede: true, devolver_hasta: null, entregada_en: null, item_ids: ["r-existencia"], ...extra,
  });
  const conExistencia = (extra: Partial<CancelarMiPedido> = {}, p: Partial<Parameters<typeof CancelarCompra>[0]> = {}) =>
    tarjeta({
      cancelar: cancelar({ solo_preventa: true, existencia_enviada: true, devolver_existencia: existencia(), ...extra }),
      ...p,
    });

  it("muestra el bloque con «Ya las recibí» y «Quiero devolverlas», y sigue ofreciendo cancelar la preventa", () => {
    const h = conExistencia();
    expect(h).toContain(TITULO);
    expect(h).toContain("Ya las recibí");
    expect(h).toContain("Quiero devolverlas");
    expect(h).toContain("Cancelar solo mi preventa");
    expect(h).not.toContain("Cancelar mi compra");
    // Ya no manda a WhatsApp para devolverlas: el botón está ahí.
    expect(h).toContain("Si no quieres esas piezas, devuélvelas con «Quiero devolverlas».");
  });

  it("con la fecha de entrega dice cuándo las recibió y hasta cuándo puede devolverlas; ya no pide «Ya las recibí»", () => {
    const h = conExistencia({
      devolver_existencia: existencia({ entregada_en: "2026-12-10T18:00:00Z", devolver_hasta: "2026-12-18T05:59:59Z" }),
    });
    expect(h).not.toContain("Ya las recibí");
    expect(h).toContain(`Las recibiste el ${fechaHoraCentro("2026-12-10T18:00:00Z")}.`);
    expect(h).toContain(`Puedes devolverlas hasta el ${fechaHoraCentro("2026-12-18T05:59:59Z")}.`);
    expect(h).toContain("Quiero devolverlas");
  });

  it("fuera de plazo no ofrece devolverlas y dice cuándo terminó", () => {
    const h = conExistencia({
      devolver_existencia: existencia({
        puede: false, entregada_en: "2026-11-02T18:00:00Z", devolver_hasta: "2026-11-10T05:59:59Z",
      }),
    });
    expect(h).toContain(TITULO);
    expect(h).not.toContain("Quiero devolverlas");
    expect(h).toContain(`Tu plazo para devolverlas terminó el ${fechaHoraCentro("2026-11-10T05:59:59Z")}.`);
  });

  it("con una devolución abierta NO esconde la cancelación de la preventa (antes salía antes de tiempo)", () => {
    const h = conExistencia({
      devolver_existencia: existencia({ puede: false }),
      devolucion: { id: "d1", estado: "solicitada", devolver_hasta: null, enviar_antes_de: "2026-12-30T05:59:59Z" },
    });
    expect(h).toContain("Tu devolución");
    expect(h).toContain("Recibimos tu solicitud de devolución.");
    expect(h).toContain("Cancelar solo mi preventa");
    expect(h).toContain(YA_SALIO);
    // La devolución abierta ya está pedida: no la ofrece otra vez ni dice que terminó el plazo.
    expect(h).not.toContain("Quiero devolverlas");
    expect(h).not.toContain("terminó");
  });

  it("sin lo de existencia por devolver, el bloque no sale", () => {
    expect(tarjeta({ cancelar: cancelar({ existencia_enviada: true }) })).not.toContain(TITULO);
    expect(tarjeta({ cancelar: cancelar({ existencia_enviada: true, devolver_existencia: null }) })).not.toContain(TITULO);
  });

  it("también cuando la preventa ya no se puede cancelar en línea (por_validar): el bloque sigue", () => {
    const h = conExistencia({ puede_cancelar: false }, { estado: "por_validar" });
    expect(h).toContain(TITULO);
    expect(h).toContain("Quiero devolverlas");
    expect(h.replace(/<[^>]+>/g, "")).toContain("mientras revisamos un comprobante, escríbenos por WhatsApp o correo.");
  });

  it("en «Lo que sigue» sale con lo que manda mi_pedido", () => {
    const h = html({ cancelar: cancelar({ solo_preventa: true, existencia_enviada: true, devolver_existencia: existencia() }) });
    expect(h).toContain(TITULO);
    expect(h).toContain("Quiero devolverlas");
  });

  // Revisión de T10: devolvió lo de existencia (compensada) y luego salió la preventa. La
  // devolución vieja sigue en `cancelar.devolucion`, pero ya no puede esconder lo que la BD
  // ofrece para la preventa (T&C 8.1; D12): «Ya lo recibí» y «Quiero devolverlo».
  describe("con lo de existencia ya devuelto y la preventa ya enviada", () => {
    const compensada = { id: "d1", estado: "compensada" as const, devolver_hasta: null, enviar_antes_de: null };
    const despues = (estado: EstadoPedido, extra: Partial<CancelarMiPedido> = {}) =>
      tarjeta({
        estado,
        cancelar: cancelar({ existencia_enviada: true, devolucion: compensada, puede_cancelar: true, ...extra }),
      });

    it("en camino: la caja de la devolución, «Ya lo recibí» y «Quiero devolverlo»", () => {
      const h = despues("enviado");
      expect(h).toContain("Tu devolución");
      expect(h).toContain("Recibimos tu pieza. Tu reembolso está en proceso.");
      expect(h).toContain("Ya lo recibí");
      expect(h).toContain("Quiero devolverlo");
      expect(h).not.toContain(TITULO);
    });

    it("entregada: la caja de la devolución y «Quiero devolverlo»", () => {
      const h = despues("entregado");
      expect(h).toContain("Tu devolución");
      expect(h).toContain("Quiero devolverlo");
      expect(h).not.toContain("Ya lo recibí");
    });

    it("con la devolución de lo de existencia aún abierta y la preventa en camino, sigue «Ya lo recibí»", () => {
      const h = despues("enviado", {
        puede_cancelar: false,
        devolucion: { ...compensada, estado: "solicitada" },
      });
      expect(h).toContain("Recibimos tu solicitud de devolución.");
      expect(h).toContain("Ya lo recibí");
      expect(h).not.toContain("Quiero devolverlo");
    });

    it("entregada y sin nada más que ofrecer, solo la caja (como antes)", () => {
      const h = despues("entregado", { puede_cancelar: false });
      expect(h).toContain("Tu devolución");
      expect(h).not.toContain("<button");
    });
  });
});

// B4-bis T17 (n.º 5 y n.º 4): la tarjeta «¿Prefieres saldo a favor?» dice de cuánto sería (lo de
// _credito_de, que «Mi pedido» trae como `credito`), y el motivo del daño no duplica su signo.
describe("B4-bis T17 · «Mi pedido» dice de cuánto sería el saldo a favor y cierra bien el motivo", () => {
  const comp = (extra: Partial<CompensacionMiPedido> = {}): CompensacionMiPedido => ({
    id: "c1", causa: "retraso", monto_de_pago: 410, monto_de_saldo: 0, bono_pct: 10,
    opciones: ["reembolso", "credito", "esperar"], estado: "por_transferir", requiere_codigo: true,
    requiere_sesion: false, sin_caducidad: false, reembolso_por: "transferencia", ...extra,
  });
  const cancelado = (compensaciones: CompensacionMiPedido[]) =>
    html({ estado: "cancelado", paso: "cancelado", cancelar: cancelar({ puede_cancelar: false }), compensaciones });

  it("«¿Prefieres saldo a favor?» dice cuánto sería, con el 10 % extra si lo lleva", () => {
    expect(cancelado([comp({ credito: 451 })])).toContain("Como saldo a favor recibirías $451.00.");
  });

  it("sin el dato (un render viejo) no inventa una cantidad", () => {
    expect(cancelado([comp()])).not.toContain("Como saldo a favor recibirías");
  });

  it("el motivo del daño que ya termina en «!», «?» o «…» no lleva otro punto", () => {
    const h = (descuento_motivo: string) =>
      tarjeta({
        estado: "entregado",
        cancelar: cancelar({
          puede_cancelar: false,
          devolucion: {
            id: "d1", estado: "compensada", devolver_hasta: null, enviar_antes_de: null,
            descuento_dano: 50, descuento_motivo,
          },
        }),
      });
    expect(h("¡Llegó rayada!")).toContain("Descontamos $50.00 por daño: ¡Llegó rayada! Te mandamos las fotos por correo.");
    expect(h("¿Rayón de fábrica?")).toContain("Descontamos $50.00 por daño: ¿Rayón de fábrica? Te mandamos");
    expect(h("Rayón profundo.")).toContain("Descontamos $50.00 por daño: Rayón profundo. Te mandamos");
  });
});

// B4-bis T18 (T&C 7.3; la Ayuda): la pieza que la tienda le volvió a mandar por su reclamación.
describe("«Lo que sigue» · Te enviamos otra pieza (T&C 7.3)", () => {
  const ENVIOS = "Los envíos de ese cambio los pagamos nosotros.";
  const entregado = (reposiciones: CancelarMiPedido["reposiciones"]) =>
    html({ estado: "entregado", paso: "entregado", cancelar: cancelar({ puede_cancelar: false, reposiciones }) });

  it("con guía: las piezas, la paquetería con su guía, el rastreo y que el envío lo paga la tienda", () => {
    const h = entregado([
      {
        id: "d1", tipo: "distinto", repuesta_en: "2026-12-10T18:00:00Z", guia: "7701234", paqueteria: "fedex",
        piezas: [{ producto_nombre: "Figura A", variante_desc: "Azul", cantidad: 1 }],
      },
    ]);
    expect(h).toContain("Te enviamos otra pieza");
    expect(h).toContain("Por tu reclamación te enviamos sin costo: 1 × Figura A · Azul.");
    expect(h).toContain("FedEx · Guía");
    expect(h).toContain("7701234");
    expect(h).toContain("https://www.fedex.com/fedextrack/?trknbr=7701234");
    expect(h).toContain(ENVIOS);
  });

  it("sin guía todavía: promete mandarla; sin reposiciones no hay tarjeta", () => {
    const h = entregado([
      {
        id: "d1", tipo: "paquete_perdido", repuesta_en: "2026-12-10T18:00:00Z", guia: null, paqueteria: null,
        piezas: [
          { producto_nombre: "Figura A", variante_desc: null, cantidad: 2 },
          { producto_nombre: "Figura B", variante_desc: null, cantidad: 1 },
        ],
      },
    ]);
    expect(h).toContain("Por tu reclamación te enviamos sin costo: 2 × Figura A, 1 × Figura B.");
    expect(h).toContain("Te mandamos la guía de rastreo en cuanto salga.");
    expect(entregado(undefined)).not.toContain("Te enviamos otra pieza");
  });
});

// B7-bis T1 (4; borrador legal §3.6 aviso 4, T&C 6.9): la preventa que se canceló por no liquidarse.
// Antes «Mi pedido» solo decía «Tu pedido está cancelado.», sin el motivo que sí da el correo.
describe("«Lo que sigue» · «Cancelamos tu preventa» con su motivo (B7-bis T1, 4)", () => {
  const vencida = (extra: Partial<NonNullable<MiPedido["preventa_vencida"]>> = {}): MiPedido["preventa_vencida"] => ({
    productos: ["Figura B"], gracia_hasta: "2026-12-19T05:59:59Z", regla: "retener",
    pena_tope: "todo_lo_adelantado", adelantado: 100, minimo: 100, ...extra,
  });
  const cancelada = (v: MiPedido["preventa_vencida"]) =>
    html({ estado: "cancelado", paso: "cancelado", tipo: "preventa", cancelar: cancelar({ puede_cancelar: false }), preventa_vencida: v });
  const P1 =
    "Cancelamos tu preventa de Figura B porque no recibimos tu saldo ni tu cancelación antes del 18 de diciembre de 2026, 23:59 (hora del Centro).";
  const FALLA =
    "Si no pudiste pagar o cancelar por una falla nuestra (por ejemplo, el sitio no te dejó subir tu comprobante o no te llegaron nuestros avisos), escríbenos: no aplicamos la pena y te damos un plazo nuevo (cláusula 6.9). Si ya habías transferido tu saldo antes del 18 de diciembre de 2026, 23:59 (hora del Centro) y no subiste el comprobante, escríbenos con él y lo revisamos.";

  it("con la pena «retener» (todo lo adelantado): el motivo, lo que no se devuelve y la salida por una falla nuestra", () => {
    const h = cancelada(vencida());
    expect(h).toContain("Tu pedido está cancelado.");
    expect(h).toContain("Cancelamos tu preventa</h3>");
    expect(h).toContain(P1);
    expect(h).toContain("Como dice la cláusula 6.9 de nuestros términos, lo que adelantaste ($100.00) no se devuelve.");
    expect(h).toContain(FALLA);
    expect(h).toContain("https://wa.me/527440001234");
  });

  it("con el tope del anticipo mínimo: «el anticipo mínimo de $… no se devuelve»", () => {
    const h = cancelada(vencida({ pena_tope: "anticipo_minimo", adelantado: 250, minimo: 100 }));
    expect(h).toContain("Como dice la cláusula 6.9 de nuestros términos, el anticipo mínimo de $100.00 no se devuelve.");
    expect(h).not.toContain("lo que adelantaste");
  });

  it("sin la pena (saldo a favor): el motivo, sin decir que algo no se devuelve", () => {
    const h = cancelada(vencida({ regla: "saldo_a_favor" }));
    expect(h).toContain(P1);
    expect(h).not.toContain("no se devuelve");
  });

  it("varias preventas: las nombra todas; sin vencida no hay caja", () => {
    expect(cancelada(vencida({ productos: ["Figura B", "Figura C"] }))).toContain(
      "Cancelamos tu preventa de Figura B, Figura C porque",
    );
    expect(cancelada(null)).not.toContain("Cancelamos tu preventa");
    expect(html({})).not.toContain("Cancelamos tu preventa");
  });
  // Revisión de T1: la caja dice lo mismo que el correo (aviso 4 y sus variantes B y A-MÍNIMO, §3.6),
  // también lo que se devuelve; las frases «elige cómo» solo mientras esa compensación espera la
  // elección. Antes solo traía la variante con la pena, y sin la fecha decía «antes del tu fecha límite».
  describe("las variantes del aviso 4 (revisión de T1)", () => {
    const comp = (extra: Partial<CompensacionMiPedido>): CompensacionMiPedido => ({
      id: "k1", causa: "no_liquidado", monto_de_pago: 100, monto_de_saldo: 0, bono_pct: 0,
      opciones: ["reembolso", "credito"], estado: "credito_emitido", requiere_codigo: false,
      requiere_sesion: false, sin_caducidad: true, reembolso_por: "transferencia", ...extra,
    });
    const con = (v: MiPedido["preventa_vencida"], compensaciones: CompensacionMiPedido[]) =>
      html({
        estado: "cancelado", paso: "cancelado", tipo: "preventa", cancelar: cancelar({ puede_cancelar: false }),
        preventa_vencida: v, compensaciones,
      });
    const RECLAMA = "Para usarlo, crea una cuenta o inicia sesión con el correo de este pedido y reclámalo en «Mi pedido».";

    it("variante B (saldo a favor): «Lo que pagaste ($…) ya está en tu saldo a favor. No caduca.»", () => {
      const h = con(vencida({ regla: "saldo_a_favor", adelantado: 500 }), [comp({ monto_de_pago: 450, monto_de_saldo: 50 })]);
      expect(h).toContain(`${P1} Lo que pagaste ($500.00) ya está en tu saldo a favor. No caduca.</p>`);
      expect(h).not.toContain(RECLAMA);
    });

    it("variante B, invitada sin cuenta: además, cómo reclamarlo", () => {
      const h = con(vencida({ regla: "saldo_a_favor", adelantado: 500 }), [
        comp({ monto_de_pago: 500, estado: "credito_pendiente_cuenta", requiere_sesion: true }),
      ]);
      expect(h).toContain(`Lo que pagaste ($500.00) ya está en tu saldo a favor. No caduca. ${RECLAMA}</p>`);
    });

    it("variante B sin la compensación a la vista: el monto es lo adelantado", () => {
      expect(con(vencida({ regla: "saldo_a_favor", adelantado: 320 }), [])).toContain(
        "Lo que pagaste ($320.00) ya está en tu saldo a favor. No caduca.",
      );
    });

    it("A-MÍNIMO: lo que pagó de más, con «elige cómo» solo mientras espera la elección", () => {
      const v = vencida({ pena_tope: "anticipo_minimo", adelantado: 250, minimo: 100 });
      const DE_MAS = "Te devolvemos $150.00 que pagaste de más; elige cómo en «Mi pedido».";
      expect(con(v, [comp({ monto_de_pago: 150, estado: "esperando_eleccion" })])).toContain(
        `el anticipo mínimo de $100.00 no se devuelve. ${DE_MAS}</p>`,
      );
      expect(con(v, [comp({ monto_de_pago: 150, estado: "credito_emitido" })])).not.toContain(DE_MAS);
    });

    it("con la pena y el envío que ya no se presta: «Te devolvemos $… del envío; elige cómo en «Mi pedido».»", () => {
      const ENVIO = "Te devolvemos $99.00 del envío; elige cómo en «Mi pedido».";
      const envio = (estado: CompensacionMiPedido["estado"]) => comp({ causa: "envio_no_prestado", monto_de_pago: 99, estado });
      expect(con(vencida(), [envio("esperando_eleccion")])).toContain(
        `lo que adelantaste ($100.00) no se devuelve. ${ENVIO}</p>`,
      );
      expect(con(vencida(), [envio("transferido")])).not.toContain(ENVIO);
      expect(con(vencida({ regla: "saldo_a_favor" }), [envio("esperando_eleccion")])).not.toContain(ENVIO);
    });

    // Revisión de T1 (ronda 2): la dueña ya no aplicó la pena (dar_plazo_nuevo_preventa sin pieza,
    // regla 'sin_pena'). Antes la caja seguía diciendo «lo que adelantaste ($X) no se devuelve» y
    // ofrecía un plazo nuevo, junto a la tarjeta que le devuelve ese dinero.
    it("sin pena después del vencimiento: lo del correo «Elige cómo recibir tu dinero», sin «no se devuelve»", () => {
      const SIN_PENA = "No aplicamos la pena de tu preventa (cláusula 6.9): te devolvemos todo lo que adelantaste por ella.";
      const ENVIO = "Te devolvemos $99.00 del envío; elige cómo en «Mi pedido».";
      const h = con(vencida({ regla: "sin_pena" }), [
        comp({ monto_de_pago: 100, estado: "esperando_eleccion" }),
        comp({ id: "k2", causa: "envio_no_prestado", monto_de_pago: 99, estado: "esperando_eleccion" }),
      ]);
      expect(h).toContain(`${P1} ${SIN_PENA} ${ENVIO}</p>`);
      expect(h).not.toContain("no se devuelve");
      expect(h).not.toContain("ya está en tu saldo a favor");
      expect(h).not.toContain(FALLA);
      const minimo = con(vencida({ regla: "sin_pena", pena_tope: "anticipo_minimo", adelantado: 250, minimo: 100 }), []);
      expect(minimo).toContain(`${P1} ${SIN_PENA}</p>`);
      expect(minimo).not.toContain("anticipo mínimo");
    });

    // Revisión de T1 (ronda 2; §3.6 aviso 4, «Pedido mixto: «Te enviamos tus otras piezas.»»): lo de
    // existencia sigue vivo (el pedido pasó a pagado, enviado o entregado al vencer).
    it("pedido mixto: «Te enviamos tus otras piezas.»; con el pedido cancelado, no", () => {
      const OTRAS = "Te enviamos tus otras piezas.";
      const renglones = [
        { ...base.renglones[0] },
        { ...base.renglones[1], cancelado_en: "2026-12-19T06:00:00Z", cancelacion_causa: "no_liquidado" as const },
      ];
      for (const estado of ["pagado", "enviado", "entregado"] as const) {
        const h = html({ estado, paso: estado === "pagado" ? "preparando" : estado, renglones, preventa_vencida: vencida() });
        expect(h, estado).toContain(`lo que adelantaste ($100.00) no se devuelve. ${OTRAS}</p>`);
      }
      expect(cancelada(vencida())).not.toContain(OTRAS);
    });

    // B7-quater T1 ([3]; D-d): la dueña registró que el saldo SÍ entró a tiempo (aprobar_revision de una
    // preventa caída: la compensación lleva saldo_a_tiempo). La caja ya no dice «porque no recibimos tu
    // saldo ni tu cancelación antes del …» ni ofrece el plazo nuevo. Con lo retenido devuelto, «sin pena»;
    // con «saldo a favor», solo se devuelve el saldo y lo adelantado sigue en su saldo a favor.
    describe("el saldo llegó a tiempo (B7-quater T1, [3])", () => {
      const A_TIEMPO = "Cancelamos tu preventa de Figura B al vencer su plazo para liquidar. Revisamos tu comprobante: tu saldo nos llegó a tiempo.";
      const saldo = comp({ id: "k9", monto_de_pago: 500, estado: "esperando_eleccion", saldo_a_tiempo: true });

      it("con la pena (regla «sin_pena» tras devolver lo retenido): sin pena y sin «no recibimos tu saldo»", () => {
        const h = con(vencida({ regla: "sin_pena" }), [comp({ id: "k9", monto_de_pago: 600, estado: "esperando_eleccion", saldo_a_tiempo: true })]);
        expect(h).toContain(
          `${A_TIEMPO} No aplicamos la pena de tu preventa (cláusula 6.9): te devolvemos todo lo que adelantaste por ella.</p>`,
        );
        expect(h).not.toContain("no recibimos tu saldo");
        expect(h).not.toContain(FALLA);
      });

      it("con «saldo a favor»: se devuelve el saldo y lo adelantado ya está en su saldo a favor, sin «sin pena»", () => {
        const h = con(vencida({ regla: "saldo_a_favor", adelantado: 500 }), [comp({ monto_de_pago: 500 }), saldo]);
        expect(h).toContain(
          `${A_TIEMPO} Te devolvemos el saldo que nos transferiste; lo que adelantaste ya está en tu saldo a favor.</p>`,
        );
        expect(h).not.toContain("no recibimos tu saldo");
        expect(h).not.toContain("No aplicamos la pena");
        expect(h).not.toContain(FALLA);
      });

      it("con «saldo a favor» e invitada sin cuenta: cómo reclamar lo de la compensación del vencimiento, no la del saldo", () => {
        const sistema = comp({ monto_de_pago: 500, estado: "credito_pendiente_cuenta", requiere_sesion: true });
        // mi_pedido las ordena por creación; aquí la del saldo va primero a propósito.
        expect(con(vencida({ regla: "saldo_a_favor", adelantado: 500 }), [saldo, sistema])).toContain(
          `lo que adelantaste ya está en tu saldo a favor. ${RECLAMA}</p>`,
        );
        expect(con(vencida({ regla: "saldo_a_favor", adelantado: 500 }), [saldo, comp({ monto_de_pago: 500 })])).not.toContain(RECLAMA);
      });

      it("sin saldo a tiempo, la variante B toma la compensación del vencimiento aunque haya otra «no_liquidado»", () => {
        const otra = comp({ id: "k8", monto_de_pago: 77, estado: "esperando_eleccion", saldo_a_tiempo: false });
        expect(con(vencida({ regla: "saldo_a_favor", adelantado: 500 }), [comp({ monto_de_pago: 500 }), otra])).toContain(
          "Lo que pagaste ($500.00) ya está en tu saldo a favor. No caduca.",
        );
      });
    });

    it("sin la fecha límite: «antes de tu fecha límite», nunca «antes del tu fecha límite»", () => {
      const h = con(vencida({ gracia_hasta: null }), []);
      expect(h).toContain("ni tu cancelación antes de tu fecha límite.");
      expect(h).toContain("Si ya habías transferido tu saldo antes de tu fecha límite y no subiste el comprobante");
      expect(h).not.toContain("del tu fecha límite");
    });
  });
});
