/**
 * B3 T13 · «Mi pedido»: lo que ve la clienta después de cada rechazo (V11, A/H3).
 * El aviso de rechazo dice cuántos intentos quedan (en singular con 1) y, sin
 * intentos, solo el motivo y el texto legal del tercer rechazo (§4.6), o que su
 * plazo para escribirnos ya venció. En un pedido cancelado manda la ventana del
 * tardío (`cancelacion.tardio_hasta`), nunca el `vence_en` ya pasado.
 * Sin jsdom: HTML estático, con los módulos de cliente y de servidor simulados.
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
// El botón de copiar no pinta lo que copia: aquí lo deja en un atributo para revisarlo (B3-bis T22).
vi.mock("@/components/pedido/BotonCopiar", async () => {
  const { createElement: el } = await import("react");
  return {
    default: ({ valor, que }: { valor: string; que: string }) =>
      el("button", { type: "button", "data-que": que, "data-copia": valor }, "Copiar"),
  };
});

import { LoQueSigue, type ContextoMiPedido } from "@/components/pedido/LoQueSigue";
import { PLANTILLAS } from "@/lib/avisos/plantillas";
import { MOTIVOS_RECHAZO } from "@/lib/comprobantes/revision-rapida";
import type {
  CompensacionMiPedido,
  ComprobanteDeRonda,
  MiPedido,
  OrigenCancelacion,
  PagoMiPedido,
  RondaPrevia,
} from "@/lib/mi-pedido/tipos";
import { fechaHoraCentro, masDias } from "@/lib/plazos/formato";
import { renderCompleto } from "../fixtures/render-aviso";

const WA = "+52 744 000 1234";
/** Chip del panel: ya trae su punto final. */
const MOTIVO = "El monto del comprobante no coincide con el de tu pedido.";
const VENCE = "2099-01-01T18:00:00Z";
const VENCIO = "2020-01-01T18:00:00Z";
const TARDIO = "2099-01-08T18:00:00Z";
/** Vencido hace un día: el saldo de preventa sigue en sus días de gracia. */
const AYER = new Date(Date.now() - 86_400_000).toISOString();
const TERCER_RECHAZO = (cuando: string) =>
  `Ya no puedes subir comprobantes desde el sitio. Escríbenos un mensaje antes del ${cuando}; si nos escribes a tiempo, tu pedido no se cancela hasta que lo resolvamos contigo.`;

const rechazos = (n: number, motivo: string | null = MOTIVO, faltante: number | null = null): RondaPrevia[] =>
  Array.from({ length: n }, (_, i) => ({
    ronda: i + 1, estado: "rechazado", motivo_rechazo: motivo, revisado_en: "2026-12-01T18:00:00Z", faltante,
  }));

/** Pago inicial rechazado `3 - restantes` veces; sin intentos, la BD ya no deja subir. */
const pago = (restantes: number, extra: Partial<PagoMiPedido> = {}): PagoMiPedido => ({
  concepto: "completo", tipo: "transferencia_manual", monto: 1050, vence_en: VENCE,
  puede_subir: restantes > 0, motivo_no_subir: restantes > 0 ? null : "LIMITE_COMPROBANTES",
  puede_reemplazar: false, intentos_restantes: restantes,
  ronda: [], rondas_previas: rechazos(3 - restantes), ...extra,
});

const base = {
  numero: "SK-01023", estado: "pendiente_pago", paso: "esperando_pago", tipo: "contado",
  metodo_pago: "transferencia_manual", creado_en: "2026-11-28T18:00:00Z", linea: [],
  renglones: [{
    id: "r1", producto_nombre: "Figura Sakura", variante_desc: null, cantidad: 1, precio_unitario: 850,
    es_preventa: false, anticipo_monto: 0, saldo_monto: 0, llegada_prometida: null, llegada_registrada_en: null,
    cancelado_en: null, cancelacion_causa: null, detalles_empaque: null,
  }],
  totales: { subtotal: 850, descuento: 0, envio: 200, total: 1050, saldo_aplicado: 0, pagado: 0, por_pagar_ahora: 1050 },
  pago: pago(3), datos_bancarios: null,
  envio: { destinatario: "QA", calle: null, colonia: "Centro", ciudad: "Acapulco", cp: "39300",
           punto_entrega: null, paqueteria: "estafeta", guia: null, guia_existencia: null },
  cancelacion: null, compensaciones: [],
  cancelar: { puede_cancelar: false, solo_preventa: false, cancelar_hasta: null, devolucion: null },
  mixto_atrasado: null, terminos: { version: "1.0", aceptados_en: "2026-11-28T18:00:00Z" },
  contacto: { correo_enmascarado: "qa***@ejemplo.test", telefono_ultimos4: "0001", horario: null },
  por_sesion: false,
} as MiPedido;

/** Con la tienda encendida, «Mi pedido» lleva al chat (diseño 13.2). Sin él, WhatsApp: lo fija whatsapp-mi-pedido.test.ts. */
const CHAT = { href: "/pedido/SK-01023#mensajes" };
const ENLACE_CHAT = '<a href="/pedido/SK-01023#mensajes" class="underline">Escribir un mensaje</a>';
const ctx: ContextoMiPedido = { activo: true, whatsapp: WA, graciaDias: 3, haySesion: false, chat: CHAT };
const html = (mi: Partial<MiPedido>) => renderToStaticMarkup(createElement(LoQueSigue, { mi: { ...base, ...mi }, ctx }));

const cancelado = (origen: OrigenCancelacion, p: PagoMiPedido) =>
  html({
    estado: "cancelado", paso: "cancelado", pago: p,
    cancelacion: { motivo: null, cancelado_en: "2099-01-01T18:30:00Z", origen, tardio_hasta: TARDIO },
  });

