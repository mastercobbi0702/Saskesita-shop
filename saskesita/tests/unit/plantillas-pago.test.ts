/**
 * B3 T9 · correos de pago (src/lib/avisos/plantillas/pago.ts): los textos
 * coinciden con el borrador legal (checkout §4.6, T&C 4.5 a 4.8) y con lo que
 * la clienta puede hacer de verdad (A/H2, A/H3, V3, D7, D8). Los datos de cada
 * aviso son los que encola la 0047 (rechazar_revision, liberar_reservas_vencidas).
 */
import { describe, expect, it } from "vitest";
import { componer, dia, fechaHora, mesAnio, pesos, PlantillaIncompleta, type Render } from "@/lib/avisos/plantillas/componer";
import { PLANTILLAS, TIPOS_AVISO } from "@/lib/avisos/plantillas";
import { MOTIVOS_RECHAZO } from "@/lib/comprobantes/revision-rapida";
import { renderCompleto } from "../fixtures/render-aviso";

const SITIO = "https://saskesitashop.com.mx";
const VENCE = "2026-12-01T18:00:00Z";
const TARDIO = "2026-12-08T18:00:00Z";
const MOTIVO = "El monto del comprobante no coincide con el de tu pedido.";
/** Texto de un chip de rechazo del panel (revision-rapida.ts), el que lee la clienta. */
const chip = (nombre: string) => MOTIVOS_RECHAZO.find((m) => m.chip === nombre)!.texto;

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

