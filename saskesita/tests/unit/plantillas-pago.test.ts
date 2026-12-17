/**
 * B3 T9 · correos de pago (src/lib/avisos/plantillas/pago.ts): los textos
 * coinciden con el borrador legal (checkout §4.6, T&C 4.5 a 4.8) y con lo que
 * la clienta puede hacer de verdad (A/H2, A/H3, V3, D7, D8). Los datos de cada
 * aviso son los que encola la 0047 (rechazar_revision, liberar_reservas_vencidas).
 */
import { describe, expect, it } from "vitest";
import { componer, fechaHora, pesos, type Render } from "@/lib/avisos/plantillas/componer";
import { PLANTILLAS } from "@/lib/avisos/plantillas";
import { renderCompleto } from "../fixtures/render-aviso";

const SITIO = "https://saskesitashop.com.mx";
const VENCE = "2026-12-01T18:00:00Z";
const TARDIO = "2026-12-08T18:00:00Z";
const MOTIVO = "El monto del comprobante no coincide con el de tu pedido.";

type Tipo = keyof typeof PLANTILLAS;

/** Contenido de la plantilla: `parrafos` unidos y el correo completo (con pie) en texto plano. */
function correo(tipo: Tipo, cambios: Partial<Render> = {}) {
  const r = renderCompleto({ tipo, ...cambios });
  const c = PLANTILLAS[tipo](r, SITIO);
  return {
    r,
    asunto: c.asunto,
    texto: c.parrafos.join(" "),
    completo: componer(c, r, { enlace: null, sitio: SITIO, paraTienda: false }).texto,
  };
}

const base = renderCompleto();
const cancelado = { ...base.pedido!, estado: "cancelado" };
const VENCIO = base.pago!.vence_en!;

describe("recordatorio_pago", () => {
  it("normal: datos para pagar, el plazo con «hora del Centro» y qué pasa si no llega", () => {
    const { asunto, texto, r } = correo("recordatorio_pago", { datos: { pago_id: "p1" } });
    expect(asunto).toBe("Recuerda subir tu comprobante · SK-01023");
    expect(texto).toContain("CLABE 012180001234567890");
    expect(texto).toContain(pesos(r.pago!.monto));
    expect(texto).toContain(`antes del ${fechaHora(r.pago!.vence_en!)}`);
    expect(fechaHora(r.pago!.vence_en!)).toMatch(/\(hora del Centro\)$/);
    expect(texto).toContain("Si no lo recibimos a tiempo, cancelamos tu pedido");
  });

  it("sin_subida: «Recuerda escribirnos», el texto de «Tercer rechazo» y sin CLABE", () => {
    const { asunto, texto, completo, r } = correo("recordatorio_pago", { datos: { pago_id: "p1", sin_subida: true } });
    expect(asunto).toBe("Recuerda escribirnos · SK-01023");
    expect(texto).toContain(
      `Ya no puedes subir comprobantes desde el sitio. Escríbenos por WhatsApp antes del ${fechaHora(r.pago!.vence_en!)}; si nos escribes a tiempo, tu pedido no se cancela hasta que lo resolvamos contigo.`,
    );
    expect(completo).not.toContain("CLABE");
    expect(texto).not.toContain("Sube tu comprobante");
  });
});