describe("«Mi pedido» · pedido abierto con el comprobante rechazado (V11)", () => {
  it("con 2 intentos: el motivo, la fecha para subir otro y los intentos, sin doble punto", () => {
    const h = html({ pago: pago(2) });
    expect(h).toContain(
      `No pudimos aceptar tu comprobante: ${MOTIVO} Sube otro antes del ${fechaHoraCentro(VENCE)}. Te quedan 2 intentos.`,
    );
    expect(h).not.toContain("..");
    expect(h).toContain("Subir comprobante");
  });

  it("un motivo escrito a mano sin punto se cierra con punto", () => {
    const h = html({ pago: pago(2, { rondas_previas: rechazos(1, "No se lee el monto") }) });
    expect(h).toContain(`No pudimos aceptar tu comprobante: No se lee el monto. Sube otro antes del ${fechaHoraCentro(VENCE)}.`);
  });

  it("con 1 intento: «Te queda 1 intento.» (nunca «Te quedan 1 intentos»)", () => {
    const h = html({ pago: pago(1) });
    expect(h).toContain(`Sube otro antes del ${fechaHoraCentro(VENCE)}. Te queda 1 intento.`);
    expect(h).not.toContain("Te quedan 1 intentos");
  });

  it("sin intentos y antes de vencer: solo el motivo, y luego el texto legal del tercer rechazo con el enlace al chat", () => {
    const h = html({ pago: pago(0) });
    expect(h).toContain(`No pudimos aceptar tu comprobante: ${MOTIVO}`);
    expect(h).not.toContain("Sube otro");
    expect(h).not.toContain("Te quedan");
    expect(h).toContain(TERCER_RECHAZO(fechaHoraCentro(VENCE)));
    expect(h).toContain(ENLACE_CHAT);
    expect(h).not.toContain("wa.me");
    expect(h).not.toContain("Subir comprobante");
  });

  it("sin intentos y ya vencido: dice que su plazo para escribirnos venció, sin pedirle escribir antes de una fecha pasada", () => {
    const h = html({ pago: pago(0, { vence_en: VENCIO }) });
    expect(h).toContain(`No pudimos aceptar tu comprobante: ${MOTIVO}`);
    expect(h).toContain(
      `Tu plazo para escribirnos venció el ${fechaHoraCentro(VENCIO)}. Si nos escribiste antes, tu pedido no se cancela hasta que lo resolvamos contigo.`,
    );
    expect(h).not.toContain("Escríbenos un mensaje antes del");
    expect(h).not.toContain("Te quedan");
    expect(h).not.toContain("Subir comprobante");
    // Su plazo para escribirnos ya pasó: no se le ofrece el enlace para escribir.
    expect(h).not.toContain("Escribir un mensaje");
    expect(h).not.toContain("https://wa.me/");
  });

  it("con el tope de 8 comprobantes (rechazos por monto incompleto) tampoco le pide subir otro", () => {
    const h = html({
      pago: pago(3, { puede_subir: false, motivo_no_subir: "LIMITE_COMPROBANTES", rondas_previas: rechazos(1) }),
    });
    expect(h).not.toContain("Sube otro");
    expect(h).not.toContain("Te quedan");
    expect(h).toContain(TERCER_RECHAZO(fechaHoraCentro(VENCE)));
  });
});

describe("«Mi pedido» · 3 comprobantes en revisión (pagó en partes)", () => {
  const enRevision: ComprobanteDeRonda[] = [1, 2, 3].map((i) => ({
    id: null, subido_en: `2026-12-0${i}T18:00:00Z`, estado: "en_revision", propio: false,
  }));

  // mi_pedido da LIMITE_COMPROBANTES por el tope de 3 en revisión, no por falta de intentos.
  it.each([
    ["antes de vencer", VENCE],
    ["con la revisión después de vencer", VENCIO],
  ])("%s: solo «en revisión», sin el texto de tope ni el de plazo vencido", (_, vence) => {
    const h = html({
      estado: "por_validar", paso: "comprobante_recibido",
      pago: pago(3, { vence_en: vence, puede_subir: false, motivo_no_subir: "LIMITE_COMPROBANTES", ronda: enRevision }),
    });
    expect(h).toContain("tu pedido ya no vence");
    expect(h).not.toContain("plazo para escribirnos");
    expect(h).not.toContain("Ya no puedes subir comprobantes");
    expect(h).not.toContain("Escribir un mensaje");
  });
});

/**
 * B5 T12 (2): el saldo de preventa sin poder subir. La marca «Me escribió a tiempo» no lo protege
 * (D3 de B3): lo que sí hace la tienda es revisar el comprobante de una transferencia hecha antes
 * del fin de la gracia (adjuntar_comprobante_panel y, ya vencido, _revertir_pena_preventa) y darle
 * un plazo nuevo por una falla suya o por fuerza mayor (dar_plazo_nuevo_preventa; T&C 6.9).
 */
// B5-bis T15 (4): el aviso 4 «Siempre» del texto legal (§3.6), tal cual (R12); ya no promete que
// «cuenta como pagado a tiempo». Con la regla «saldo a favor» (D9) no hay pena: no ofrece plazo nuevo.
const SIEMPRE_PLAZO_NUEVO =
  "Si no pudiste pagar o cancelar por una falla nuestra (por ejemplo, el sitio no te dejó subir tu comprobante o no te llegaron nuestros avisos), escríbenos: no aplicamos la pena y te damos un plazo nuevo (cláusula 6.9).";
const SALDO_SIN_SUBIDA = (finGracia: string, regla: "retener" | "saldo_a_favor" = "retener") =>
  `Ya no puedes subir comprobantes desde el sitio. ${regla === "retener" ? `${SIEMPRE_PLAZO_NUEVO} ` : ""}Si ya habías transferido tu saldo antes del ${finGracia} y no subiste el comprobante, escríbenos con él y lo revisamos.`;