// Revisión 2 de B7-ter T1 (D-d): el panel adjunta el saldo de una preventa que ya se canceló por no
// liquidarse en un mixto que sigue vivo (lo de existencia). _comprobantes_despues_insertar encola
// comprobante_recibido porque el pedido no está cancelado, pero «Tu pedido ya no vence mientras lo
// revisamos» no dice lo que pasa: ese saldo ya no se debe; lo revisamos y se le devuelve.
describe("comprobante_recibido", () => {
  const renglon = (cambios: Record<string, unknown>) => ({ ...base.renglones[0], es_preventa: true, ...cambios });
  const caida = renglon({ saldo_monto: 0, cancelado_en: "2026-12-10T06:00:00Z", cancelacion_causa: "no_liquidado" });
  const saldo = { ...base.pago!, concepto: "saldo" };
  const CAIDA =
    "Tu preventa ya se canceló porque su saldo no se liquidó a tiempo. Revisamos tu comprobante y, si tu transferencia nos llegó, te devolvemos ese dinero. Te avisamos por correo en cuanto lo revisemos.";

  it("normal: el pedido ya no vence mientras lo revisamos", () => {
    const { asunto, texto } = correo("comprobante_recibido", { datos: { pago_id: "p1", ronda: 1 } });
    expect(asunto).toBe("Recibimos tu comprobante · SK-01023");
    expect(texto).toContain("Tu pedido ya no vence mientras lo revisamos");
    expect(texto).toContain("Te avisamos por correo en cuanto verifiquemos tu pago.");
  });

  it("el saldo de una preventa caída en un pedido vivo: lo revisamos y se le devuelve; nada de «ya no vence»", () => {
    for (const estado of ["pagado", "en_preparacion", "enviado"]) {
      const { asunto, texto } = correo("comprobante_recibido", {
        pedido: { ...base.pedido!, estado },
        pago: saldo,
        renglones: [base.renglones[0], caida],
        datos: { pago_id: "p1", ronda: 1 },
      });
      expect(asunto, estado).toBe("Recibimos tu comprobante · SK-01023");
      expect(texto, estado).toBe(CAIDA);
    }
    // Otra preventa del mismo mixto pagada al 100 % (viva, sin saldo) no lo cambia (_preventa_caida, 0047).
    const conPagada = correo("comprobante_recibido", {
      pedido: { ...base.pedido!, estado: "enviado" },
      pago: saldo,
      renglones: [base.renglones[0], renglon({ saldo_monto: 0 }), caida],
      datos: { pago_id: "p1", ronda: 1 },
    });
    expect(conPagada.texto).toBe(CAIDA);
  });

  it("el saldo de una preventa viva (con saldo por pagar) o el pago inicial: el texto de siempre", () => {
    for (const cambios of [
      { pago: saldo, renglones: [base.renglones[0], renglon({ saldo_monto: 500 })] },
      { pago: base.pago!, renglones: [base.renglones[0], caida] },
    ]) {
      const { texto } = correo("comprobante_recibido", {
        pedido: { ...base.pedido!, estado: "por_validar" },
        datos: { pago_id: "p1", ronda: 1 },
        ...cambios,
      });
      expect(texto).toContain("Tu pedido ya no vence mientras lo revisamos");
    }
  });
});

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
      `Ya no puedes subir comprobantes desde el sitio. Escríbenos un mensaje antes del ${fechaHora(r.pago!.vence_en!)}; si nos escribes a tiempo, tu pedido no se cancela hasta que lo resolvamos contigo.`,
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
      `Ya no puedes subir comprobantes desde el sitio. Escríbenos un mensaje antes del ${fechaHora(VENCE)}; si nos escribes a tiempo, tu pedido no se cancela hasta que lo resolvamos contigo.`,
    );
    expect(texto).not.toContain("Sube otro");
    expect(texto).not.toContain("Te quedan 0");
  });

  it("con faltante: el texto literal de «Monto incompleto», los intentos y los datos para pagar lo que falta", () => {
    const { texto, r } = abierto({ intentos_restantes: 3, faltante: 100 });
    // B3-bis T22: con los intentos, como «Mi pedido» (el monto incompleto no gasta intento).
    expect(texto).toContain(
      `Recibimos ${pesos(r.pago!.monto - 100)}; faltan ${pesos(100)}. Sube el comprobante del resto antes del ${fechaHora(VENCE)}. Te quedan 3 intentos.`,
    );
    expect(texto).toContain(`Paga ${pesos(100)} a:`);
  });

  it("tardío con faltante e intentos: cuánto falta, la ventana de 7 días y los intentos, sin CLABE (B3-bis T22)", () => {
    const { texto, completo, r } = correo("comprobante_rechazado", {
      pedido: cancelado,
      datos: { pago_id: "p1", motivo: MOTIVO, intentos_restantes: 1, faltante: 100, tardio: true, tardio_hasta: TARDIO },
    });
    expect(texto).toBe(
      `Recibimos ${pesos(r.pago!.monto - 100)}; faltan ${pesos(100)}. Sube el comprobante del resto antes del ${fechaHora(TARDIO)}. Te queda 1 intento.`,
    );
    expect(completo).not.toContain("CLABE");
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

  const SIN_VENTANA = "Si sí nos transferiste, escríbenos un mensaje con una captura de tu comprobante: te devolvemos tu dinero.";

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

  // B3-bis T19 (b): el 3.er rechazo de un tardío dice lo mismo que «Mi pedido» (D4/D7/D9, T&C 4.7):
  // escríbenos antes del fin de la ventana y, según el origen, reactivamos o devolvemos.
  it("tardío sin intentos y cancelado por plazo: escríbenos antes del fin del tardío; reactivamos o eliges, sin CLABE", () => {
    const { texto, completo } = correo("comprobante_rechazado", {
      pedido: cancelado,
      datos: { pago_id: "p1", motivo: MOTIVO, intentos_restantes: 0, tardio: true, tardio_hasta: TARDIO },
    });
    expect(texto).toBe(
      `No pudimos aceptar tu comprobante: ${MOTIVO} Si ya nos habías transferido, escríbenos un mensaje antes del ${fechaHora(TARDIO)} con una captura de tu comprobante: si las piezas siguen disponibles, reactivamos tu pedido; si no, eliges reembolso o saldo a favor.`,
    );
    expect(texto).not.toContain("te devolvemos tu dinero");
    expect(texto).not.toMatch(/sube otro/i);
    expect(completo).not.toContain("CLABE");
  });

  it("tardío sin intentos y cancelado por la clienta: te devolvemos ese dinero o queda como saldo a favor", () => {
    const { texto } = correo("comprobante_rechazado", {
      pedido: { ...cancelado, cancelado_origen: "clienta" },
      datos: { pago_id: "p1", motivo: MOTIVO, intentos_restantes: 0, tardio: true, tardio_hasta: TARDIO },
    });
    expect(texto).toContain(
      `Si ya nos habías transferido, escríbenos un mensaje antes del ${fechaHora(TARDIO)} con una captura de tu comprobante: te devolvemos ese dinero o, si lo prefieres, queda como saldo a favor.`,
    );
    expect(texto).not.toContain("reactivamos tu pedido");
  });

  // Con 8 comprobantes la clienta ya no puede subir aunque le queden intentos (A/H3):
  // la BD lo dice con datos.sin_subida y el correo no le pide subir otro.
  it("tardío con 8 comprobantes (sin_subida) aunque le queden intentos: escríbenos, no «sube otro»", () => {
    const { texto } = correo("comprobante_rechazado", {
      pedido: cancelado,
      datos: { pago_id: "p1", motivo: MOTIVO, intentos_restantes: 2, sin_subida: true, tardio: true, tardio_hasta: TARDIO },
    });
    expect(texto).toContain(`Si ya nos habías transferido, escríbenos un mensaje antes del ${fechaHora(TARDIO)}`);
    expect(texto).not.toMatch(/sube/i);
    expect(texto).not.toContain("Te quedan");
  });

  it("con 8 comprobantes (sin_subida) aunque le queden intentos: el texto de «Tercer rechazo», no «Sube otro»", () => {
    const { texto } = abierto({ intentos_restantes: 2, sin_subida: true });
    expect(texto).toContain(`No pudimos aceptar tu comprobante: ${MOTIVO}`);
    expect(texto).toContain(
      `Ya no puedes subir comprobantes desde el sitio. Escríbenos un mensaje antes del ${fechaHora(VENCE)}; si nos escribes a tiempo, tu pedido no se cancela hasta que lo resolvamos contigo.`,
    );
    expect(texto).not.toMatch(/sube/i);
    expect(texto).not.toContain("Te quedan");
  });

  // B3-bis T21 (a, b): ya no puede subir: sin datos bancarios (no la invitamos a transferir otra
  // vez) y con cuánto le falta en lugar del motivo genérico, como «Mi pedido».
  it("con 8 comprobantes (sin_subida) y faltante: cuánto falta y el texto de «Tercer rechazo», sin CLABE ni «sube»", () => {
    const { texto, completo, r } = abierto({ intentos_restantes: 3, faltante: 100, sin_subida: true });
    expect(texto).toBe(
      `Recibimos ${pesos(r.pago!.monto - 100)}; faltan ${pesos(100)}. Ya no puedes subir comprobantes desde el sitio. Escríbenos un mensaje antes del ${fechaHora(VENCE)}; si nos escribes a tiempo, tu pedido no se cancela hasta que lo resolvamos contigo.`,
    );
    expect(texto).not.toContain("No pudimos aceptar");
    expect(texto).not.toMatch(/sube/i);
    expect(completo).not.toContain("CLABE");
  });

  it.each([
    ["0 intentos", { intentos_restantes: 0 }],
    ["8 comprobantes (sin_subida)", { intentos_restantes: 2, sin_subida: true }],
  ])("sin poder subir (%s): sin datos bancarios", (_, datos) => {
    const { completo } = abierto(datos);
    expect(completo).not.toContain("CLABE");
    expect(completo).not.toMatch(/Paga \$/);
  });

  // B3-bis T21 (c): sin poder subir, el asunto no le pide otro comprobante; es el título del correo.
  it.each([
    ["0 intentos", { intentos_restantes: 0 }],
    ["8 comprobantes (sin_subida)", { intentos_restantes: 2, sin_subida: true }],
    ["faltante y sin_subida", { intentos_restantes: 3, faltante: 100, sin_subida: true }],
  ])("sin poder subir (%s): asunto «Revisamos tu comprobante»", (_, datos) => {
    expect(abierto(datos).asunto).toBe("Revisamos tu comprobante · SK-01023");
  });

  // B7-ter T1 (revisión; D-d, 0047 rechazar_revision): el saldo de una preventa que ya se canceló por no
  // liquidarse en un mixto que sigue vivo (lo de existencia). Ese plazo ya venció y no se recorre: la BD no
  // manda vence_en sino preventa_caida. La clienta ya no puede subir nada y ese saldo ya no se debe: no se le
  // pide otro comprobante ni se le dan los datos bancarios (no la invitamos a transferir otra vez).
  it("saldo de una preventa ya cancelada en un mixto vivo (preventa_caida): escríbenos, sin «sube otro», sin plazo ni CLABE", () => {
    const { asunto, texto, completo } = correo("comprobante_rechazado", {
      pago: { ...base.pago!, concepto: "saldo" },
      datos: { pago_id: "p1", motivo: MOTIVO, intentos_restantes: 2, faltante: 100, preventa_caida: true },
    });
    expect(asunto).toBe("Revisamos tu comprobante · SK-01023");
    expect(texto).toBe(
      `No pudimos aceptar tu comprobante: ${MOTIVO} Tu preventa ya se canceló porque su saldo no se liquidó a tiempo. Si sí nos transferiste ese saldo, escríbenos un mensaje con una captura de tu comprobante: te devolvemos tu dinero.`,
    );
    expect(texto).not.toMatch(/sube/i);
    expect(texto).not.toContain("faltan");
    expect(texto).not.toContain(fechaHora(VENCIO));
    expect(completo).not.toContain("CLABE");
  });

  // B3-bis T22 (b): en toda rama que no le pide subir otro comprobante, el asunto es el título.
  it("cancelado fuera de la ventana del tardío (escríbenos… te devolvemos), aun con intentos: asunto «Revisamos tu comprobante»", () => {
    const { asunto, texto } = correo("comprobante_rechazado", {
      pedido: cancelado,
      datos: { pago_id: "p1", motivo: MOTIVO, intentos_restantes: 2 },
    });
    expect(texto).not.toMatch(/sube/i);
    expect(asunto).toBe("Revisamos tu comprobante · SK-01023");
  });

  it("tardío sin intentos: asunto «Revisamos tu comprobante»", () => {
    const { asunto } = correo("comprobante_rechazado", {
      pedido: cancelado,
      datos: { pago_id: "p1", motivo: MOTIVO, intentos_restantes: 0, tardio: true, tardio_hasta: TARDIO },
    });
    expect(asunto).toBe("Revisamos tu comprobante · SK-01023");
  });

  it("con intentos (también con faltante o en un tardío): el asunto sigue siendo «Necesitamos otro comprobante»", () => {
    expect(abierto({ intentos_restantes: 3, faltante: 100 }).asunto).toBe("Necesitamos otro comprobante · SK-01023");
    const { asunto } = correo("comprobante_rechazado", {
      pedido: cancelado,
      datos: { pago_id: "p1", motivo: MOTIVO, intentos_restantes: 2, tardio: true, tardio_hasta: TARDIO },
    });
    expect(asunto).toBe("Necesitamos otro comprobante · SK-01023");
  });

  it("tardío sin intentos y con faltante: cuánto falta y «escríbenos antes del fin del tardío»", () => {
    const { texto, completo, r } = correo("comprobante_rechazado", {
      pedido: cancelado,
      datos: { pago_id: "p1", motivo: MOTIVO, intentos_restantes: 0, faltante: 100, tardio: true, tardio_hasta: TARDIO },
    });
    expect(texto).toBe(
      `Recibimos ${pesos(r.pago!.monto - 100)}; faltan ${pesos(100)}. Si ya nos habías transferido, escríbenos un mensaje antes del ${fechaHora(TARDIO)} con una captura de tu comprobante: si las piezas siguen disponibles, reactivamos tu pedido; si no, eliges reembolso o saldo a favor.`,
    );
    expect(completo).not.toContain("CLABE");
  });

  // B3-bis T19 (a): los chips ya no ordenan subir; la frase de alrededor dice si puede o no.
  describe.each(["No aparece en mi cuenta", "Es de otro pedido"])("con el chip «%s»", (nombre) => {
    it("sin intentos: el correo no dice «sube» en ningún lado", () => {
      const { texto } = abierto({ motivo: chip(nombre), intentos_restantes: 0 });
      expect(texto).toContain(`No pudimos aceptar tu comprobante: ${chip(nombre)}`);
      expect(texto).toContain("Ya no puedes subir comprobantes desde el sitio.");
      expect(texto).not.toMatch(/sube/i);
    });

    it("tardío sin intentos: tampoco dice «sube»", () => {
      const { texto } = correo("comprobante_rechazado", {
        pedido: cancelado,
        datos: { pago_id: "p1", motivo: chip(nombre), intentos_restantes: 0, tardio: true, tardio_hasta: TARDIO },
      });
      expect(texto).not.toMatch(/sube/i);
    });

    it("con intentos: la orden de subir sale una sola vez", () => {
      const { texto } = abierto({ motivo: chip(nombre), intentos_restantes: 2 });
      expect(texto.match(/sube/gi)).toHaveLength(1);
      expect(texto).toContain(`${chip(nombre)} Sube otro antes del ${fechaHora(VENCE)}. Te quedan 2 intentos.`);
    });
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

  // B3-bis T19 (c): subió comprobantes, pero todas sus rondas fueron de «monto incompleto»
  // (no cuentan como rondas rechazadas) o se archivaron: tampoco «no recibimos tu comprobante».
  it("subió pero sin rondas rechazadas que cuenten (subio): «sin un comprobante que pudiéramos aceptar»", () => {
    const { texto } = correo("cancelado_plazo", {
      pedido: cancelado,
      datos: { tardio_hasta: TARDIO, subio: true },
    });
    expect(texto).toContain(
      `Cancelamos tu pedido porque venció tu plazo del ${fechaHora(VENCIO)} sin un comprobante que pudiéramos aceptar.`,
    );
    expect(texto).not.toContain("no recibimos tu comprobante");
    expect(texto).toContain(`¿Ya habías transferido? Súbelo antes del ${fechaHora(TARDIO)}`);
  });

  it("sin intentos: no dice «Súbelo», dice «Escríbenos un mensaje con una captura de tu comprobante antes del …»", () => {
    const { texto } = correo("cancelado_plazo", {
      pedido: cancelado,
      datos: { tardio_hasta: TARDIO, rondas_rechazadas: 3, sin_intentos: true },
    });
    expect(texto).not.toMatch(/súbelo/i);
    expect(texto).toContain(
      `¿Ya habías transferido? Escríbenos un mensaje con una captura de tu comprobante antes del ${fechaHora(TARDIO)}: si las piezas siguen disponibles, reactivamos tu pedido; si no, eliges reembolso o saldo a favor.`,
    );
    expect(texto).toContain("sin un comprobante que pudiéramos aceptar");
    expect(texto).toContain(SIEMPRE);
  });

  // B4 T14 (0048 §10.2; T&C 8.3): venció el plazo con un pago incompleto. Lo que ya llegó se le
  // devuelve con una compensación «pago_incompleto» (datos.compensacion_id); el correo dice cuánto
  // y le da las opciones reales, igual que «compensacion_ofrecida».
  describe("con lo recibido de un pago incompleto (B4 T14)", () => {
    const incompleta = {
      ...base.compensaciones[0],
      causa: "pago_incompleto",
      monto_base: 350,
      monto_de_pago: 350,
      monto_de_saldo: 0,
      bono_pct: 0,
      opciones: ["reembolso", "credito"],
      estado: "esperando_eleccion",
      opcion_elegida: null,
    };
    const conRecibido = (datos: Record<string, unknown>) =>
      correo("cancelado_plazo", {
        pedido: cancelado,
        compensaciones: [incompleta],
        datos: { tardio_hasta: TARDIO, subio: true, compensacion_id: "k1", recibido: 350, reactivable: true, ...datos },
      });

    it("dice cuánto le devolvemos, sus opciones, que elegir cierra la reactivación y el texto legal tal cual", () => {
      const { texto } = conRecibido({});
      expect(texto).toBe(
        [
          `Cancelamos tu pedido porque venció tu plazo del ${fechaHora(VENCIO)} sin un comprobante que pudiéramos aceptar.`,
          "Ya nos habías transferido $350.00: te los devolvemos. Elige en «Mi pedido» una de estas opciones:",
          "• Reembolso por transferencia de $350.00",
          "• Saldo a favor de $350.00",
          "Por seguridad, para un reembolso te enviamos un código a este correo. Te lo transferimos a más tardar 5 días hábiles después de que confirmes tu cuenta.",
          "Si todavía quieres tu pedido, no elijas: si eliges, ese dinero ya no cuenta para reactivarlo y tendrías que transferirnos el total.",
          // Borrador legal §4.6, «Cancelado por plazo», tal cual (R12): la revisión de T14 pidió no parafrasearlo.
          `¿Ya habías transferido? Súbelo antes del ${fechaHora(TARDIO)}: si las piezas siguen disponibles, reactivamos tu pedido; si no, eliges reembolso o saldo a favor.`,
          SIEMPRE,
        ].join(" "),
      );
    });

    // B4-bis T15: con saldo a favor o cupón devueltos ya no se reactiva (NO_REACTIVABLE):
    // liberar_reservas_vencidas no manda `reactivable` y el correo no le dice que no elija.
    it("si ya no se reactiva (sin datos.reactivable): las opciones, sin «no elijas»", () => {
      const { texto } = conRecibido({ reactivable: undefined });
      expect(texto).toContain("Ya nos habías transferido $350.00: te los devolvemos.");
      expect(texto).toContain("• Saldo a favor de $350.00");
      expect(texto).not.toContain("no elijas");
    });

    it("sin intentos: el resto con un mensaje, no «Súbelo»", () => {
      const { texto } = conRecibido({ sin_intentos: true });
      expect(texto).not.toMatch(/súbelo/i);
      expect(texto).toContain(
        `¿Ya habías transferido? Escríbenos un mensaje con una captura de tu comprobante antes del ${fechaHora(TARDIO)}: si las piezas siguen disponibles, reactivamos tu pedido; si no, eliges reembolso o saldo a favor.`,
      );
      expect(texto).toContain("• Saldo a favor de $350.00");
    });

    it("sin la compensación en el render no inventa el monto: plantilla incompleta", () => {
      expect(() => correo("cancelado_plazo", {
        pedido: cancelado,
        compensaciones: [],
        datos: { tardio_hasta: TARDIO, compensacion_id: "k1", recibido: 350 },
      })).toThrow(/compensación/);
    });

    it("el recordatorio de los 7 y 21 días nombra la causa", () => {
      const { texto } = correo("compensacion_recordatorio", { compensaciones: [incompleta], datos: { compensacion_id: "k1" } });
      expect(texto).toContain("Te devolvemos lo que ya nos habías transferido de un pago que quedó incompleto.");
      expect(texto).toContain("• Reembolso por transferencia de $350.00");
    });

    // B4-bis T15: lo que llegó del cargo del envío aparte de un mixto, que se cerró sin cobrarse.
    it("lo que llegó del envío aparte dice de qué es ese dinero (en la oferta y en el recordatorio)", () => {
      const envio = { ...incompleta, pago_concepto: "envio_extra" };
      for (const tipo of ["compensacion_ofrecida", "compensacion_recordatorio"] as const) {
        const { texto } = correo(tipo, { compensaciones: [envio], datos: { compensacion_id: "k1" } });
        expect(texto, tipo).toContain(
          "Te devolvemos lo que ya nos habías transferido para el envío aparte de tus piezas en existencia: ese cargo ya no se cobra.",
        );
        expect(texto, tipo).not.toContain("de un pago que quedó incompleto");
      }
      // En el correo de una cancelación, la línea de lo que se devuelve también lo nombra.
      const { texto } = correo("cancelado", { pedido: cancelado, compensaciones: [envio] });
      expect(texto).toContain("Te devolvemos $350.00 de lo que ya nos habías transferido para el envío aparte de tus piezas en existencia.");
    });

    // Revisión de T15: el cargo anterior venció (envio_extra_vencido) y, al pedir otra vez el envío
    // aparte, nació uno nuevo en la misma llamada: no se puede decir «ese cargo ya no se cobra».
    it("lo que llegó de un cargo del envío aparte que venció dice que hay un cargo nuevo", () => {
      const vencido = { ...incompleta, pago_concepto: "envio_extra", pago_cerrado_motivo: "envio_extra_vencido" };
      for (const tipo of ["compensacion_ofrecida", "compensacion_recordatorio"] as const) {
        const { texto } = correo(tipo, { compensaciones: [vencido], datos: { compensacion_id: "k1" } });
        expect(texto, tipo).toContain(
          "Te devolvemos lo que ya nos habías transferido para el cargo anterior del envío aparte de tus piezas en existencia, que venció sin completarse. El envío que volviste a pedir tiene un cargo nuevo, independiente de esta devolución.",
        );
        expect(texto, tipo).not.toContain("ya no se cobra");
      }
    });

    // B7-ter T1 (D-d): el saldo de una preventa que venció, transferido tarde, se devuelve con el pedido
    // vivo (un mixto que sigue con lo de existencia): no se puede decir «se canceló tu pedido».
    it("el saldo de una preventa vencida que llegó tarde dice que se canceló la preventa, no el pedido", () => {
      const tardio = { ...incompleta, causa: "pago_tardio", pago_concepto: "saldo" };
      for (const tipo of ["compensacion_ofrecida", "compensacion_recordatorio"] as const) {
        const { texto } = correo(tipo, { compensaciones: [tardio], datos: { compensacion_id: "k1" } });
        expect(texto, tipo).toContain("Tu pago del saldo llegó después de que se canceló tu preventa.");
        expect(texto, tipo).not.toContain("se canceló tu pedido");
      }
      const otro = { ...incompleta, causa: "pago_tardio", pago_concepto: "completo" };
      expect(correo("compensacion_ofrecida", { compensaciones: [otro], datos: { compensacion_id: "k1" } }).texto).toContain(
        "Tu pago llegó después de que se canceló tu pedido.",
      );
    });

    // B4-bis T15: «compensacion_ofrecida» de lo recibido (otra ronda incompleta ya cancelado) dice lo
    // mismo que «Mi pedido»: la advertencia solo si el pedido todavía se reactiva.
    it("la oferta de lo recibido advierte que elegir cierra la reactivación solo si el pedido se reactiva", () => {
      const ofrecida = (reactivable: boolean) =>
        correo("compensacion_ofrecida", {
          pedido: { ...cancelado, reactivable },
          compensaciones: [incompleta],
          datos: { compensacion_id: "k1" },
        }).texto;
      expect(ofrecida(true)).toContain(
        "Si todavía quieres tu pedido, no elijas: si eliges, ese dinero ya no cuenta para reactivarlo y tendrías que transferirnos el total.",
      );
      expect(ofrecida(false)).not.toContain("no elijas");
    });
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

  // B7-bis T4 (F7/6): no paga nada al confirmar; el último renglón dice lo mismo que el checkout
  // (docs/legal §4.5: con contra entrega, en lugar de «Hoy pagas», «Pagas al recibir, en efectivo»).
  it("el renglón del monto dice «Pagas al recibir, en efectivo», nunca «A pagar ahora»", () => {
    const { completo } = correo("pedido_recibido", {
      pedido: { ...base.pedido!, metodo_pago: "contra_entrega", punto_entrega: "Zócalo de Acapulco", es_mixto: false },
      pago: { ...base.pago!, tipo: "contra_entrega", monto: 300, vence_en: VENCE },
      renglones: [base.renglones[0]],
      preventa: null,
    });
    expect(completo).toContain(`Pagas al recibir, en efectivo: ${pesos(300)}`);
    expect(completo).not.toContain("A pagar ahora");
  });
});

// B7-ter T3 ([15]; F3/6): el saldo a favor cubre todo un pedido por transferencia (crear_pedido deja
// el pago en $0 y el pedido pagado solo): el correo no le pide transferir nada.
describe("pedido_recibido pagado con el saldo a favor", () => {
  it("«Pagado con tu saldo a favor.», sin CLABE ni «Tienes 48 horas…»", () => {
    const pedido = { ...base.pedido!, estado: "pagado", saldo_aplicado: base.pedido!.total, es_mixto: false };
    const { texto, completo } = correo("pedido_recibido", {
      pedido,
      pago: { ...base.pago!, monto: 0, estado: "aprobado", vence_en: null },
      renglones: [base.renglones[0]],
      preventa: null,
    });
    expect(texto).toContain(`Tu pedido ${pedido.numero} quedó registrado. Pagado con tu saldo a favor.`);
    expect(completo).toContain(`Saldo a favor aplicado: −${pesos(pedido.total)}`);
    expect(completo).toContain(`A pagar ahora: ${pesos(0)}`);
    for (const fuera of ["CLABE", "Paga ", "Tienes 48 horas", "Sube todos tus comprobantes", "Transfiere el monto exacto"])
      expect(completo).not.toContain(fuera);
  });
});

// B3-bis T23 (b): tras un rechazo por «monto incompleto», los recordatorios piden solo lo que
// falta (el faltante vigente, que el trabajador agrega al enviar) y los datos bancarios van por eso.
describe("recordatorios con dinero de menos (B3-bis T23)", () => {
  const saldo = { ...base.pago!, concepto: "saldo", monto: 500 };
  const preventa = { adelantado: 500, saldo: 500, minimo: 300, a_devolver: 500 };

  it("recordatorio_pago: «Recuerda transferir los $Y que faltan», CLABE por $Y y el resto antes del plazo", () => {
    const { asunto, texto, r } = correo("recordatorio_pago", { datos: { pago_id: "p1" }, faltante_vigente: 100 });
    expect(asunto).toBe("Recuerda subir tu comprobante · SK-01023");
    expect(texto).toContain(`Recuerda transferir los ${pesos(100)} que faltan.`);
    expect(texto).toContain(`Paga ${pesos(100)} a:`);
    expect(texto).not.toContain(pesos(r.pago!.monto));
    expect(texto).toContain(
      `Sube el comprobante del resto en «Mi pedido» antes del ${fechaHora(r.pago!.vence_en!)}. Si no lo recibimos a tiempo, cancelamos tu pedido`,
    );
  });

  it("recordatorio_pago sin faltante: igual que antes (el total)", () => {
    const { texto, r } = correo("recordatorio_pago", { datos: { pago_id: "p1" } });
    expect(texto).toContain(`Paga ${pesos(r.pago!.monto)} a:`);
    expect(texto).not.toContain("que faltan");
  });

  it("recordatorio_pago sin poder subir: sigue siendo «escríbenos», sin CLABE, aunque falte dinero", () => {
    const { completo, texto } = correo("recordatorio_pago", {
      datos: { pago_id: "p1", sin_subida: true },
      faltante_vigente: 100,
    });
    expect(texto).toContain("Ya no puedes subir comprobantes desde el sitio.");
    expect(completo).not.toContain("CLABE");
  });

  it("recordatorio_liquidar: transferir los $Y que faltan de tu saldo, CLABE por $Y", () => {
    const { texto, r } = correo("recordatorio_liquidar", { pago: saldo, preventa, faltante_vigente: 100 });
    expect(texto).toContain(`Te quedan 2 días para transferir los ${pesos(100)} que faltan de tu saldo (vence el`);
    expect(texto).toContain(`Paga ${pesos(100)} a:`);
    expect(texto).not.toContain(`Paga ${pesos(r.pago!.monto)} a:`);
  });

  it("recordatorio_liquidar sin faltante: tu saldo completo", () => {
    const { texto } = correo("recordatorio_liquidar", { pago: saldo, preventa });
    expect(texto).toContain(`Te quedan 2 días para pagar tu saldo de ${pesos(500)} (vence el`);
    expect(texto).toContain(`Paga ${pesos(500)} a:`);
  });

  it("gracia_liquidar: paga los $Y que faltan de tu saldo, CLABE por $Y", () => {
    const { texto } = correo("gracia_liquidar", { pago: saldo, preventa, faltante_vigente: 100 });
    expect(texto).toContain(`Paga los ${pesos(100)} que faltan de tu saldo o cancela y recupera lo que pagaste`);
    expect(texto).toContain(`Paga ${pesos(100)} a:`);
    expect(texto).not.toContain(`Paga ${pesos(500)}`);
  });

  it("gracia_liquidar sin faltante: tu saldo completo", () => {
    const { texto } = correo("gracia_liquidar", { pago: saldo, preventa });
    expect(texto).toContain(`Paga ${pesos(500)} o cancela y recupera lo que pagaste`);
    expect(texto).toContain(`Paga ${pesos(500)} a:`);
  });

  it("comprobante_rechazado de «monto incompleto»: el faltante del aviso manda sobre el vigente", () => {
    const { texto } = correo("comprobante_rechazado", {
      datos: { pago_id: "p1", motivo: MOTIVO, vence_en: VENCE, intentos_restantes: 3, faltante: 40 },
      faltante_vigente: 40,
    });
    expect(texto).toContain(`faltan ${pesos(40)}. Sube el comprobante del resto`);
    expect(texto).not.toContain("No pudimos aceptar");
  });
});

// B7 T8 (Preventas 9): el correo de confirmación de una preventa es parte del contrato (T&C 3.8):
// dice el anticipo que paga hoy (la casilla 2 del checkout: «hoy pago {$anticipo}»), el saldo que
// pagará cuando llegue y la fecha estimada con el día desde el que se cuentan los 90 días.
describe("pedido_recibido de una preventa (B7 T8)", () => {
  const LLEGA = "2027-02-28";
  const preventa = (precio: number, anticipo: number) => ({
    producto_nombre: "Figura en preventa", variante_desc: "Azul", cantidad: 1, precio_unitario: precio,
    es_preventa: true, anticipo_monto: anticipo, saldo_monto: precio - anticipo, anticipo_minimo: anticipo,
    detalles_empaque: null, llegada_prometida: LLEGA, cancelado_en: null, cancelacion_causa: null,
  });

  it("solo preventa: anticipo, saldo, fecha y lo que se paga hoy (anticipo + envío)", () => {
    const { texto, completo } = correo("pedido_recibido", {
      pedido: { ...base.pedido!, es_mixto: false, subtotal: 1000, envio: 200, total: 1200 },
      pago: { ...base.pago!, concepto: "anticipo", monto: 700, vence_en: VENCE },
      renglones: [preventa(1000, 500)],
      preventa: { adelantado: 500, saldo: 500, minimo: 500, a_devolver: 700 },
    });
    expect(texto).toContain(
      `Tu preventa: hoy pagas el anticipo de ${pesos(500)} y, cuando llegue, pagarás tu saldo de ${pesos(500)}. Apartamos tu pieza al verificar tu anticipo.`,
    );
    expect(texto).toContain(`Fecha estimada: ${mesAnio(LLEGA)} (contamos los 90 días desde el ${dia(LLEGA)}).`);
    expect(texto).toContain(`Paga ${pesos(700)} a:`);
    expect(completo).toContain(`A pagar ahora: ${pesos(700)}`);
    expect(completo).toContain(`Figura en preventa · Azul · Preventa: ${pesos(1000)}`);
  });

  // Revisión de T8: con «Pagar completo» (control-anticipo) no queda saldo; no se le dice «pagarás tu
  // saldo de $0.00». La ficha (docs/legal §3.1): «Si la pagas completa, te la enviamos en cuanto llegue.»
  it("pagada completa: lo que paga hoy y que se la enviamos en cuanto llegue, sin «saldo de $0.00»", () => {
    const { texto, completo } = correo("pedido_recibido", {
      pedido: { ...base.pedido!, es_mixto: false, subtotal: 1000, envio: 200, total: 1200 },
      pago: { ...base.pago!, concepto: "anticipo", monto: 1200, vence_en: VENCE },
      renglones: [{ ...preventa(1000, 1000), saldo_monto: 0 }],
      preventa: { adelantado: 1000, saldo: 0, minimo: 500, a_devolver: 1200 },
    });
    expect(texto).toContain(
      `Tu preventa: hoy la pagas completa (${pesos(1000)}) y te la enviamos en cuanto llegue. Apartamos tu pieza al verificar tu pago.`,
    );
    expect(texto).not.toContain("saldo de");
    expect(texto).not.toContain(pesos(0));
    expect(texto).toContain(`Fecha estimada: ${mesAnio(LLEGA)} (contamos los 90 días desde el ${dia(LLEGA)}).`);
    expect(completo).toContain(`A pagar ahora: ${pesos(1200)}`);
  });

  it("mixto: el anticipo es solo el de las preventas; lo de existencia va completo en lo de hoy", () => {
    const { texto, completo } = correo("pedido_recibido", {
      pedido: { ...base.pedido!, es_mixto: true, subtotal: 1300, envio: 200, total: 1500 },
      pago: { ...base.pago!, concepto: "anticipo", monto: 1000, vence_en: VENCE },
      renglones: [base.renglones[0], preventa(1000, 500)],
      preventa: { adelantado: 500, saldo: 500, minimo: 500, a_devolver: 500 },
    });
    expect(texto).toContain(`hoy pagas el anticipo de ${pesos(500)} y, cuando llegue, pagarás tu saldo de ${pesos(500)}.`);
    expect(texto).toContain(`Fecha estimada: ${mesAnio(LLEGA)}`);
    expect(texto).toContain(`aprox. ${mesAnio(LLEGA)}`);
    expect(completo).toContain(`A pagar ahora: ${pesos(1000)}`);
  });
});

// P5·T3 (diseño 13.3, «Cómo lleva cada correo al chat»; contrato 1.1): «Escribir un mensaje» va en las
// cinco ramas en las que lo único que le queda a la clienta es escribirnos, y en ninguna otra.
describe("botonChat «Escribir un mensaje» (0053, P5·T3)", () => {
  const boton = (tipo: Tipo, cambios: Partial<Render> = {}) =>
    PLANTILLAS[tipo](renderCompleto({ tipo, ...cambios }), SITIO).botonChat;
  const saldo = { ...base.pago!, concepto: "saldo" };
  const contraEntrega = { ...cancelado, metodo_pago: "contra_entrega" };
  const incompleta = { ...base.compensaciones[0], causa: "pago_incompleto", opciones: ["reembolso", "credito"] };

  it.each<[string, Tipo, Partial<Render>]>([
    ["recordatorio_pago con sin_subida", "recordatorio_pago", { datos: { pago_id: "p1", sin_subida: true } }],
    [
      "comprobante_rechazado, preventa_caida",
      "comprobante_rechazado",
      { pago: saldo, datos: { pago_id: "p1", motivo: MOTIVO, intentos_restantes: 2, preventa_caida: true } },
    ],
    [
      "comprobante_rechazado, tardío sin ventana",
      "comprobante_rechazado",
      { pedido: cancelado, datos: { pago_id: "p1", motivo: MOTIVO, intentos_restantes: 2 } },
    ],
    [
      "comprobante_rechazado, tardío sin poder subir",
      "comprobante_rechazado",
      { pedido: cancelado, datos: { pago_id: "p1", motivo: MOTIVO, intentos_restantes: 0, tardio: true, tardio_hasta: TARDIO } },
    ],
    [
      "comprobante_rechazado, saldo sin poder subir",
      "comprobante_rechazado",
      { pago: saldo, datos: { pago_id: "p1", motivo: MOTIVO, vence_en: VENCE, intentos_restantes: 0 } },
    ],
    [
      "comprobante_rechazado, sin poder subir",
      "comprobante_rechazado",
      { datos: { pago_id: "p1", motivo: MOTIVO, vence_en: VENCE, intentos_restantes: 0 } },
    ],
    [
      "plazo_extendido, plazo nuevo y sin_subida",
      "plazo_extendido",
      { datos: { pago_id: "p1", vence_en: VENCE, plazo_nuevo: true, sin_subida: true } },
    ],
    ["cancelado_plazo de contra entrega con tardío", "cancelado_plazo", { pedido: contraEntrega, datos: { tardio_hasta: TARDIO } }],
    [
      "cancelado_plazo sin intentos y sin lo recibido",
      "cancelado_plazo",
      { pedido: cancelado, datos: { tardio_hasta: TARDIO, rondas_rechazadas: 3, sin_intentos: true } },
    ],
  ])("lo lleva: %s", (_, tipo, cambios) => {
    expect(boton(tipo, cambios)).toBe("Escribir un mensaje");
  });

  it.each<[string, Tipo, Partial<Render>]>([
    [
      "comprobante_rechazado que pide otro",
      "comprobante_rechazado",
      { datos: { pago_id: "p1", motivo: MOTIVO, vence_en: VENCE, intentos_restantes: 2 } },
    ],
    [
      "comprobante_rechazado tardío que pide otro",
      "comprobante_rechazado",
      { pedido: cancelado, datos: { pago_id: "p1", motivo: MOTIVO, intentos_restantes: 2, tardio: true, tardio_hasta: TARDIO } },
    ],
    ["recordatorio_pago que pide el comprobante", "recordatorio_pago", { datos: { pago_id: "p1" } }],
    ["plazo_extendido, plazo nuevo sin sin_subida", "plazo_extendido", { datos: { pago_id: "p1", vence_en: VENCE, plazo_nuevo: true } }],
    [
      "plazo_extendido de contra entrega",
      "plazo_extendido",
      { pedido: { ...base.pedido!, metodo_pago: "contra_entrega" }, datos: { vence_en: VENCE } },
    ],
    ["plazo_extendido normal", "plazo_extendido", { datos: { vence_en: VENCE } }],
    ["cancelado_plazo de contra entrega sin tardío", "cancelado_plazo", { pedido: contraEntrega, datos: {} }],
    ["cancelado_plazo con intentos", "cancelado_plazo", { pedido: cancelado, datos: { tardio_hasta: TARDIO, rondas_rechazadas: 2 } }],
    ["cancelado_plazo sin tardío", "cancelado_plazo", { pedido: cancelado, datos: { rondas_rechazadas: 3, sin_intentos: true } }],
    [
      "cancelado_plazo sin intentos pero con lo recibido (lo primero es elegir en «Mi pedido»)",
      "cancelado_plazo",
      {
        pedido: cancelado,
        compensaciones: [incompleta],
        datos: { tardio_hasta: TARDIO, sin_intentos: true, compensacion_id: "k1", recibido: 350 },
      },
    ],
    [
      "pedido_recibido de contra entrega",
      "pedido_recibido",
      {
        pedido: { ...base.pedido!, metodo_pago: "contra_entrega", punto_entrega: "Zócalo de Acapulco", es_mixto: false },
        pago: { ...base.pago!, tipo: "contra_entrega", monto: 300, vence_en: VENCE },
        renglones: [base.renglones[0]],
        preventa: null,
      },
    ],
  ])("no lo lleva: %s", (_, tipo, cambios) => {
    expect(boton(tipo, cambios)).toBeUndefined();
  });

  it("ningún otro tipo de aviso lo lleva", () => {
    const CON_BOTON = new Set(["recordatorio_pago", "comprobante_rechazado", "plazo_extendido", "cancelado_plazo", "te_contestamos"]);
    const conBoton: string[] = [];
    for (const tipo of TIPOS_AVISO.filter((t) => !CON_BOTON.has(t))) {
      try {
        if (PLANTILLAS[tipo](renderCompleto({ tipo }), SITIO).botonChat !== undefined) conBoton.push(tipo);
      } catch (e) {
        // Los que piden datos propios que el render común no trae (como en la prueba de MAPA).
        if (!(e instanceof PlantillaIncompleta)) throw e;
      }
    }
    expect(conBoton).toEqual([]);
  });

  it("en el correo, el botón dice «Escribir un mensaje» y abre #mensajes del enlace privado", () => {
    const r = renderCompleto({ tipo: "recordatorio_pago", datos: { pago_id: "p1", sin_subida: true } });
    const enlace = `${SITIO}/p/skp_tokenDePrueba`;
    const { texto } = componer(PLANTILLAS.recordatorio_pago(r, SITIO), r, { enlace, sitio: SITIO, paraTienda: false });
    expect(texto).toContain(`Escribir un mensaje: ${enlace}#mensajes`);
    expect(texto).not.toContain("Ver mi pedido");
  });
});

// P5·T3 (diseño 13.3; decidido el 2026-12-29): sin la fecha, «antes de la fecha que ves en «Mi pedido»»,
// nunca «antes del la fecha…» (como `antesDel` de preventa.ts). Con la fecha, «antes del {fecha}» no cambia.
describe("sin la fecha: «antes de la fecha que ves en «Mi pedido»» (P5·T3)", () => {
  const sinFecha = { ...base.pago!, vence_en: null };

  it("tercer rechazo (recordatorio_pago con sin_subida) sin vence_en", () => {
    const { texto } = correo("recordatorio_pago", { pago: sinFecha, datos: { pago_id: "p1", sin_subida: true } });
    expect(texto).toContain(
      "Ya no puedes subir comprobantes desde el sitio. Escríbenos un mensaje antes de la fecha que ves en «Mi pedido»; si nos escribes a tiempo, tu pedido no se cancela hasta que lo resolvamos contigo.",
    );
    expect(texto).not.toContain("antes del la fecha");
  });

  it("plazo_extendido con plazo nuevo y sin_subida, sin vence_en", () => {
    const { texto } = correo("plazo_extendido", {
      pago: sinFecha,
      datos: { pago_id: "p1", plazo_nuevo: true, sin_subida: true },
    });
    expect(texto).toContain(
      "Ya no puedes subir comprobantes desde el sitio: escríbenos un mensaje con una captura de tu comprobante antes de la fecha que ves en «Mi pedido».",
    );
    expect(texto).not.toContain("antes del la fecha");
  });

  // Pedido de `base` en «pendiente_pago» (no cancelado), sin `tardio`, sin `preventa_caida`, sin `sin_subida`
  // y con intentos: la rama de «Sube otro» y la de `subeElResto`, no la tardía.
  it("comprobante_rechazado sin vence y sin faltante: «Sube otro antes de la fecha que ves en «Mi pedido».»", () => {
    const { texto } = correo("comprobante_rechazado", {
      pago: sinFecha,
      datos: { pago_id: "p1", motivo: MOTIVO, intentos_restantes: 2 },
    });
    expect(texto).toContain("Sube otro antes de la fecha que ves en «Mi pedido».");
    expect(texto).not.toContain("antes del la fecha");
  });

  it("comprobante_rechazado sin vence y con faltante: «Sube el comprobante del resto antes de la fecha que ves en «Mi pedido».»", () => {
    const { texto } = correo("comprobante_rechazado", {
      pago: sinFecha,
      datos: { pago_id: "p1", motivo: MOTIVO, intentos_restantes: 3, faltante: 100 },
    });
    expect(texto).toContain("Sube el comprobante del resto antes de la fecha que ves en «Mi pedido».");
    expect(texto).not.toContain("antes del la fecha");
  });
});