describe("comprobante_rechazado", () => {
  const abierto = (datos: Record<string, unknown>) =>
    correo("comprobante_rechazado", { datos: { pago_id: "p1", motivo: MOTIVO, vence_en: VENCE, ...datos } });

  it("con 2 intentos: el texto literal de «Rechazo» (§4.6) y los datos para pagar", () => {
    const { asunto, texto } = abierto({ intentos_restantes: 2 });
    expect(asunto).toBe("Necesitamos otro comprobante · SK-01023");
    expect(texto).toContain(
      `No pudimos aceptar tu comprobante: ${MOTIVO} Sube otro antes del ${fechaHora(VENCE)}. Te quedan 2 intentos.`,
    );
    expect(texto).toContain("CLABE");
  });

  it("un motivo sin punto final se cierra con punto antes de «Sube otro»", () => {
    const { texto } = abierto({ motivo: "No se lee el monto", intentos_restantes: 2 });
    expect(texto).toContain(`No pudimos aceptar tu comprobante: No se lee el monto. Sube otro antes del ${fechaHora(VENCE)}.`);
  });

  it("con 1 intento: «Te queda 1 intento.» (nunca «Te quedan 1 intentos»)", () => {
    const { texto } = abierto({ intentos_restantes: 1 });
    expect(texto).toContain(`Sube otro antes del ${fechaHora(VENCE)}. Te queda 1 intento.`);
    expect(texto).not.toContain("Te quedan 1 intentos");
  });

  it("con 0 intentos: el texto literal de «Tercer rechazo» (§4.6)", () => {
    const { texto } = abierto({ intentos_restantes: 0 });
    expect(texto).toContain(
      `Ya no puedes subir comprobantes desde el sitio. Escríbenos por WhatsApp antes del ${fechaHora(VENCE)}; si nos escribes a tiempo, tu pedido no se cancela hasta que lo resolvamos contigo.`,
    );
    expect(texto).not.toContain("Sube otro");
    expect(texto).not.toContain("Te quedan 0");
  });

  it("con faltante: el texto literal de «Monto incompleto» y los datos para pagar lo que falta", () => {
    const { texto, r } = abierto({ intentos_restantes: 3, faltante: 100 });
    expect(texto).toContain(
      `Recibimos ${pesos(r.pago!.monto - 100)}; faltan ${pesos(100)}. Sube el comprobante del resto antes del ${fechaHora(VENCE)}.`,
    );
    expect(texto).toContain(`Paga ${pesos(100)} a:`);
  });

  it("tardío con intentos: la ventana de 7 días, sin el plazo vencido ni CLABE (D8)", () => {
    const { texto, completo } = correo("comprobante_rechazado", {
      pedido: cancelado,
      datos: { pago_id: "p1", motivo: MOTIVO, intentos_restantes: 2, tardio: true, tardio_hasta: TARDIO },
    });
    expect(texto).toContain(
      `No pudimos aceptar tu comprobante: ${MOTIVO} Si ya nos habías transferido, sube otro en «Mi pedido» antes del ${fechaHora(TARDIO)}. Te quedan 2 intentos.`,
    );
    expect(texto).not.toContain(fechaHora(VENCIO));
    expect(texto).not.toContain("Sube otro antes del");
    expect(completo).not.toContain("CLABE");
  });

  it("tardío con 1 intento: singular", () => {
    const { texto } = correo("comprobante_rechazado", {
      pedido: cancelado,
      datos: { pago_id: "p1", motivo: MOTIVO, intentos_restantes: 1, tardio: true, tardio_hasta: TARDIO },
    });
    expect(texto).toContain(`antes del ${fechaHora(TARDIO)}. Te queda 1 intento.`);
  });

  const SIN_VENTANA = "Si sí nos transferiste, escríbenos por WhatsApp con tu comprobante: te devolvemos tu dinero.";

  it("tardío sin ventana (ya pasaron los 7 días): «escríbenos… te devolvemos tu dinero», sin CLABE", () => {
    const { texto, completo } = correo("comprobante_rechazado", {
      pedido: cancelado,
      datos: { pago_id: "p1", motivo: MOTIVO, intentos_restantes: 2 },
    });
    expect(texto).toContain(`No pudimos aceptar tu comprobante: ${MOTIVO}`);
    expect(texto).toContain(SIN_VENTANA);
    expect(texto).not.toMatch(/sube otro/i);
    expect(texto).not.toContain(fechaHora(VENCIO));
    expect(completo).not.toContain("CLABE");
  });

  it("tardío sin intentos: «escríbenos… te devolvemos tu dinero», sin CLABE", () => {
    const { texto, completo } = correo("comprobante_rechazado", {
      pedido: cancelado,
      datos: { pago_id: "p1", motivo: MOTIVO, intentos_restantes: 0, tardio: true, tardio_hasta: TARDIO },
    });
    expect(texto).toContain(SIN_VENTANA);
    expect(texto).not.toMatch(/sube otro/i);
    expect(completo).not.toContain("CLABE");
  });
});

describe("cancelado_plazo (transferencia)", () => {
  const SIEMPRE = "Si pasan esos 7 días y sí nos transferiste, escríbenos: te devolvemos tu dinero.";

  it("sin rechazos: el texto literal de «Cancelado por plazo» (§4.6)", () => {
    const { texto } = correo("cancelado_plazo", { pedido: cancelado, datos: { tardio_hasta: TARDIO } });
    expect(texto).toBe(
      `Cancelamos tu pedido porque no recibimos tu comprobante antes del ${fechaHora(VENCIO)}. ¿Ya habías transferido? Súbelo antes del ${fechaHora(TARDIO)}: si las piezas siguen disponibles, reactivamos tu pedido; si no, eliges reembolso o saldo a favor. ${SIEMPRE}`,
    );
  });

  it("con rondas rechazadas: no dice «no recibimos tu comprobante» (A/H2)", () => {
    const { texto } = correo("cancelado_plazo", {
      pedido: cancelado,
      datos: { tardio_hasta: TARDIO, rondas_rechazadas: 2 },
    });
    expect(texto).toContain(
      `Cancelamos tu pedido porque venció tu plazo del ${fechaHora(VENCIO)} sin un comprobante que pudiéramos aceptar.`,
    );
    expect(texto).not.toContain("no recibimos tu comprobante");
    expect(texto).toContain(`¿Ya habías transferido? Súbelo antes del ${fechaHora(TARDIO)}`);
    expect(texto).toContain(SIEMPRE);
  });

  it("sin intentos: no dice «Súbelo», dice «Escríbenos por WhatsApp con tu comprobante antes del …»", () => {
    const { texto } = correo("cancelado_plazo", {
      pedido: cancelado,
      datos: { tardio_hasta: TARDIO, rondas_rechazadas: 3, sin_intentos: true },
    });
    expect(texto).not.toMatch(/súbelo/i);
    expect(texto).toContain(
      `¿Ya habías transferido? Escríbenos por WhatsApp con tu comprobante antes del ${fechaHora(TARDIO)}: si las piezas siguen disponibles, reactivamos tu pedido; si no, eliges reembolso o saldo a favor.`,
    );
    expect(texto).toContain("sin un comprobante que pudiéramos aceptar");
    expect(texto).toContain(SIEMPRE);
  });
});

describe("pedido_recibido de contra entrega", () => {
  it("apartado, punto y «Pagas $… al recibir, en efectivo», sin CLABE", () => {
    const { texto, completo } = correo("pedido_recibido", {
      pedido: { ...base.pedido!, metodo_pago: "contra_entrega", punto_entrega: "Zócalo de Acapulco", es_mixto: false },
      pago: { ...base.pago!, tipo: "contra_entrega", monto: 300, vence_en: VENCE },
      renglones: [base.renglones[0]],
      preventa: null,
    });
    expect(texto).toContain(
      `Apartado hasta el ${fechaHora(VENCE)} · Punto: Zócalo de Acapulco · Pagas ${pesos(300)} al recibir, en efectivo.`,
    );
    expect(completo).not.toContain("CLABE");
  });
});