describe("«Mi pedido» · saldo de preventa en sus días de gracia con intentos (B5 T12, 1)", () => {
  it("«Sube otro antes del» fin de la gracia, no del vence_en que ya pasó", () => {
    const h = html({
      estado: "preventa_anticipo", paso: "liquidar_vencido", tipo: "preventa",
      pago: pago(2, { concepto: "saldo", monto: 600, vence_en: AYER }),
    });
    const fin = fechaHoraCentro(masDias(AYER, 3));
    expect(avisoRechazo(h)).toBe(`No pudimos aceptar tu comprobante: ${MOTIVO} Sube otro antes del ${fin}. Te quedan 2 intentos.`);
    expect(h).toContain(`y sube tu comprobante antes del ${fin}.`);
    expect(h).not.toContain(fechaHoraCentro(AYER));
    expect(h).toContain("Subir comprobante");
  });

  it("antes de vencer el saldo sigue diciendo su vence_en", () => {
    const h = html({
      estado: "preventa_anticipo", paso: "liquidar", tipo: "preventa",
      pago: pago(2, { concepto: "saldo", monto: 600 }),
    });
    expect(avisoRechazo(h)).toContain(`Sube otro antes del ${fechaHoraCentro(VENCE)}.`);
  });
});

describe("«Mi pedido» · saldo de preventa sin intentos y antes de vencer (B5 T12, 2)", () => {
  it("no promete que no se cancela: dice lo que la tienda sí hace, con el fin de la gracia", () => {
    const h = html({
      estado: "preventa_anticipo", paso: "liquidar", tipo: "preventa",
      pago: pago(0, { concepto: "saldo", monto: 600 }),
    });
    expect(h).toContain(`No pudimos aceptar tu comprobante: ${MOTIVO}`);
    expect(h).toContain(SALDO_SIN_SUBIDA(fechaHoraCentro(masDias(VENCE, 3))));
    expect(h).not.toContain("no se cancela hasta que lo resolvamos contigo");
    expect(h).toContain(ENLACE_CHAT);
    expect(h).not.toContain("wa.me");
    expect(h).not.toContain("Subir comprobante");
  });

  it("el correo del rechazo dice lo mismo que «Mi pedido»", () => {
    const h = html({
      estado: "preventa_anticipo", paso: "liquidar", tipo: "preventa",
      pago: pago(0, { concepto: "saldo", monto: 600 }),
    });
    const r = renderCompleto({
      tipo: "comprobante_rechazado",
      pedido: { ...renderCompleto().pedido!, estado: "preventa_anticipo" },
      pago: { ...renderCompleto().pago!, concepto: "saldo", monto: 600, vence_en: VENCE, gracia_hasta: masDias(VENCE, 3) },
      datos: { pago_id: "p1", motivo: MOTIVO, vence_en: VENCE, intentos_restantes: 0 },
    });
    const correo = PLANTILLAS.comprobante_rechazado(r, "https://saskesitashop.com.mx").parrafos;
    expect(correo).toEqual([`No pudimos aceptar tu comprobante: ${MOTIVO}`, tercerRechazoMiPedido(h)]);
    expect(correo.join(" ")).not.toContain("no se cancela hasta que lo resolvamos contigo");
  });

  it("ya no promete «cuenta como pagado a tiempo»: el aviso 4 «Siempre» tal cual (B5-bis T15, 4)", () => {
    const h = html({
      estado: "preventa_anticipo", paso: "liquidar", tipo: "preventa", regla_no_liquidada: "retener",
      pago: pago(0, { concepto: "saldo", monto: 600 }),
    });
    expect(h).toContain(SALDO_SIN_SUBIDA(fechaHoraCentro(masDias(VENCE, 3))));
    expect(h).not.toContain("cuenta como pagado a tiempo");
  });

  it("con la regla «saldo a favor» (D9) no hay pena: no ofrece plazo nuevo, ni en «Mi pedido» ni en el correo", () => {
    const h = html({
      estado: "preventa_anticipo", paso: "liquidar", tipo: "preventa", regla_no_liquidada: "saldo_a_favor",
      pago: pago(0, { concepto: "saldo", monto: 600 }),
    });
    expect(h).toContain(SALDO_SIN_SUBIDA(fechaHoraCentro(masDias(VENCE, 3)), "saldo_a_favor"));
    expect(h).not.toContain("plazo nuevo");
    const r = renderCompleto({
      tipo: "comprobante_rechazado",
      pedido: { ...renderCompleto().pedido!, estado: "preventa_anticipo", regla: "saldo_a_favor" },
      pago: { ...renderCompleto().pago!, concepto: "saldo", monto: 600, vence_en: VENCE, gracia_hasta: masDias(VENCE, 3) },
      datos: { pago_id: "p1", motivo: MOTIVO, vence_en: VENCE, intentos_restantes: 0 },
    });
    const correo = PLANTILLAS.comprobante_rechazado(r, "https://saskesitashop.com.mx").parrafos;
    expect(correo).toEqual([`No pudimos aceptar tu comprobante: ${MOTIVO}`, tercerRechazoMiPedido(h)]);
    expect(correo.join(" ")).not.toContain("plazo nuevo");
  });

  it("el pago inicial sin intentos conserva el texto legal del tercer rechazo (T&C 4.5)", () => {
    expect(html({ pago: pago(0) })).toContain(TERCER_RECHAZO(fechaHoraCentro(VENCE)));
  });
});

describe("«Mi pedido» · saldo de preventa sin intentos y vencido (días de gracia)", () => {
  it("no promete que no se cancela ni da un plazo para escribir ya vencido", () => {
    const h = html({
      estado: "preventa_anticipo", paso: "liquidar_vencido", tipo: "preventa",
      pago: pago(0, { concepto: "saldo", monto: 600, vence_en: AYER }),
    });
    expect(h).toContain(`Tu plazo venció; liquida o cancela antes del ${fechaHoraCentro(masDias(AYER, 3))}`);
    expect(h).toContain(`No pudimos aceptar tu comprobante: ${MOTIVO}`);
    // B5 T12 (2): el mismo texto del saldo sin poder subir, con el fin de la gracia.
    expect(h).toContain(SALDO_SIN_SUBIDA(fechaHoraCentro(masDias(AYER, 3))));
    expect(h).toContain(ENLACE_CHAT);
    expect(h).not.toContain("wa.me");
    // D3: la marca «Me escribió a tiempo» solo protege el pago inicial.
    expect(h).not.toContain("plazo para escribirnos");
    expect(h).not.toContain("no se cancela hasta que lo resolvamos contigo");
    expect(h).not.toContain(fechaHoraCentro(AYER));
    expect(h).not.toContain("Subir comprobante");
  });
});

describe("«Mi pedido» · pedido cancelado por plazo sin comprobante rechazado (F8/12)", () => {
  it("«¿Ya habías transferido?»: sube tu comprobante antes del fin del tardío, sin datos para transferir", () => {
    const h = cancelado("plazo", pago(3, { vence_en: VENCIO }));
    expect(h).toContain("¿Ya habías transferido?");
    expect(h).toContain(
      `Si ya nos habías transferido $1,050.00, sube tu comprobante antes del ${fechaHoraCentro(TARDIO)}: si las piezas siguen disponibles, reactivamos tu pedido; si no, eliges reembolso o saldo a favor.`,
    );
    expect(h).toContain("Subir comprobante");
    expect(h).not.toContain("No pudimos aceptar tu comprobante");
    expect(h).not.toContain("Transfiere");
    expect(h).not.toContain(fechaHoraCentro(VENCIO));
  });
});

describe("«Mi pedido» · pedido cancelado con el comprobante rechazado (tardío)", () => {
  it("cancelado por plazo y con intentos: la fecha es la del tardío, no el vence_en ya pasado", () => {
    const h = cancelado("plazo", pago(2, { vence_en: VENCIO }));
    expect(h).toContain(
      `No pudimos aceptar tu comprobante: ${MOTIVO} Sube otro antes del ${fechaHoraCentro(TARDIO)}. Te quedan 2 intentos.`,
    );
    expect(h).not.toContain(fechaHoraCentro(VENCIO));
    expect(h).toContain("Subir comprobante");
  });

  it("cancelado por plazo y sin intentos: escríbenos antes del fin del tardío; reactivamos o eliges, sin botón de subir", () => {
    const h = cancelado("plazo", pago(0, { vence_en: VENCIO }));
    expect(h).toContain(`No pudimos aceptar tu comprobante: ${MOTIVO}`);
    expect(h).toContain(
      `Si ya nos habías transferido, escríbenos un mensaje antes del ${fechaHoraCentro(TARDIO)} con una captura de tu comprobante: si las piezas siguen disponibles, reactivamos tu pedido; si no, eliges reembolso o saldo a favor.`,
    );
    expect(h).toContain(ENLACE_CHAT);
    expect(h).not.toContain("wa.me");
    expect(h).not.toContain(fechaHoraCentro(VENCIO));
    expect(h).not.toContain("Ya no puedes subir comprobantes desde el sitio");
    expect(h).not.toContain("Te quedan");
    expect(h).not.toContain("Subir comprobante");
  });

  it("si la clienta canceló y ya no tiene intentos, le devolvemos ese dinero o queda como saldo a favor", () => {
    const h = cancelado("clienta", pago(0, { vence_en: VENCIO }));
    expect(h).toContain(
      `Si ya nos habías transferido, escríbenos un mensaje antes del ${fechaHoraCentro(TARDIO)} con una captura de tu comprobante: te devolvemos ese dinero o, si lo prefieres, queda como saldo a favor.`,
    );
    expect(h).not.toContain("reactivamos tu pedido");
    expect(h).not.toContain("Subir comprobante");
  });
});

/** Texto de un chip de rechazo del panel (revision-rapida.ts), el que lee la clienta. */
const chip = (nombre: string) => MOTIVOS_RECHAZO.find((m) => m.chip === nombre)!.texto;
/** El aviso de rechazo de «Mi pedido» (la caja rosa), sin etiquetas. */
const avisoRechazo = (h: string) => /<p class="mb-2 rounded-\[10px\][^"]*">([^<]*)<\/p>/.exec(h)?.[1] ?? "";

describe("«Mi pedido» · los chips de rechazo no ordenan subir otro (B3-bis T19)", () => {
  it.each(["No aparece en mi cuenta", "Es de otro pedido"])(
    "«%s» sin intentos: el motivo y luego el texto legal del tercer rechazo, sin «sube»",
    (nombre) => {
      const h = html({ pago: pago(0, { rondas_previas: rechazos(3, chip(nombre)) }) });
      expect(avisoRechazo(h)).toBe(`No pudimos aceptar tu comprobante: ${chip(nombre)}`);
      expect(h).toContain(TERCER_RECHAZO(fechaHoraCentro(VENCE)));
      expect(h).not.toMatch(/sube/i);
    },
  );

  it.each(["No aparece en mi cuenta", "Es de otro pedido"])(
    "«%s» con intentos: la orden de subir sale una sola vez",
    (nombre) => {
      const h = html({ pago: pago(2, { rondas_previas: rechazos(1, chip(nombre)) }) });
      expect(avisoRechazo(h)).toBe(
        `No pudimos aceptar tu comprobante: ${chip(nombre)} Sube otro antes del ${fechaHoraCentro(VENCE)}. Te quedan 2 intentos.`,
      );
      expect(avisoRechazo(h).match(/sube/gi)).toHaveLength(1);
    },
  );
});

describe("el correo del rechazo dice lo mismo que «Mi pedido» (B3-bis T19)", () => {
  /** Lo que «Mi pedido» le dice a la clienta sin intentos en un pedido cancelado (la caja del mensaje). */
  const escribeMiPedido = (h: string) =>
    /(Si ya nos habías transferido, escríbenos un mensaje[^<]*?)\s*<a /.exec(h)?.[1] ?? "";

  it.each([["plazo"], ["clienta"], ["proveedor"]] as [OrigenCancelacion][])(
    "tardío sin intentos, cancelado por «%s»: el correo trae la misma frase que «Mi pedido»",
    (origen) => {
      const mi = escribeMiPedido(cancelado(origen, pago(0, { vence_en: VENCIO })));
      expect(mi).toContain(`antes del ${fechaHoraCentro(TARDIO)}`);

      const r = renderCompleto({
        tipo: "comprobante_rechazado",
        pedido: { ...renderCompleto().pedido!, estado: "cancelado", cancelado_origen: origen },
        datos: { pago_id: "p1", motivo: MOTIVO, intentos_restantes: 0, tardio: true, tardio_hasta: TARDIO },
      });
      const correo = PLANTILLAS.comprobante_rechazado(r, "https://saskesitashop.com.mx").parrafos;
      expect(correo).toEqual([`No pudimos aceptar tu comprobante: ${MOTIVO}`, mi]);
    },
  );
});

/** Lo que «Mi pedido» le dice sin poder subir en un pedido abierto (el texto de «Tercer rechazo»). */
const tercerRechazoMiPedido = (h: string) =>
  /(Ya no puedes subir comprobantes desde el sitio\.[^<]*?)\s*<a /.exec(h)?.[1] ?? "";

// B3-bis T21 (b): sin poder subir y con dinero de menos, «Mi pedido» dice cuánto falta (§4.6,
// «Monto incompleto») en lugar del motivo genérico; con intentos no cambia.
describe("«Mi pedido» · sin poder subir y con monto incompleto (B3-bis T21)", () => {
  /** 8 comprobantes: el último rechazo fue de «monto incompleto» por $100 y ya no puede subir. */
  const sinSubidaConFaltante = (extra: Partial<PagoMiPedido> = {}) =>
    pago(3, {
      puede_subir: false, motivo_no_subir: "LIMITE_COMPROBANTES", rondas_previas: rechazos(3, MOTIVO, 100), ...extra,
    });

  it("pedido abierto: «Recibimos $X; faltan $Y.» y el texto legal del tercer rechazo, sin «sube»", () => {
    const h = html({ pago: sinSubidaConFaltante() });
    expect(avisoRechazo(h)).toBe("Recibimos $950.00; faltan $100.00.");
    expect(h).toContain(TERCER_RECHAZO(fechaHoraCentro(VENCE)));
    expect(h).not.toContain("No pudimos aceptar");
    expect(h).not.toMatch(/sube/i);
    expect(h).not.toContain("CLABE");
  });

  it("pedido cancelado por plazo: cuánto falta y «escríbenos antes del fin del tardío»", () => {
    const h = cancelado("plazo", sinSubidaConFaltante({ vence_en: VENCIO }));
    expect(avisoRechazo(h)).toBe("Recibimos $950.00; faltan $100.00.");
    expect(h).toContain(
      `Si ya nos habías transferido, escríbenos un mensaje antes del ${fechaHoraCentro(TARDIO)} con una captura de tu comprobante:`,
    );
  });

  it("el correo del rechazo dice lo mismo que «Mi pedido»: cuánto falta y el texto del tercer rechazo", () => {
    const h = html({ pago: sinSubidaConFaltante() });
    const mi = [avisoRechazo(h), tercerRechazoMiPedido(h)];
    expect(mi[1]).toBe(TERCER_RECHAZO(fechaHoraCentro(VENCE)));

    const r = renderCompleto({
      tipo: "comprobante_rechazado",
      pago: { ...renderCompleto().pago!, monto: 1050, vence_en: VENCE },
      datos: { pago_id: "p1", motivo: MOTIVO, vence_en: VENCE, intentos_restantes: 3, faltante: 100, sin_subida: true },
    });
    const correo = PLANTILLAS.comprobante_rechazado(r, "https://saskesitashop.com.mx").parrafos;
    expect(correo).toEqual(mi);
  });
});

// B3-bis T22 (a): con intentos y el último rechazo de «monto incompleto», «Mi pedido» dice lo
// mismo que el correo (§4.6 «Monto incompleto», más los intentos) y pide solo lo que falta:
// el monto a transferir, los datos bancarios y el botón de copiar van por $Y, no por el total.
describe("«Mi pedido» · monto incompleto con intentos (B3-bis T22)", () => {
  const BANCO = { banco: "Banco de Prueba", clabe: "000000000000000000", titular: "Titular de Prueba" };
  /** 1 rechazo de «monto incompleto» por $100 de $1,050: no gasta intento, le quedan 3. */
  const conFaltante = (extra: Partial<PagoMiPedido> = {}) =>
    pago(3, { rondas_previas: rechazos(1, MOTIVO, 100), ...extra });
  const RESTO = (cuando: string) =>
    `Recibimos $950.00; faltan $100.00. Sube el comprobante del resto antes del ${cuando}. Te quedan 3 intentos.`;

  it("pedido abierto: «Recibimos $X; faltan $Y. Sube el comprobante del resto…» y los intentos, sin el motivo genérico", () => {
    const h = html({ pago: conFaltante(), datos_bancarios: BANCO });
    expect(avisoRechazo(h)).toBe(RESTO(fechaHoraCentro(VENCE)));
    expect(h).not.toContain("No pudimos aceptar");
    expect(h).toContain("Subir comprobante");
  });

  it("pedido abierto: transfiere $Y y los datos bancarios van por $Y; el botón copia $Y", () => {
    const h = html({ pago: conFaltante(), datos_bancarios: BANCO });
    expect(h).toMatch(/Transfiere <b[^>]*>\$100\.00<\/b>/);
    expect(h).not.toContain("$1,050.00");
    expect(h).toMatch(/<dt[^>]*>Monto<\/dt><dd[^>]*><span[^>]*>\$100\.00<\/span>/);
    expect(h).toContain('data-que="Monto" data-copia="100.00"');
    expect(h).toContain("CLABE");
  });

  it("saldo de preventa: el título pide liquidar solo lo que falta, igual que «Transfiere»", () => {
    const h = html({
      estado: "preventa_anticipo", paso: "liquidar", tipo: "preventa", datos_bancarios: BANCO,
      pago: conFaltante({ concepto: "saldo", monto: 500 }),
    });
    expect(h).toContain("¡Llegó! Liquida $100.00");
    expect(h).toMatch(/Transfiere <b[^>]*>\$100\.00<\/b>/);
    expect(h).not.toContain("$500.00");
  });

  it("sin faltante (rechazo común) sigue pidiendo el total", () => {
    const h = html({ pago: pago(2), datos_bancarios: BANCO });
    expect(h).toMatch(/Transfiere <b[^>]*>\$1,050\.00<\/b>/);
    expect(h).toContain('data-que="Monto" data-copia="1050.00"');
  });

  it("pedido cancelado por plazo (tardío): cuánto falta, la ventana del tardío y «Si ya nos habías transferido $Y»", () => {
    const h = cancelado("plazo", conFaltante({ vence_en: VENCIO }));
    expect(avisoRechazo(h)).toBe(RESTO(fechaHoraCentro(TARDIO)));
    expect(h).toContain(
      `Si ya nos habías transferido $100.00, sube tu comprobante antes del ${fechaHoraCentro(TARDIO)}:`,
    );
    expect(h).not.toContain("$1,050.00");
    expect(h).not.toContain("CLABE");
  });

  it("el correo del rechazo dice lo mismo que «Mi pedido» (pedido abierto) y pide pagar $Y", () => {
    const h = html({ pago: conFaltante(), datos_bancarios: BANCO });
    const r = renderCompleto({
      tipo: "comprobante_rechazado",
      pago: { ...renderCompleto().pago!, monto: 1050, vence_en: VENCE },
      datos: { pago_id: "p1", motivo: MOTIVO, vence_en: VENCE, intentos_restantes: 3, faltante: 100 },
    });
    const correo = PLANTILLAS.comprobante_rechazado(r, "https://saskesitashop.com.mx").parrafos;
    expect(correo[0]).toBe(avisoRechazo(h));
    expect(correo[1]).toContain("Paga $100.00 a:");
  });

  it("el correo del rechazo dice lo mismo que «Mi pedido» (tardío con intentos)", () => {
    const h = cancelado("plazo", conFaltante({ vence_en: VENCIO }));
    const r = renderCompleto({
      tipo: "comprobante_rechazado",
      pedido: { ...renderCompleto().pedido!, estado: "cancelado", cancelado_origen: "plazo" },
      pago: { ...renderCompleto().pago!, monto: 1050 },
      datos: { pago_id: "p1", motivo: MOTIVO, intentos_restantes: 3, faltante: 100, tardio: true, tardio_hasta: TARDIO },
    });
    const correo = PLANTILLAS.comprobante_rechazado(r, "https://saskesitashop.com.mx").parrafos;
    expect(correo).toEqual([avisoRechazo(h)]);
  });
});

// B3-bis T23 (a): regla única de «lo que falta». Si la ronda 1 fue «faltan $100» y la ronda 2 (el
// comprobante de esos $100) se rechazó por otro motivo, «Mi pedido» y el correo dicen el motivo y
// siguen pidiendo solo los $100, no el total con la CLABE por $1,050.
describe("«Mi pedido» · monto incompleto y luego otro rechazo (B3-bis T23)", () => {
  const BANCO = { banco: "Banco de Prueba", clabe: "000000000000000000", titular: "Titular de Prueba" };
  const NO_SE_LEE = "La imagen no se lee.";
  /** Ronda 1: «monto incompleto» por $100; ronda 2: rechazada por otro motivo (gasta 1 intento). */
  const incompletoYOtro = (restantes = 2, extra: Partial<PagoMiPedido> = {}) =>
    pago(restantes, {
      rondas_previas: [
        ...rechazos(1, MOTIVO, 100),
        { ronda: 2, estado: "rechazado", motivo_rechazo: NO_SE_LEE, revisado_en: "2026-12-02T18:00:00Z", faltante: null },
      ],
      ...extra,
    });
  const AVISO = (cuando: string, quedan = "Te quedan 2 intentos.") =>
    `No pudimos aceptar tu comprobante: ${NO_SE_LEE} Recibimos $950.00; faltan $100.00. Sube el comprobante del resto antes del ${cuando}. ${quedan}`;
  /** El correo del rechazo de la ronda 2: el aviso no trae faltante; el trabajador agrega el vigente. */
  const correoRonda2 = (datos: Record<string, unknown>, extra: Partial<ReturnType<typeof renderCompleto>> = {}) =>
    PLANTILLAS.comprobante_rechazado(
      renderCompleto({
        tipo: "comprobante_rechazado",
        pago: { ...renderCompleto().pago!, monto: 1050, vence_en: VENCE },
        datos: { pago_id: "p1", motivo: NO_SE_LEE, ...datos },
        faltante_vigente: 100,
        ...extra,
      }),
      "https://saskesitashop.com.mx",
    );

  it("pedido abierto: el motivo de la ronda 2 y que siguen faltando $100, con sus intentos", () => {
    const h = html({ pago: incompletoYOtro(), datos_bancarios: BANCO });
    expect(avisoRechazo(h)).toBe(AVISO(fechaHoraCentro(VENCE)));
  });

  it("pedido abierto: transfiere $100 y los datos bancarios van por $100, no por $1,050", () => {
    const h = html({ pago: incompletoYOtro(), datos_bancarios: BANCO });
    expect(h).toMatch(/Transfiere <b[^>]*>\$100\.00<\/b>/);
    expect(h).toContain('data-que="Monto" data-copia="100.00"');
    expect(h).not.toContain("$1,050.00");
  });

  it("el correo del rechazo de la ronda 2 dice lo mismo que «Mi pedido» y pide pagar $100", () => {
    const h = html({ pago: incompletoYOtro(), datos_bancarios: BANCO });
    const c = correoRonda2({ vence_en: VENCE, intentos_restantes: 2 });
    expect(c.parrafos.slice(0, 2).join(" ")).toBe(avisoRechazo(h));
    expect(c.parrafos[2]).toContain("Paga $100.00 a:");
    expect(c.parrafos.join(" ")).not.toContain("$1,050.00");
    expect(c.asunto).toBe("Necesitamos otro comprobante · SK-01023");
  });

  it("sin intentos (3 rechazos más): el motivo, cuánto falta y el tercer rechazo, igual en el correo y sin CLABE", () => {
    const h = html({ pago: incompletoYOtro(0, { puede_subir: false, motivo_no_subir: "LIMITE_COMPROBANTES" }) });
    expect(avisoRechazo(h)).toBe(`No pudimos aceptar tu comprobante: ${NO_SE_LEE} Recibimos $950.00; faltan $100.00.`);
    const c = correoRonda2({ vence_en: VENCE, intentos_restantes: 0 });
    expect(c.parrafos).toEqual([
      `No pudimos aceptar tu comprobante: ${NO_SE_LEE}`,
      "Recibimos $950.00; faltan $100.00.",
      tercerRechazoMiPedido(h),
    ]);
    expect(c.parrafos.slice(0, 2).join(" ")).toBe(avisoRechazo(h));
    expect(c.parrafos.join(" ")).not.toContain("CLABE");
  });

  it("tardío con intentos: lo mismo con la ventana del tardío, en «Mi pedido» y en el correo", () => {
    const h = cancelado("plazo", incompletoYOtro(2, { vence_en: VENCIO }));
    expect(avisoRechazo(h)).toBe(AVISO(fechaHoraCentro(TARDIO)));
    const c = correoRonda2(
      { intentos_restantes: 2, tardio: true, tardio_hasta: TARDIO },
      { pedido: { ...renderCompleto().pedido!, estado: "cancelado", cancelado_origen: "plazo" } },
    );
    expect(c.parrafos.join(" ")).toBe(avisoRechazo(h));
  });
});

// B4 T14 (0048 §10; T&C 4.7 y 9.2): cancelado por plazo con lo recibido de un pago incompleto.
// Mientras su compensación «pago_incompleto» no se paga, puede elegir cómo recibirlo o subir el
// resto para reactivar; si ya se le devolvió, el pedido ya no se reactiva: lo que suba se le devuelve.
describe("«Mi pedido» · cancelado por plazo con lo recibido de un pago incompleto (B4 T14)", () => {
  const comp = (estado: CompensacionMiPedido["estado"]): CompensacionMiPedido => ({
    id: "k1", causa: "pago_incompleto", monto_de_pago: 950, monto_de_saldo: 0, bono_pct: 0,
    opciones: ["reembolso", "credito"], estado, requiere_codigo: true, requiere_sesion: false,
    sin_caducidad: false, reembolso_por: "transferencia",
  });
  const plazo = (c: CompensacionMiPedido, reactivable = true) =>
    html({
      estado: "cancelado", paso: "cancelado",
      pago: pago(3, { rondas_previas: rechazos(1, MOTIVO, 100), vence_en: VENCIO }),
      cancelacion: { motivo: null, cancelado_en: "2099-01-01T18:30:00Z", origen: "plazo", tardio_hasta: TARDIO },
      // B4-bis T15: la BD dice si un tardío todavía lo reactiva (_pedido_reactivable).
      cancelar: { ...base.cancelar, reactivable },
      compensaciones: [c],
    });

  it("sin pagar: le ofrece lo recibido y todavía puede subir el resto para reactivar", () => {
    const h = plazo(comp("esperando_eleccion"));
    expect(h).toContain("Tienes $950.00 a tu favor por lo que recibimos de tu pago incompleto");
    // Revisión de T14 (T&C 4.7): antes de elegir se le dice que elegir cierra la reactivación.
    expect(h).toContain(
      "Si todavía quieres tu pedido, no elijas: si eliges, ese dinero ya no cuenta para reactivarlo y tendrías que transferirnos el total.",
    );
    expect(h).toContain(
      `Si ya nos habías transferido $100.00, sube tu comprobante antes del ${fechaHoraCentro(TARDIO)}: si las piezas siguen disponibles, reactivamos tu pedido; si no, eliges reembolso o saldo a favor.`,
    );
  });

  // B4-bis T15: con saldo a favor o cupón devueltos (credito_devuelto) aprobar_revision da
  // NO_REACTIVABLE: decirle «no elijas» sería falso.
  it("si el pedido ya no se reactiva (reactivable falso), no le dice que no elija", () => {
    const h = plazo(comp("esperando_eleccion"), false);
    expect(h).toContain("Tienes $950.00 a tu favor por lo que recibimos de tu pago incompleto");
    expect(h).not.toContain("no elijas");
  });

  it("la advertencia solo va en la de un cancelado por plazo, no en otras causas", () => {
    const h = html({
      estado: "cancelado", paso: "cancelado",
      pago: pago(3, { rondas_previas: rechazos(1, MOTIVO, 100), vence_en: VENCIO }),
      cancelacion: { motivo: null, cancelado_en: "2099-01-01T18:30:00Z", origen: "clienta", tardio_hasta: TARDIO },
      compensaciones: [{ ...comp("esperando_eleccion"), causa: "revocacion" }],
    });
    expect(h).not.toContain("no elijas");
  });

  it("ya se le devolvió: no promete reactivar; lo que suba se le devuelve", () => {
    const h = plazo(comp("transferido"));
    expect(h).toContain(
      `Si ya nos habías transferido $100.00, sube tu comprobante antes del ${fechaHoraCentro(TARDIO)}: te devolvemos ese dinero o, si lo prefieres, queda como saldo a favor.`,
    );
    expect(h).not.toContain("reactivamos tu pedido");
  });

  it.each(["transferido", "credito_emitido"] as const)(
    "ya se le devolvió (%s): el rechazo ya no le pide el resto (con eso solo no se reactiva)",
    (estado) => {
      const aviso = avisoRechazo(plazo(comp(estado)));
      expect(aviso).toContain("Recibimos $950.00 y ya te los devolvimos.");
      expect(aviso).not.toContain("faltan");
      expect(aviso).not.toContain("Sube el comprobante del resto");
    },
  );

  // Revisión de B7 T8: lo que «Mi pedido» pinta al recargar tras elegir saldo a favor (antes la tarjeta
  // se quedaba sin recargar y esto seguía pidiendo el resto con la promesa de reactivar).
  it("recién pasado a saldo a favor: lo confirma y ya no pide el resto ni promete reactivar", () => {
    const h = plazo({ ...comp("credito_emitido"), credito: 950 });
    expect(h).toContain("Pasamos $950.00 a tu saldo a favor.");
    expect(h).not.toContain("Sube el comprobante del resto");
    expect(h).not.toContain("reactivamos tu pedido");
    expect(h).not.toContain("¿Cómo quieres recibirlo?");
    expect(h).toContain("Recibimos $950.00 y ya te los devolvimos.");
  });

  it("sin pagar todavía: el rechazo sigue diciendo cuánto falta y que suba el resto", () => {
    const aviso = avisoRechazo(plazo(comp("esperando_eleccion")));
    expect(aviso).toContain("Recibimos $950.00; faltan $100.00.");
    expect(aviso).toContain(`Sube el comprobante del resto antes del ${fechaHoraCentro(TARDIO)}.`);
  });
});

// B7 T9 (Barrido 14; T&C 5.5): la contra entrega que el proceso cancela a las 72 h no tiene
// comprobante que subir, y «Mi pedido» solo decía «Tu pedido está cancelado.». Ahora dice lo mismo
// que su correo `cancelado_plazo`: que venció el apartado y, mientras dura, hasta cuándo escribir.
describe("«Mi pedido» · contra entrega cancelada por plazo (B7 T9, T&C 5.5)", () => {
  const contraEntrega = (origen: OrigenCancelacion, tardio: string | null = TARDIO) =>
    html({
      estado: "cancelado", paso: "cancelado", tipo: "contra_entrega", metodo_pago: "contra_entrega",
      pago: pago(3, { tipo: "contra_entrega", concepto: "completo", puede_subir: false, motivo_no_subir: null, rondas_previas: [] }),
      cancelacion: {
        motivo: "Venció el apartado de 72 h de contra entrega", cancelado_en: "2099-01-01T18:30:00Z", origen,
        tardio_hasta: tardio,
      },
    });
  const correo = (tardio: string) =>
    PLANTILLAS.cancelado_plazo(
      renderCompleto({
        tipo: "cancelado_plazo",
        datos: { tardio_hasta: tardio },
        pedido: { ...renderCompleto().pedido!, metodo_pago: "contra_entrega" },
      }),
      "https://saskesitashop.com.mx",
    );

  it("dice que venció el apartado y hasta cuándo escribir un mensaje, igual que su correo", () => {
    const h = contraEntrega("plazo");
    const c = correo(TARDIO);
    expect(c.parrafos).toHaveLength(2);
    expect(h).toContain(c.titulo);
    for (const p of c.parrafos) expect(h).toContain(p);
    expect(h).toContain(ENLACE_CHAT);
    expect(h).not.toContain("wa.me");
  });

  it("pasados los 7 días ya no le dice que escriba", () => {
    const h = contraEntrega("plazo", VENCIO);
    const c = correo(VENCIO);
    expect(h).toContain(c.parrafos[0]);
    expect(h).not.toContain("Si se te pasó");
    expect(h).not.toContain("Escribir un mensaje");
  });

  it.each(["panel", "clienta"] as const)("cancelada por %s no dice que venció el apartado", (origen) => {
    const h = contraEntrega(origen);
    expect(h).not.toContain("Venció tu apartado");
    expect(h).not.toContain("Si se te pasó");
  });
});

/**
 * B7-quater T1 ([2]; D-d, T&C 6.9): el panel adjuntó el saldo de una preventa que ya se canceló por no
 * liquidarse, en un mixto que sigue vivo con lo de existencia. `_pago_vigente` devuelve ese saldo con su
 * ronda en revisión, pero ya no se debe: «Mi pedido» dice lo mismo que el correo `comprobante_recibido`
 * (saldoDePreventaCaida de pago.ts), sin «tu pedido ya no vence» ni «Avísale a la tienda por WhatsApp que
 * ya lo subiste» (lo subió la tienda).
 */
describe("«Mi pedido» · el saldo de una preventa caída que adjuntó la tienda, en revisión (B7-quater T1, D-d)", () => {
  const SUBIDO = "2026-12-20T18:00:00Z";
  const existencia = base.renglones[0];
  const preventaCaida = {
    ...existencia, id: "r2", producto_nombre: "Figura Preventa", precio_unitario: 1000, es_preventa: true,
    anticipo_monto: 500, saldo_monto: 500, cancelado_en: "2026-12-19T06:00:00Z", cancelacion_causa: "no_liquidado" as const,
  };
  const enRevision = pago(3, {
    concepto: "saldo", monto: 500, vence_en: VENCIO, puede_subir: false, motivo_no_subir: null,
    ronda: [{ id: null, subido_en: SUBIDO, estado: "en_revision", propio: false }], rondas_previas: [],
  });
  const mixto = (renglones: MiPedido["renglones"]) =>
    html({ estado: "enviado", paso: "enviado", tipo: "mixto", renglones, pago: enRevision });
  const correoDelSaldo = () =>
    PLANTILLAS.comprobante_recibido(
      renderCompleto({
        tipo: "comprobante_recibido",
        pago: { ...renderCompleto().pago!, concepto: "saldo" },
        pedido: { ...renderCompleto().pedido!, estado: "enviado" },
        renglones: [
          { ...renderCompleto().renglones[0], es_preventa: false },
          { ...renderCompleto().renglones[0], es_preventa: true, cancelado_en: "2026-12-19T06:00:00Z",
            cancelacion_causa: "no_liquidado", saldo_monto: 500 },
        ],
      }),
      "https://saskesitashop.com.mx",
    );

  it("dice lo mismo que el correo: ni «tu pedido ya no vence» ni el botón de avisar a la tienda", () => {
    const h = mixto([existencia, preventaCaida]);
    const c = correoDelSaldo();
    expect(c.parrafos[0], "el correo es el del saldo caído").toMatch(/^Tu preventa ya se canceló/);
    for (const p of c.parrafos) expect(h).toContain(p);
    expect(h).not.toContain("ya no vence");
    expect(h).not.toContain("Avísale a la tienda con un mensaje");
  });

  it("con la preventa viva (saldo por pagar) sigue siendo la revisión de siempre", () => {
    const h = mixto([existencia, { ...preventaCaida, cancelado_en: null, cancelacion_causa: null }]);
    expect(h).toContain("tu pedido ya no vence");
    expect(h).toContain("Avísale a la tienda con un mensaje");
    expect(h).toContain('href="/pedido/SK-01023?escribir=comprobante#mensajes"');
    expect(h).not.toContain("Tu preventa ya se canceló");
  });
});
