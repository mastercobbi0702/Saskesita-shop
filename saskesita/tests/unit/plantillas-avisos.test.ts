/**
 * Fase 3f · plantillas de avisos (§12 unit «plantillas-avisos»): una por tipo,
 * escapan el HTML, el enlace va en el botón y nunca en el asunto, y
 * pedido_recibido exige proveedor y versión de términos.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { componer, fechaHora, PlantillaIncompleta, type Contenido, type Contexto, type Render } from "@/lib/avisos/plantillas/componer";
import { pesos } from "@/lib/formato";
import { ETIQUETA_CANCELACION_PANEL, ETIQUETA_CANCELACION_PREVENTA } from "@/lib/avisos/cancelacion-panel";
import { PLANTILLAS, TIPOS_AVISO } from "@/lib/avisos/plantillas";
import { conFaltante } from "@/lib/avisos/faltante";
import { conSinPena } from "@/lib/avisos/sin-pena";
import { renderCompleto } from "../fixtures/render-aviso";

const SITIO = "https://saskesitashop.com.mx";
const ENLACE = `${SITIO}/p/skp_tokenDePrueba`;
const esTienda = (t: string) => t.startsWith("tienda_") || t === "prueba";

// Los 50 tipos de §3.6 del mapa de la fase 3, más avisame_disponible (fase 4).
const MAPA = [
  "pedido_recibido", "recordatorio_pago", "comprobante_recibido", "comprobante_tardio_recibido",
  "comprobante_rechazado", "pago_de_mas", "plazo_extendido", "entregado_contra_entrega", "cancelado_plazo",
  "apartado", "pago_verificado", "preventa_liquidada", "pago_recibido_contra_entrega", "pedido_reactivado",
  "preparando", "enviado", "guia_actualizada", "en_camino", "entregado", "cancelado",
  "enlace_pedido", "acceso_recuperado", "enlaces_revocados", "correo_corregido",
  "preventa_llego", "preventa_llego_pagada", "preventa_vencida", "preventa_vencida_envio",
  "envio_extra_pendiente", "existencia_enviada", "compensacion_ofrecida",
  "cancelaste_tu_compra", "devolucion_solicitada", "devolucion_recibida",
  // B4 T6 (C/H3): el correo al rechazar una devolución o una reclamación.
  "devolucion_rechazada",
  // B4-bis T18 (T&C 7.3): la pieza que se repone por una reclamación.
  "reposicion_enviada",
  "reembolso_registrado", "reembolso_transferido", "reembolso_devuelto", "credito_emitido",
  "compensacion_recordatorio", "recordatorio_liquidar", "gracia_liquidar", "mixto_atrasado", "saldo_por_vencer",
  "tienda_pedido_nuevo", "tienda_comprobante", "tienda_pago_tardio", "tienda_reembolso_por_transferir",
  "tienda_cancelacion_clienta", "tienda_resumen", "prueba",
  "avisame_disponible",
  // Fase 5
  "preventa_nueva_fecha",
  // Parte 2 (0052): los datos de entrega corregidos desde el panel.
  "envio_corregido",
  // Chat (0053): los dos correos de los mensajes.
  "tienda_mensaje_nuevo", "te_contestamos",
];

describe("plantillas de avisos", () => {
  it("hay exactamente una plantilla por cada tipo de §3.6", () => {
    expect([...TIPOS_AVISO].sort()).toEqual([...MAPA].sort());
    expect(Object.keys(PLANTILLAS).sort()).toEqual([...MAPA].sort());
  });

  /** Los `datos` que su RPC siempre manda y que el fixture común no trae (su `motivo` es el de un comprobante). */
  const DATOS_DEL_TIPO: Record<string, Record<string, unknown>> = {
    devolucion_rechazada: { motivo: "incompleta" },
    reposicion_enviada: {
      piezas: [{ producto_nombre: "<script>alert(1)</script>", variante_desc: null, cantidad: 1 }],
      guia: "GUIA-<b>1</b>",
      paqueteria: "fedex",
    },
    // Chat (0053, P5·T2): la ruta del botón y un nombre con <script> para la prueba de escape.
    tienda_mensaje_nuevo: {
      nombre: "<script>alert(1)</script>",
      ruta: "/panel/mensajes/00000000-0000-4000-8000-0000000000c1",
    },
    te_contestamos: { nombre: "<script>alert(1)</script>", ruta: null },
  };

  /** Lo que agrega el trabajador al enviar y no congela la BD (Parte 2, 0052: entrega-corregida.ts). */
  const EXTRA_DEL_TIPO: Record<string, Partial<Render>> = {
    envio_corregido: {
      entrega_corregida: {
        nombre_destinatario: "Ana <b>Corregida</b>",
        calle: "<script>alert(1)</script>",
        ciudad: "Chilpancingo",
        estado: "Guerrero",
        cp: "39000",
        punto_entrega: null,
        telefono_final: "1234",
      },
    },
  };

  for (const tipo of MAPA) {
    it(`${tipo}: escapa, sin token en el asunto, con su botón y texto plano`, () => {
      const base = renderCompleto({ tipo });
      const r = { ...base, ...EXTRA_DEL_TIPO[tipo], datos: { ...base.datos, ...DATOS_DEL_TIPO[tipo] } };
      const tienda = esTienda(tipo);
      const correo = componer(PLANTILLAS[tipo as keyof typeof PLANTILLAS](r, SITIO), r, {
        enlace: tienda ? null : ENLACE,
        sitio: SITIO,
        paraTienda: tienda,
      });
      expect(correo.asunto.length).toBeGreaterThan(5);
      expect(correo.asunto).not.toContain("skp_");
      expect(correo.html).not.toContain("<script>alert(1)</script>");
      expect(correo.texto.length).toBeGreaterThan(20);
      expect(correo.texto).not.toMatch(/crédito/i);
      expect(correo.html).not.toMatch(/garantía|depósito/i);
      if (tienda) {
        expect(correo.html).not.toContain("skp_");
      } else {
        expect(correo.html).toContain(ENLACE);
        expect(correo.texto).toContain("Te vende Titular Ejemplo");
      }
    });
  }

  it("pedido_recibido lleva proveedor, versión de términos y «no emite factura»", () => {
    const r = renderCompleto();
    const { texto } = componer(PLANTILLAS.pedido_recibido(r, SITIO), r, { enlace: ENLACE, sitio: SITIO, paraTienda: false });
    expect(texto).toContain("Titular Ejemplo");
    expect(texto).toContain("Calle Ejemplo 1");
    expect(texto).toContain("versión 1.0");
    expect(texto).toContain(`${SITIO}/legal/terminos?v=1.0`);
    expect(texto).toContain("Por ahora la tienda no emite factura (CFDI).");
    expect(texto).toContain("Empaque: caja con esquina golpeada");
    expect(texto).toContain("Tienes 48 horas para enviarnos tu comprobante");
  });

  it("pedido_recibido se niega a salir sin proveedor o sin versión de términos", () => {
    const sinProveedor = renderCompleto({ proveedor: {} });
    expect(() => PLANTILLAS.pedido_recibido(sinProveedor, SITIO)).toThrow(PlantillaIncompleta);
    const base = renderCompleto();
    const sinVersion = renderCompleto({ pedido: { ...base.pedido!, version_terminos: null } });
    expect(() => PLANTILLAS.pedido_recibido(sinVersion, SITIO)).toThrow(PlantillaIncompleta);
  });

  it("la copia de la pena sigue la regla del pedido (cláusula 6.9 y sus variantes)", () => {
    const base = renderCompleto({ tipo: "preventa_llego" });
    const texto = (cambio: Partial<NonNullable<typeof base.pedido>>) =>
      PLANTILLAS.preventa_llego({ ...base, pedido: { ...base.pedido!, ...cambio } }, SITIO).parrafos.join(" ");
    expect(texto({ regla: "retener" })).toContain("pierdes lo que adelantaste ($100");
    expect(texto({ regla: "retener", pena_tope: "anticipo_minimo" })).toContain("pierdes el anticipo mínimo de $60");
    expect(texto({ regla: "saldo_a_favor" })).toContain("lo que pagaste queda como saldo a favor");
  });

  it("preventa_vencida sigue la regla que 3d aplicó (datos.regla), no solo la del pedido", () => {
    const base = renderCompleto({ tipo: "preventa_vencida" });
    const sinPena = { ...base, datos: { ...base.datos, regla: "saldo_a_favor" } };
    const texto = PLANTILLAS.preventa_vencida(sinPena, SITIO).parrafos.join(" ");
    expect(base.pedido!.regla).toBe("retener");
    expect(texto).toContain("ya está en tu saldo a favor");
    expect(texto).not.toContain("no se devuelve");
    // B7 T3 (revisión, M10): la invitada pudo comprar sin sesión aunque ya tuviera cuenta.
    const pendiente = {
      ...sinPena,
      compensaciones: [{ ...base.compensaciones[0], causa: "no_liquidado", estado: "credito_pendiente_cuenta" }],
    };
    expect(PLANTILLAS.preventa_vencida(pendiente, SITIO).parrafos.join(" ")).toContain(
      "Para usarlo, crea una cuenta o inicia sesión con el correo de este pedido y reclámalo en «Mi pedido».",
    );
  });

  it("preventa_vencida con lo que llegó del saldo incompleto: se le devuelve aparte de la pena (B4 T14)", () => {
    const base = renderCompleto({ tipo: "preventa_vencida" });
    const inc = { ...base.compensaciones[0], causa: "pago_incompleto", monto_base: 400, monto_de_pago: 400, monto_de_saldo: 0 };
    const texto = PLANTILLAS.preventa_vencida({ ...base, compensaciones: [inc] }, SITIO).parrafos.join(" ");
    expect(texto).toContain("no se devuelve");
    expect(texto).toContain("Ya nos habías transferido $400.00 de tu saldo: te los devolvemos; elige cómo en «Mi pedido».");
    expect(PLANTILLAS.preventa_vencida(base, SITIO).parrafos.join(" ")).not.toContain("de tu saldo: te los devolvemos");
  });

  // Revisión de T1 (borrador legal §3.6: «{$adelantado} y {$mínimo} se calculan solo con las preventas que
  // se cancelarían por no liquidarse … en el aviso 4 {producto} nombra solo esas»). En un mixto con otra
  // preventa ya pagada al 100 %, el correo nombraba las dos y sumaba lo adelantado de ambas ($1,100.00):
  // un monto de pena falso que no cuadraba con la caja de «Mi pedido» (solo B y $500.00).
  describe("preventa_vencida en un mixto con otra preventa pagada al 100 % (revisión de T1)", () => {
    const base = renderCompleto({ tipo: "preventa_vencida_envio" });
    const ren = (cambio: Partial<(typeof base.renglones)[number]>) => ({ ...base.renglones[1], ...cambio });
    const mixto = (pedido: Partial<NonNullable<typeof base.pedido>> = {}) => ({
      ...base,
      pedido: { ...base.pedido!, ...pedido },
      datos: { ...base.datos, regla: "retener" },
      renglones: [
        base.renglones[0],
        ren({ producto_nombre: "Figura A", precio_unitario: 600, anticipo_monto: 600, saldo_monto: 0, anticipo_minimo: null }),
        ren({
          producto_nombre: "Figura B", precio_unitario: 1000, anticipo_monto: 500, saldo_monto: 0, anticipo_minimo: 300,
          cancelado_en: "2026-12-04T06:00:00Z", cancelacion_causa: "no_liquidado",
        }),
      ],
      // Lo que arma el render para todos los avisos de la preventa: cuenta también la viva pagada.
      preventa: { adelantado: 1100, saldo: 0, minimo: 900, a_devolver: 1100 },
      compensaciones: [],
    });
    const texto = (r: ReturnType<typeof mixto>) => PLANTILLAS.preventa_vencida_envio(r, SITIO).parrafos.join(" ");

    it("nombra solo la que se cayó y la pena es solo su anticipo", () => {
      const t = texto(mixto());
      expect(t).toContain("Cancelamos tu preventa de Figura B porque");
      expect(t).toContain("lo que adelantaste ($500.00) no se devuelve.");
      expect(t).not.toContain("Figura A");
      expect(t).not.toContain("$1,100.00");
    });

    it("con el tope del anticipo mínimo, el mínimo es solo el de la que se cayó", () => {
      const t = texto(mixto({ pena_tope: "anticipo_minimo" }));
      expect(t).toContain("el anticipo mínimo de $300.00 no se devuelve.");
      expect(t).not.toContain("$900.00");
    });
  });

  it("preventa_vencida sin la fecha límite: «antes de tu fecha límite», nunca «antes del tu fecha límite»", () => {
    const base = renderCompleto({ tipo: "preventa_vencida" });
    const t = PLANTILLAS.preventa_vencida({ ...base, pago: null }, SITIO).parrafos.join(" ");
    expect(t).toContain("ni tu cancelación antes de tu fecha límite.");
    expect(t).toContain("Si ya habías transferido tu saldo antes de tu fecha límite y no subiste el comprobante");
    expect(t).not.toContain("del tu fecha límite");
  });

  it("D11 y D12: el reembolso por Mercado Pago no habla de CLABE y el pago tardío de MP va a Reembolsos", () => {
    const base = renderCompleto({ tipo: "reembolso_transferido" });
    const mp = { ...base, compensaciones: [{ ...base.compensaciones[0], medio_devolucion: "mercadopago", clabe_ultimos4: null }] };
    for (const tipo of ["reembolso_registrado", "reembolso_transferido"] as const) {
      const texto = PLANTILLAS[tipo](mp, SITIO).parrafos.join(" ");
      expect(texto, tipo).toContain("Mercado Pago");
      expect(texto, tipo).not.toContain("CLABE");
    }
    const tardio = renderCompleto({ tipo: "tienda_pago_tardio" });
    const deMp = PLANTILLAS.tienda_pago_tardio({ ...tardio, datos: { ...tardio.datos, mercadopago: true } }, SITIO);
    expect(deMp.ruta).toBe("/panel/reembolsos");
    expect(PLANTILLAS.tienda_pago_tardio(tardio, SITIO).ruta).toBe("/panel/validacion-pagos");
  });

  // B4-bis T15: al reactivar un pedido, aprobar_revision anula el reembolso de lo recibido que ya
  // estaba «por transferir» y avisa a la tienda (datos.anulado). Si el aviso de antes sale tarde, ya
  // con la compensación cancelada, dice lo mismo: nunca «Transferir».
  it("tienda_reembolso_por_transferir anulado: «No lo transfieras», sin CLABE ni plazo", () => {
    const base = renderCompleto({ tipo: "tienda_reembolso_por_transferir" });
    const k = { ...base.compensaciones[0], causa: "pago_incompleto", monto_de_pago: 350, monto_transferir: 350 };
    const anulado = PLANTILLAS.tienda_reembolso_por_transferir(
      { ...base, datos: { compensacion_id: "k1", anulado: true }, compensaciones: [{ ...k, estado: "cancelada" }] },
      SITIO,
    );
    expect(anulado.asunto).toBe("Reembolso anulado: no lo transfieras · SK-01023");
    expect(anulado.parrafos.join(" ")).toBe(
      "Se anuló el reembolso de $350.00 del pedido SK-01023: la clienta completó su pago y ese dinero pasó al pedido. No lo transfieras. Si ya lo transferiste, ese dinero se contó dos veces: revisa el pedido y habla con la clienta.",
    );
    expect(anulado.ruta).toBe(`/panel/pedidos/${base.pedido!.id}`);
    // B5 T7 (0049): también se anula al revertir la pena de una preventa (con la fecha del estado de
    // cuenta o con «plazo nuevo»): la clienta no completó su pago, ese dinero vuelve a su saldo.
    const revertida = PLANTILLAS.tienda_reembolso_por_transferir(
      {
        ...base,
        datos: { compensacion_id: "k1", anulado: true, pena_revertida: true },
        compensaciones: [{ ...k, estado: "cancelada" }],
      },
      SITIO,
    );
    expect(revertida.asunto).toBe(anulado.asunto);
    expect(revertida.parrafos.join(" ")).toBe(
      "Se anuló el reembolso de $350.00 del pedido SK-01023: se revirtió la pena de su preventa y ese dinero vuelve a contar para su saldo. No lo transfieras. Si ya lo transferiste, ese dinero se contó dos veces: revisa el pedido y habla con la clienta.",
    );
    const tarde = PLANTILLAS.tienda_reembolso_por_transferir(
      { ...base, datos: { compensacion_id: "k1" }, compensaciones: [{ ...k, estado: "cancelada" }] },
      SITIO,
    );
    expect(tarde.asunto).toBe(anulado.asunto);
    expect(tarde.parrafos.join(" ")).toContain("No lo transfieras.");
    expect(tarde.parrafos.join(" ")).not.toContain("Transferir");
    // Sin anular, como siempre.
    const normal = PLANTILLAS.tienda_reembolso_por_transferir(
      { ...base, compensaciones: [{ ...k, estado: "por_transferir" }] },
      SITIO,
    );
    expect(normal.asunto).toBe("Reembolso por transferir · SK-01023");
  });

  it("correo_corregido no lleva enlace a Mi pedido aunque haya pedido", () => {
    const r = renderCompleto({ tipo: "correo_corregido" });
    const correo = componer(PLANTILLAS.correo_corregido(r, SITIO), r, { enlace: null, sitio: SITIO, paraTienda: false });
    expect(correo.html).not.toContain("/p/skp_");
  });

  it("envio_corregido: la dirección nueva completa, del teléfono solo los últimos 4 dígitos y sin enlace a Mi pedido", () => {
    const r = renderCompleto({
      tipo: "envio_corregido",
      entrega_corregida: {
        nombre_destinatario: "Ana Corregida",
        calle: "Av. Nueva 22",
        ciudad: "Acapulco",
        estado: "Guerrero",
        cp: "39350",
        punto_entrega: "Galerías Diana",
        telefono_final: "1234",
      },
    });
    const correo = componer(PLANTILLAS.envio_corregido(r, SITIO), r, { enlace: null, sitio: SITIO, paraTienda: false });
    expect(correo.asunto).toBe(`Actualizamos los datos de entrega de tu pedido ${r.pedido!.numero}`);
    for (const t of [
      `Cambiamos los datos de entrega del pedido ${r.pedido!.numero}. Así quedaron:`,
      "Quién recibe: Ana Corregida",
      "Calle y número: Av. Nueva 22",
      "Ciudad: Acapulco",
      "Estado: Guerrero",
      "Código postal: 39350",
      "Punto de entrega: Galerías Diana",
      "Teléfono: termina en 1234",
      "Si tú no pediste este cambio, escríbenos por WhatsApp o desde Contacto.",
    ])
      expect(correo.texto, t).toContain(t);
    expect(correo.html).not.toContain("/p/skp_");
  });

  it("envio_corregido sin punto ni teléfono no los menciona; sin los datos corregidos no se arma", () => {
    const r = renderCompleto({
      tipo: "envio_corregido",
      entrega_corregida: {
        nombre_destinatario: "Ana Corregida",
        calle: "Av. Nueva 22",
        ciudad: "Chilpancingo",
        estado: null,
        cp: "39000",
        punto_entrega: null,
        telefono_final: null,
      },
    });
    const correo = componer(PLANTILLAS.envio_corregido(r, SITIO), r, { enlace: null, sitio: SITIO, paraTienda: false });
    expect(correo.texto).not.toContain("Punto de entrega:");
    expect(correo.texto).not.toContain("Teléfono: termina en");
    expect(correo.texto).not.toContain("Estado:");
    expect(() => PLANTILLAS.envio_corregido(renderCompleto({ tipo: "envio_corregido" }), SITIO)).toThrow(
      PlantillaIncompleta,
    );
  });

  // H11 (3f, residual n.º 22): la revocación con lo de existencia ya enviado deja UN solo correo con las dos compensaciones.
  it("cancelaste_tu_compra con la revocación y el envío que ya no hace falta menciona las dos cantidades", () => {
    const base = renderCompleto({ tipo: "cancelaste_tu_compra" });
    const dos = {
      ...base,
      compensaciones: [
        { ...base.compensaciones[0], causa: "revocacion", monto_base: 100 },
        { ...base.compensaciones[0], causa: "envio_no_prestado", monto_base: 200 },
      ],
    };
    const texto = PLANTILLAS.cancelaste_tu_compra(dos, SITIO).parrafos.join(" ");
    expect(texto).toContain("$100.00 de lo que pagaste");
    expect(texto).toContain("$200.00 del envío que ya no hace falta");
    // Con una sola compensación el correo no habla del envío.
    const una = PLANTILLAS.cancelaste_tu_compra({ ...dos, compensaciones: [dos.compensaciones[0]] }, SITIO).parrafos.join(" ");
    expect(una).toContain("$100.00");
    expect(una).not.toContain("envío");
    // Sin compensaciones: no habías pagado nada.
    expect(PLANTILLAS.cancelaste_tu_compra({ ...base, compensaciones: [] }, SITIO).parrafos.join(" ")).toContain("No habías pagado nada");
  });

  // B6 T10 (1; T&C 8.7): con el paquete de la preventa en camino no se ofrece nada todavía (nace al registrar
  // que volvió): el correo no dice «No habías pagado nada», dice cuándo se le devuelve.
  it("cancelaste_tu_compra con el reembolso al volver el paquete dice cuándo se le devuelve, no «No habías pagado nada»", () => {
    const base = renderCompleto({ tipo: "cancelaste_tu_compra" });
    const r = { ...base, compensaciones: [], datos: { ...base.datos, reembolso_al_volver: true } };
    const texto = PLANTILLAS.cancelaste_tu_compra(r, SITIO).parrafos.join(" ");
    expect(texto).toContain(
      "Lo que pagaste por tu preventa y el envío te lo devolvemos cuando el paquete que ya te habíamos enviado regrese a la tienda, o cuando la paquetería nos confirme que no va a regresar. Entonces te escribimos para que elijas reembolso o saldo a favor.",
    );
    expect(texto).not.toContain("No habías pagado nada");
  });

  // B7 T0 (3): con el envío gratis (envio = 0) no hay envío que devolver (registrar_regreso_paquete solo
  // ofrece el envío si envio_costo > 0): el correo no lo promete.
  it("cancelaste_tu_compra con el reembolso al volver y el envío gratis no dice «y el envío»", () => {
    const base = renderCompleto({ tipo: "cancelaste_tu_compra" });
    const r = {
      ...base,
      pedido: { ...base.pedido!, envio: 0 },
      compensaciones: [],
      datos: { ...base.datos, reembolso_al_volver: true },
    };
    const texto = PLANTILLAS.cancelaste_tu_compra(r, SITIO).parrafos.join(" ");
    expect(texto).toContain(
      "Lo que pagaste por tu preventa te lo devolvemos cuando el paquete que ya te habíamos enviado regrese a la tienda, o cuando la paquetería nos confirme que no va a regresar. Entonces te escribimos para que elijas reembolso o saldo a favor.",
    );
    expect(texto).not.toContain("y el envío");
  });

  // H12 (3f, residual n.º 20): con lo de existencia ya enviado, el aviso no dice «te enviamos» como si fuera pendiente.
  it("preventa_vencida_envio con existencia_enviada = true dice que ya van en camino", () => {
    const base = renderCompleto({ tipo: "preventa_vencida_envio" });
    const con = (existencia_enviada?: boolean) =>
      PLANTILLAS.preventa_vencida_envio({ ...base, datos: { ...base.datos, existencia_enviada } }, SITIO).parrafos.join(" ");
    expect(con(true)).not.toContain("Te enviamos tus otras piezas");
    expect(con(true)).toContain("ya van en camino");
    expect(con(true)).toContain("654321");
    expect(con(false)).toContain("Te enviamos tus otras piezas");
    expect(con(undefined)).toContain("Te enviamos tus otras piezas");
    const sinGuia = PLANTILLAS.preventa_vencida_envio(
      { ...base, datos: { ...base.datos, existencia_enviada: true }, pedido: { ...base.pedido!, guia_existencia: null } },
      SITIO,
    ).parrafos.join(" ");
    expect(sinGuia).toContain("ya van en camino");
    expect(sinGuia).not.toContain("guía");
    // preventa_vencida no cambia.
    expect(PLANTILLAS.preventa_vencida({ ...base, datos: { ...base.datos, existencia_enviada: true } }, SITIO).parrafos.join(" ")).not.toContain("otras piezas");
  });

  // H14 (3e, residual 4b): solicitar_devolucion encola tienda_cancelacion_clienta con devolucion_id.
  it("tienda_cancelacion_clienta habla de devolución cuando trae la devolución y de cancelación cuando no", () => {
    const base = renderCompleto({ tipo: "tienda_cancelacion_clienta" });
    const dev = PLANTILLAS.tienda_cancelacion_clienta(base, SITIO);
    expect(dev.asunto).toContain("devolver");
    expect(dev.parrafos.join(" ")).toContain("pidió devolver piezas del pedido SK-01023");
    expect(dev.parrafos.join(" ")).toContain("antes del");
    expect(dev.ruta).toBe(`/panel/pedidos/${base.pedido!.id}`);
    const cancel = PLANTILLAS.tienda_cancelacion_clienta({ ...base, devolucion: null }, SITIO);
    expect(cancel.asunto).toContain("canceló");
    expect(cancel.parrafos.join(" ")).toContain("canceló el pedido SK-01023");
  });

  it("avisame_disponible: botón a la ficha, enlace de baja y nada de «Mi pedido»", () => {
    const base = renderCompleto({ tipo: "avisame_disponible", pedido: null });
    const r = { ...base, tienda: { ...base.tienda, whatsapp: null } };
    const correo = componer(PLANTILLAS.avisame_disponible(r, SITIO), r, {
      enlace: null,
      sitio: SITIO,
      paraTienda: false,
    });
    expect(correo.asunto).toBe("Volvió Figura <b>Rosa</b> a la tienda");
    expect(correo.html).toContain(`${SITIO}/producto/figura-rosa`);
    expect(correo.html).toContain("Ver la pieza");
    expect(correo.html).not.toContain("<b>Rosa</b>");
    expect(correo.texto).toContain(`${SITIO}/avisame/baja/00000000-0000-4000-8000-0000000000aa`);
    expect(correo.texto).not.toMatch(/Ver mi pedido|Recuperar mi pedido|Abrir mi cuenta/);
    const lugar = { ...r, datos: { ...r.datos, tipo_avisame: "preventa_lugar" } };
    expect(PLANTILLAS.avisame_disponible(lugar, SITIO).asunto).toBe(
      "Se liberó un lugar en la preventa de Figura <b>Rosa</b>",
    );
    expect(() => PLANTILLAS.avisame_disponible({ ...r, datos: {} }, SITIO)).toThrow(PlantillaIncompleta);
  });
});

// B3 T9 · A/H4 (T&C 5.5): en contra entrega «otra fecha» es para entregar, no para subir
// un comprobante; y si se le pasó el apartado, puede escribir dentro de los 7 días.
describe("B3 · plazo_extendido y cancelado_plazo de contra entrega (T&C 5.5)", () => {
  const VENCE = "2026-12-04T18:00:00Z";
  const TARDIO = "2026-12-11T18:00:00Z";
  const base = renderCompleto();
  const contraEntrega = (tipo: string, datos: Record<string, unknown>) =>
    renderCompleto({
      tipo,
      datos,
      pedido: { ...base.pedido!, metodo_pago: "contra_entrega", punto_entrega: "Zócalo de Acapulco", es_mixto: false },
      pago: { ...base.pago!, tipo: "contra_entrega", monto: 300 },
      renglones: [base.renglones[0]],
      preventa: null,
    });
  const textoCompleto = (tipo: "plazo_extendido" | "cancelado_plazo", r: ReturnType<typeof renderCompleto>) =>
    componer(PLANTILLAS[tipo](r, SITIO), r, { enlace: ENLACE, sitio: SITIO, paraTienda: false }).texto;

  it("plazo_extendido de contra entrega: «Te dimos otra fecha», el apartado y el punto, sin CLABE", () => {
    const r = contraEntrega("plazo_extendido", { pago_id: "p1", vence_en: VENCE });
    const c = PLANTILLAS.plazo_extendido(r, SITIO);
    expect(c.asunto).toBe("Te dimos otra fecha · SK-01023");
    expect(c.parrafos.join(" ")).toContain(
      `Tu pedido queda apartado hasta el ${fechaHora(VENCE)} · Punto: Zócalo de Acapulco. Te escribimos por WhatsApp para acordar la entrega.`,
    );
    expect(c.parrafos.join(" ")).not.toContain("comprobante");
    expect(textoCompleto("plazo_extendido", r)).not.toContain("CLABE");
  });

  it("plazo_extendido de transferencia no cambia", () => {
    const r = renderCompleto({ tipo: "plazo_extendido", datos: { pago_id: "p1", vence_en: VENCE } });
    const c = PLANTILLAS.plazo_extendido(r, SITIO);
    expect(c.asunto).toBe("Te dimos más tiempo para pagar · SK-01023");
    expect(c.parrafos.join(" ")).toContain(`Ahora puedes subir tu comprobante hasta el ${fechaHora(VENCE)}.`);
    expect(c.parrafos.join(" ")).toContain("CLABE");
  });

  it("cancelado_plazo de contra entrega: con tardio_hasta agrega «Si se te pasó, escríbenos…»", () => {
    const r = contraEntrega("cancelado_plazo", { tardio_hasta: TARDIO });
    const texto = PLANTILLAS.cancelado_plazo(r, SITIO).parrafos.join(" ");
    expect(texto).toContain(
      "Cancelamos tu pedido porque venció el apartado de 72 horas del pago contra entrega. Tus piezas vuelven a la venta.",
    );
    expect(texto).toContain(
      `Si se te pasó, escríbenos un mensaje antes del ${fechaHora(TARDIO)}: si las piezas siguen disponibles, coordinamos la entrega.`,
    );
    expect(texto).not.toMatch(/comprobante|transferiste/);
    expect(textoCompleto("cancelado_plazo", r)).not.toContain("CLABE");
    // Sin tardio_hasta no promete una fecha que no hay.
    const sin = PLANTILLAS.cancelado_plazo(contraEntrega("cancelado_plazo", {}), SITIO).parrafos.join(" ");
    expect(sin).not.toContain("Si se te pasó");
  });

  it("cancelado_plazo de transferencia no lleva la frase de contra entrega", () => {
    const r = renderCompleto({ tipo: "cancelado_plazo", datos: { tardio_hasta: TARDIO } });
    const texto = PLANTILLAS.cancelado_plazo(r, SITIO).parrafos.join(" ");
    expect(texto).toContain("no recibimos tu comprobante");
    expect(texto).not.toMatch(/Si se te pasó|coordinamos la entrega/);
  });
});

describe("fase 5 · preventa_nueva_fecha (docs/legal §3.7)", () => {
  it("dice la fecha nueva, que los 90 días siguen desde la promesa y que puede cancelar", () => {
    const base = renderCompleto({ tipo: "preventa_nueva_fecha" });
    // El producto del aviso es el del renglón de preventa (la promesa sale de ahí).
    const r = { ...base, datos: { ...base.datos, producto: "Peluche gigante" } };
    const texto = PLANTILLAS.preventa_nueva_fecha(r, SITIO).parrafos.join(" ");
    expect(texto).toContain("Nueva fecha estimada para tu Peluche gigante: mayo de 2027.");
    expect(texto).toContain("se siguen contando desde la fecha que viste al comprar (28 de febrero de 2027)");
    expect(texto).toContain("puedes cancelar en «Mi pedido» y te devolvemos el 100 %");
  });

  it("sin producto o sin fecha no se manda", () => {
    const r = renderCompleto({ tipo: "preventa_nueva_fecha", datos: {} });
    expect(() => PLANTILLAS.preventa_nueva_fecha(r, SITIO)).toThrow(PlantillaIncompleta);
  });
});

describe("B4 T3 · bonificación de la cláusula 9.4 al cancelar la tienda (C/H17, D9)", () => {
  // T&C 9.4, copiada del texto legal (R12): «al menos el 20 %», en dinero, LFPC 92 y 92 Ter.
  const LINEA_94 =
    "Además de las opciones anteriores, puedes pedir una bonificación de al menos el 20 % de lo que pagaste, en dinero, " +
    "conforme a los artículos 92 y 92 Ter de la Ley Federal de Protección al Consumidor. " +
    "Pídela por correo o por WhatsApp: te respondemos en 3 días hábiles y la resolvemos en un máximo de 15 días.";
  const oferta = (causa?: string) => {
    const base = renderCompleto({ tipo: "compensacion_ofrecida" });
    const r = {
      ...base,
      datos: { ...base.datos, ...(causa ? { causa_cancelacion: causa } : {}) },
      compensaciones: [{ ...base.compensaciones[0], causa: "cancelacion_con_pago", bono_pct: null }],
    };
    return PLANTILLAS.compensacion_ofrecida(r, SITIO).parrafos.join("\n");
  };

  for (const causa of ["danada_antes_envio", "error_inventario", "paquete_perdido"]) {
    it(`${causa}: incluye la línea de la bonificación (9.4) en lugar de la genérica`, () => {
      const texto = oferta(causa);
      expect(texto).toContain(LINEA_94);
      expect(texto).not.toContain("Además, conservas la bonificación");
    });
  }

  it("paquete_regreso (7.4: ella eligió cancelar) no la incluye", () => {
    const texto = oferta("paquete_regreso");
    expect(texto).not.toContain("al menos el 20 %");
    expect(texto).toContain("Además, conservas la bonificación y los derechos");
  });

  it("sin causa de cancelación (otras compensaciones) sigue la línea genérica", () => {
    const texto = oferta();
    expect(texto).not.toContain("al menos el 20 %");
    expect(texto).toContain("Además, conservas la bonificación y los derechos");
  });

  // El recordatorio de los 7 y 21 días (programar_recordatorios) solo lleva compensacion_id:
  // la causa sale de la etiqueta fija que cancelar_pedido_panel dejó en el pedido.
  const recordatorio = (pedido: { cancelado_origen: string; motivo_cancelacion: string }, causaComp = "cancelacion_con_pago") => {
    const base = renderCompleto({ tipo: "compensacion_recordatorio" });
    const r = {
      ...base,
      pedido: { ...base.pedido!, ...pedido },
      compensaciones: [{ ...base.compensaciones[0], causa: causaComp, bono_pct: null }],
    };
    return PLANTILLAS.compensacion_recordatorio(r, SITIO).parrafos.join("\n");
  };

  it("el recordatorio también la incluye, por la etiqueta fija del pedido cancelado desde el panel", () => {
    for (const [causa, etiqueta] of Object.entries(ETIQUETA_CANCELACION_PANEL)) {
      const texto = recordatorio({ cancelado_origen: "panel", motivo_cancelacion: etiqueta });
      if (causa === "paquete_regreso") expect(texto, causa).not.toContain("al menos el 20 %");
      else expect(texto, causa).toContain(LINEA_94);
    }
    // Otro origen, otra compensación o un motivo que no es etiqueta: la genérica.
    const error = ETIQUETA_CANCELACION_PANEL.error_inventario;
    expect(recordatorio({ cancelado_origen: "plazo", motivo_cancelacion: error })).not.toContain("al menos el 20 %");
    expect(recordatorio({ cancelado_origen: "panel", motivo_cancelacion: error }, "proveedor")).not.toContain(
      "al menos el 20 %",
    );
    expect(recordatorio({ cancelado_origen: "panel", motivo_cancelacion: "Otra cosa" })).not.toContain("al menos el 20 %");
  });

  it("las etiquetas son las mismas que fija la 0048 (cancelar_pedido_panel)", () => {
    const sql = readFileSync(join(process.cwd(), "supabase/migrations/0048_postventa_dinero.sql"), "utf8");
    for (const [causa, etiqueta] of Object.entries(ETIQUETA_CANCELACION_PANEL)) {
      expect(sql, causa).toContain(`when '${causa}'`);
      expect(sql, causa).toContain(`then '${etiqueta}'`);
    }
  });

  // Destino directo (la clienta ya eligió): no hay «opciones anteriores»; va la cláusula 3.3 de la
  // Política de devoluciones, copiada del texto legal (R12).
  const LINEA_33 =
    "Además puedes pedir una bonificación de al menos el 20 % de lo que pagaste, en dinero " +
    "(artículos 92 y 92 Ter de la Ley Federal de Protección al Consumidor). " +
    "Pídela por correo o por WhatsApp: te respondemos en 3 días hábiles y la resolvemos en un máximo de 15 días.";
  for (const tipo of ["reembolso_registrado", "credito_emitido"] as const) {
    it(`${tipo} con causa de 9.1 o 7.3 también dice cómo pedirla; con 7.4 o sin causa, no`, () => {
      const correo = (causa?: string) => {
        const base = renderCompleto({ tipo });
        const r = {
          ...base,
          datos: { ...base.datos, ...(causa ? { causa_cancelacion: causa } : {}) },
          compensaciones: [{ ...base.compensaciones[0], causa: "cancelacion_con_pago" }],
        };
        return PLANTILLAS[tipo](r, SITIO).parrafos.join("\n");
      };
      for (const causa of ["danada_antes_envio", "error_inventario", "paquete_perdido"]) {
        expect(correo(causa), causa).toContain(LINEA_33);
      }
      expect(correo("paquete_regreso")).not.toContain("al menos el 20 %");
      expect(correo()).not.toContain("al menos el 20 %");
    });
  }

  // B7-bis T1 (2): credito_emitido también sale a la invitada (la dueña registró su elección por
  // WhatsApp y quedó en credito_pendiente_cuenta). Dice lo mismo que el correo de la cancelación
  // (componer.ts) y «Mi pedido»: se reclama en «Mi pedido», con la cuenta o la sesión de ese correo.
  it("credito_emitido pendiente de cuenta: crear cuenta o iniciar sesión y reclamarlo en «Mi pedido», sin vigencia", () => {
    const base = renderCompleto({ tipo: "credito_emitido" });
    const texto = (estado: string) =>
      PLANTILLAS.credito_emitido(
        {
          ...base,
          compensaciones: [
            { ...base.compensaciones[0], estado, monto_credito: 440, saldo_expira_en: "2027-12-20" },
          ],
        },
        SITIO,
      ).parrafos.join("\n");
    const pendiente = texto("credito_pendiente_cuenta");
    expect(pendiente).toContain("Te dimos $440.00 de saldo a favor.");
    expect(pendiente).toContain(
      "Para usarlo, crea una cuenta o inicia sesión con el correo de este pedido y reclámalo en «Mi pedido».",
    );
    expect(pendiente).not.toContain("código que te enviamos");
    expect(pendiente).not.toContain("Vale hasta");
    expect(texto("credito_emitido")).toContain("Vale hasta el 20 de diciembre de 2027.");
  });

  // B7 T3 (revisión): a la invitada a la que la tienda le registró saldo a favor (destino credito sin
  // cuenta, credito_pendiente_cuenta) la cancelación es su único correo: su compensacion_ofrecida la
  // descarta la premisa (0047 §6) y credito_emitido sale hasta que lo reclama. Como en los otros
  // destinos, dice cómo pedir la bonificación (Política 3.3). El aviso «cancelado» no trae
  // causa_cancelacion: la causa sale de la etiqueta fija del pedido cancelado desde el panel.
  it("cancelado con el saldo a favor de una invitada también dice cómo pedirla; con 7.4, otro origen o con su propio correo, no", () => {
    const cancelado = (
      pedido: { cancelado_origen: string; motivo_cancelacion: string },
      estado = "credito_pendiente_cuenta",
      datos: Record<string, unknown> = {},
    ) => {
      const base = renderCompleto({ tipo: "cancelado" });
      const r = {
        ...base,
        datos: { ...base.datos, ...datos },
        pedido: { ...base.pedido!, ...pedido },
        saldos_devueltos: [],
        compensaciones: [
          { ...base.compensaciones[0], causa: "cancelacion_con_pago", estado, monto_base: 720, monto_credito: 720 },
        ],
      };
      return PLANTILLAS.cancelado(r, SITIO).parrafos;
    };
    for (const [causa, etiqueta] of Object.entries(ETIQUETA_CANCELACION_PANEL)) {
      const parrafos = cancelado({ cancelado_origen: "panel", motivo_cancelacion: etiqueta });
      if (causa === "paquete_regreso") expect(parrafos.join("\n"), causa).not.toContain("al menos el 20 %");
      else expect(parrafos.at(-1), causa).toBe(LINEA_33); // al final, tras «nunca te cuesta»
    }
    const error = ETIQUETA_CANCELACION_PANEL.error_inventario;
    // La causa en datos (como en credito_emitido) también cuenta.
    expect(
      cancelado({ cancelado_origen: "panel", motivo_cancelacion: "Otra cosa" }, undefined, {
        causa_cancelacion: "error_inventario",
      }),
    ).toContain(LINEA_33);
    expect(cancelado({ cancelado_origen: "panel", motivo_cancelacion: "Otra cosa" }).join("\n")).not.toContain(
      "al menos el 20 %",
    );
    expect(cancelado({ cancelado_origen: "plazo", motivo_cancelacion: error }).join("\n")).not.toContain("al menos el 20 %");
    // Con su propio correo no se repite: credito_emitido (3.3), compensacion_ofrecida (9.4) y
    // reembolso_registrado (3.3) ya la llevan.
    for (const estado of ["credito_emitido", "esperando_eleccion", "por_transferir"]) {
      expect(cancelado({ cancelado_origen: "panel", motivo_cancelacion: error }, estado).join("\n"), estado).not.toContain(
        "al menos el 20 %",
      );
    }
  });
});

describe("B4 T5 · devolucion_recibida con descuento por daño (C/H3; T&C 8.5)", () => {
  // T&C 8.5 («Si no estás de acuerdo, puedes acudir a Profeco.») con los teléfonos de 1.5, sin parafrasear (R12).
  const PROFECO =
    "Si no estás de acuerdo, puedes acudir a Profeco: Teléfono del Consumidor 55 5568 8722 o 800 468 8722.";
  const MOTIVO = "Rayón profundo en el frente";
  const recibida = (datos: Record<string, unknown>, cambios: Partial<ReturnType<typeof renderCompleto>> = {}) => {
    const base = renderCompleto({ tipo: "devolucion_recibida" });
    const r = {
      ...base,
      datos: { ...base.datos, ...datos },
      compensaciones: [{ ...base.compensaciones[0], causa: "revocacion", monto_base: 210, monto_de_pago: 210 }],
      ...cambios,
    };
    return componer(PLANTILLAS.devolucion_recibida(r, SITIO), r, { enlace: ENLACE, sitio: SITIO, paraTienda: false });
  };
  const conDescuento = { descuento_dano: 40, motivo_dano: MOTIVO, fotos: ["d/1.jpg"] };

  it("dice cuánto se descontó y por qué, que van las fotos, lo que se devuelve y la línea de Profeco", () => {
    const { texto } = recibida(conDescuento);
    expect(texto).toContain(`Descontamos $40.00 por daño: ${MOTIVO}.`);
    expect(texto).toContain("Te adjuntamos las fotos del daño.");
    expect(texto).toContain("Te devolvemos $210.00");
    // B4 T13 (C/H10): las opciones reales de la compensación, no una frase fija.
    expect(texto).toContain("• Reembolso por transferencia de $210.00");
    expect(texto).toContain("• Saldo a favor de $210.00, más 10 % extra sobre lo que pagaste por la pieza");
    expect(texto).toContain(PROFECO);
  });

  it("el motivo lo escribió el panel: se escapa en el HTML", () => {
    const { html } = recibida({ ...conDescuento, motivo_dano: "Rayón <b>profundo</b> en el frente" });
    expect(html).not.toContain("<b>profundo</b>");
    expect(html).toContain("&lt;b&gt;profundo&lt;/b&gt;");
  });

  it("si el descuento se llevó todo, no promete un reembolso", () => {
    const { texto } = recibida(conDescuento, { compensaciones: [] });
    expect(texto).not.toContain("Te devolvemos");
    expect(texto).toContain("no queda nada por devolverte");
    expect(texto).toContain(PROFECO);
  });

  it("con descuento y sin motivo no sale (se reintenta): no se descuenta sin explicar", () => {
    const base = renderCompleto({ tipo: "devolucion_recibida" });
    const r = { ...base, datos: { ...base.datos, descuento_dano: 40 } };
    expect(() => PLANTILLAS.devolucion_recibida(r, SITIO)).toThrow(PlantillaIncompleta);
  });

  it("sin descuento queda como hoy (B4 T13: con las opciones reales de la compensación)", () => {
    expect(PLANTILLAS.devolucion_recibida(renderCompleto({ tipo: "devolucion_recibida" }), SITIO)).toEqual({
      asunto: "Recibimos tu devolución · SK-01023",
      titulo: "Recibimos tu devolución",
      parrafos: [
        "Te devolvemos $100.00 de lo que pagaste.",
        "Elige en «Mi pedido» una de estas opciones:",
        "• Reembolso por transferencia de $100.00",
        "• Saldo a favor de $100.00, más 10 % extra sobre lo que pagaste por la pieza",
        "Hacemos el reembolso a más tardar 5 días hábiles después de que confirmes tu cuenta.",
      ],
    });
    const { texto } = recibida({});
    expect(texto).not.toContain("Profeco: Teléfono");
    expect(texto).not.toContain("Descontamos");
  });
});

describe("B4 T6 · devolucion_rechazada: el motivo, el regreso sin costo y Profeco (C/H3; T&C 8.4, D2, D3)", () => {
  const PROFECO =
    "Si no estás de acuerdo, puedes acudir a Profeco: Teléfono del Consumidor 55 5568 8722 o 800 468 8722.";
  const REGRESO = "Te escribimos para regresarte tus piezas sin costo para ti.";
  const rechazada = (datos: Record<string, unknown>) => {
    const base = renderCompleto({ tipo: "devolucion_rechazada" });
    const r = { ...base, datos: { devolucion_id: "d1", ...datos } };
    return componer(PLANTILLAS.devolucion_rechazada(r, SITIO), r, { enlace: ENLACE, sitio: SITIO, paraTienda: false });
  };

  it("incompleta: dice por qué, que le regresamos sus piezas sin costo y la línea de Profeco", () => {
    const { asunto, texto } = rechazada({ motivo: "incompleta" });
    expect(asunto).toBe("No pudimos aceptar tu devolución · SK-01023");
    expect(texto).toContain("No pudimos aceptar tu devolución porque las piezas llegaron incompletas.");
    expect(texto).toContain(REGRESO);
    expect(texto).toContain(PROFECO);
    expect(texto).not.toMatch(/a tu costo/i);
  });

  it("sin_empaque: «…llegaron sin su empaque original»", () => {
    const { texto } = rechazada({ motivo: "sin_empaque" });
    expect(texto).toContain("No pudimos aceptar tu devolución porque las piezas llegaron sin su empaque original.");
    expect(texto).toContain(REGRESO);
    expect(texto).toContain(PROFECO);
    expect(texto).not.toMatch(/a tu costo/i);
  });

  it("no_procede (reclamación): la explicación de la tienda, escapada, y Profeco", () => {
    const { asunto, texto, html } = rechazada({
      motivo: "no_procede",
      explicacion: "El rayón <b>no</b> viene de fábrica.",
    });
    expect(asunto).toBe("Revisamos tu reclamación · SK-01023");
    expect(texto).toContain("Tu reclamación no procede: El rayón <b>no</b> viene de fábrica.");
    expect(texto).toContain("Si ya nos mandaste tus piezas, te escribimos para regresártelas sin costo para ti.");
    expect(texto).toContain(PROFECO);
    expect(html).not.toContain("<b>no</b>");
    expect(texto).not.toMatch(/a tu costo/i);
  });

  it("no sale (se reintenta) sin un motivo conocido ni, en no_procede, sin la explicación", () => {
    const base = renderCompleto({ tipo: "devolucion_rechazada" });
    for (const datos of [{}, { motivo: "pieza_usada" }, { motivo: "no_procede" }, { motivo: "no_procede", explicacion: "  " }]) {
      expect(() => PLANTILLAS.devolucion_rechazada({ ...base, datos }, SITIO), JSON.stringify(datos)).toThrow(
        PlantillaIncompleta,
      );
    }
  });
});

describe("B4-bis T18 · reposicion_enviada: qué pieza va, la guía, el envío lo pagamos y la bonificación (T&C 7.3)", () => {
  const ENVIOS = "Los envíos de ese cambio los pagamos nosotros.";
  const BONIFICACION =
    "Además puedes pedir una bonificación de al menos el 20 % de lo que pagaste, en dinero " +
    "(artículos 92 y 92 Ter de la Ley Federal de Protección al Consumidor). " +
    "Pídela por correo o por WhatsApp: te respondemos en 3 días hábiles y la resolvemos en un máximo de 15 días.";
  const repuesta = (datos: Record<string, unknown>) => {
    const base = renderCompleto({ tipo: "reposicion_enviada" });
    const r = { ...base, datos: { devolucion_id: "d1", ...datos } };
    return componer(PLANTILLAS.reposicion_enviada(r, SITIO), r, { enlace: ENLACE, sitio: SITIO, paraTienda: false });
  };
  const PIEZAS = [
    { producto_nombre: "Collar Luna", variante_desc: "Dorado", cantidad: 1 },
    { producto_nombre: "Aretes Sol", cantidad: 2 },
  ];

  it("con guía: las piezas, la paquetería con su guía y rastreo, el envío a cargo de la tienda y la 9.4", () => {
    const { asunto, texto } = repuesta({ piezas: PIEZAS, guia: "7701234", paqueteria: "fedex" });
    expect(asunto).toBe("Te enviamos otra pieza · SK-01023");
    expect(texto).toContain("Por tu reclamación, te enviamos sin costo:");
    expect(texto).toContain("1 × Collar Luna · Dorado");
    expect(texto).toContain("2 × Aretes Sol");
    expect(texto).toContain("Va por FedEx con la guía 7701234.");
    expect(texto).toContain("https://www.fedex.com/fedextrack/?trknbr=7701234");
    expect(texto).toContain(ENVIOS);
    expect(texto).toContain(BONIFICACION);
    expect(texto).not.toMatch(/reembolso|crédito|a tu costo/i);
  });

  it("sin guía todavía: promete mandarla; la que llega después se anuncia como la guía", () => {
    const sin = repuesta({ piezas: PIEZAS });
    expect(sin.texto).toContain("Te mandamos la guía de rastreo en cuanto salga.");
    expect(sin.texto).not.toContain("Guía:");
    const despues = repuesta({ piezas: PIEZAS, guia: "EST-55", paqueteria: "estafeta", solo_guia: true });
    expect(despues.asunto).toBe("La guía de la pieza que te enviamos · SK-01023");
    expect(despues.texto).toContain("Ya salió la pieza que te enviamos por tu reclamación:");
    expect(despues.texto).toContain("Va por Estafeta con la guía EST-55.");
    expect(despues.texto).toContain(ENVIOS);
    // Guía sin paquetería: solo la guía.
    expect(repuesta({ piezas: PIEZAS, guia: "X-123" }).texto).toContain("Su guía de rastreo es X-123.");
  });

  it("escapa lo que viene del pedido y no sale (se reintenta) sin piezas", () => {
    const { html } = repuesta({ piezas: [{ producto_nombre: "Pin <b>raro</b>", cantidad: 1 }], guia: "G<i>1</i>" });
    expect(html).not.toContain("<b>raro</b>");
    expect(html).not.toContain("<i>1</i>");
    const base = renderCompleto({ tipo: "reposicion_enviada" });
    for (const datos of [{}, { piezas: [] }, { piezas: [{ producto_nombre: "X", cantidad: 0 }] }]) {
      expect(() => PLANTILLAS.reposicion_enviada({ ...base, datos }, SITIO), JSON.stringify(datos)).toThrow(
        PlantillaIncompleta,
      );
    }
  });
});

// B4 T6 (revisión de T5): si la devolución no dejó nada por devolver, el correo no promete un reembolso.
describe("B4 T6 · devolucion_recibida sin compensación", () => {
  it("sin descuento ni compensación: «no queda nada por devolverte», sin «Te devolvemos»", () => {
    const base = renderCompleto({ tipo: "devolucion_recibida" });
    const r = { ...base, compensaciones: [] };
    const { texto } = componer(PLANTILLAS.devolucion_recibida(r, SITIO), r, { enlace: ENLACE, sitio: SITIO, paraTienda: false });
    expect(texto).toContain("No queda nada por devolverte de esas piezas.");
    expect(texto).not.toContain("Te devolvemos");
  });
});

// B4 T9 (C/H5; T&C 9.4, LFPC 92 y 92 Ter, D8): la bonificación es un pago aparte (0048 §5.3). Su
// oferta dice por qué se da (el supuesto viaja en `datos.supuesto`), que no se descuenta de lo que se
// devuelve, que va en dinero y que el saldo a favor es solo si ella lo elige. No repite la línea de la
// LFPC («conservas la bonificación») ni la de 9.4 («puedes pedir una bonificación»): ya la tiene.
describe("B4 T9 · compensacion_ofrecida de una bonificación (C/H5; T&C 9.4, D8)", () => {
  const LEY = "(artículos 92 y 92 Ter de la Ley Federal de Protección al Consumidor)";
  const bonificacion = (
    tipo: "compensacion_ofrecida" | "compensacion_recordatorio",
    supuesto?: string,
    opciones = ["reembolso", "credito"],
  ) => {
    const base = renderCompleto({ tipo });
    const r = {
      ...base,
      datos: supuesto ? { ...base.datos, supuesto } : base.datos,
      compensaciones: [
        {
          ...base.compensaciones[0],
          causa: "bonificacion",
          monto_base: 140,
          monto_de_pago: 140,
          monto_de_saldo: 0,
          bono_pct: null,
          opciones,
        },
      ],
    };
    const c = PLANTILLAS[tipo](r, SITIO);
    return { ...c, texto: c.parrafos.join("\n") };
  };

  it.each([
    ["entrega_tardia", "porque no te entregamos tu pieza en el plazo que te ofrecimos"],
    ["cancelacion_tienda", "porque cancelamos tu compra"],
    ["paqueteria", "porque tu paquete se perdió o llegó dañado"],
    ["defecto", "porque tu pieza llegó con un defecto, incompleta o distinta"],
  ])("%s: «una bonificación de $… porque …», con la ley", (supuesto, porque) => {
    const { texto } = bonificacion("compensacion_ofrecida", supuesto);
    expect(texto).toContain(`Te damos una bonificación de $140.00 ${porque} ${LEY}.`);
  });

  it("es aparte de lo que se devuelve, va en dinero y el saldo a favor solo si ella lo elige", () => {
    const c = bonificacion("compensacion_ofrecida", "entrega_tardia");
    expect(c.asunto).toBe("Elige cómo recibir tu bonificación · SK-01023");
    expect(c.titulo).toBe("Elige cómo recibir tu bonificación");
    expect(c.texto).toContain("Es aparte de cualquier reembolso: no se descuenta de lo que te devolvemos.");
    expect(c.texto).toContain("Te la pagamos en dinero; solo te la damos como saldo a favor si tú lo eliges.");
    // Transferencia primero; el saldo a favor, como la otra opción (sin el 10 % extra de una preventa).
    const transferencia = c.parrafos.indexOf("• Transferencia de $140.00 a tu cuenta bancaria");
    const saldo = c.parrafos.indexOf("• Saldo a favor de $140.00");
    expect(transferencia).toBeGreaterThan(-1);
    expect(saldo).toBeGreaterThan(transferencia);
    expect(c.texto).not.toContain("Reembolso por transferencia");
    expect(c.texto).toContain(
      "Por seguridad, para la transferencia te enviamos un código a este correo. Te la transferimos a más tardar 5 días hábiles después de que confirmes tu cuenta.",
    );
  });

  it("no repite la línea de la LFPC ni la de 9.4 («puedes pedir una bonificación»)", () => {
    const { texto } = bonificacion("compensacion_ofrecida", "cancelacion_tienda");
    expect(texto).not.toContain("conservas la bonificación");
    expect(texto).not.toContain("puedes pedir una bonificación");
    expect(texto).not.toContain("Cancelamos tu pedido y ya habías pagado.");
  });

  it("contra entrega también ofrece el efectivo", () => {
    const { parrafos } = bonificacion("compensacion_ofrecida", "defecto", ["efectivo", "reembolso", "credito"]);
    expect(parrafos).toContain("• Efectivo de $140.00");
  });

  it("el recordatorio (solo trae compensacion_id) la nombra sin el supuesto", () => {
    const c = bonificacion("compensacion_recordatorio");
    expect(c.asunto).toBe("Todavía no eliges cómo recibir tu bonificación · SK-01023");
    expect(c.texto).toContain(`Te damos una bonificación de $140.00 ${LEY}.`);
    expect(c.texto).not.toContain("conservas la bonificación");
    // Un supuesto desconocido tampoco inventa un motivo.
    expect(bonificacion("compensacion_ofrecida", "otro").texto).toContain(`Te damos una bonificación de $140.00 ${LEY}.`);
  });

  it("las demás compensaciones siguen igual (la línea de la LFPC y «Reembolso por transferencia»)", () => {
    const base = renderCompleto({ tipo: "compensacion_ofrecida" });
    const c = PLANTILLAS.compensacion_ofrecida(base, SITIO);
    expect(c.asunto).toBe("Elige cómo recibir tu dinero · SK-01023");
    expect(c.parrafos.join("\n")).toContain("Reembolso por transferencia de $100.00");
    expect(c.parrafos.join("\n")).toContain("Además, conservas la bonificación y los derechos");
  });
});

describe("B4 T13 · los correos de cancelación dicen lo que se devolvió (C/H9, C/H10; T&C 8.3 y 8.6)", () => {
  type Tipo = "cancelaste_tu_compra" | "cancelado" | "devolucion_recibida";
  const comp = (cambios: Record<string, unknown> = {}) => ({
    ...renderCompleto().compensaciones[0],
    causa: "revocacion",
    monto_base: 100,
    monto_de_pago: 100,
    monto_de_saldo: 0,
    monto_credito: null,
    bono_pct: null,
    estado: "esperando_eleccion",
    opcion_elegida: null,
    ...cambios,
  });
  const correo = (tipo: Tipo, cambios: Partial<ReturnType<typeof renderCompleto>> = {}) => {
    const base = renderCompleto({ tipo });
    const r = { ...base, pedido: { ...base.pedido!, motivo_cancelacion: null }, ...cambios };
    return PLANTILLAS[tipo](r, SITIO).parrafos.join("\n");
  };

  it("cancelaste_tu_compra dice cuánto saldo a favor volvió y hasta cuándo vale (o que no caduca)", () => {
    const vence = correo("cancelaste_tu_compra", {
      compensaciones: [],
      saldos_devueltos: [{ monto: 250, expira_en: "2027-03-31" }],
    });
    expect(vence).toContain("Regresamos $250.00 a tu saldo a favor; vale hasta el 31 de marzo de 2027.");
    const sinFecha = correo("cancelaste_tu_compra", {
      compensaciones: [],
      saldos_devueltos: [{ monto: 250, expira_en: null }],
    });
    expect(sinFecha).toContain("Regresamos $250.00 a tu saldo a favor; no caduca.");
  });

  it("«No habías pagado nada» sale solo si no hay saldo devuelto ni compensación", () => {
    expect(correo("cancelaste_tu_compra", { compensaciones: [], saldos_devueltos: [] })).toContain(
      "No habías pagado nada",
    );
    expect(
      correo("cancelaste_tu_compra", { compensaciones: [], saldos_devueltos: [{ monto: 80, expira_en: null }] }),
    ).not.toContain("No habías pagado nada");
    expect(correo("cancelaste_tu_compra", { compensaciones: [comp()], saldos_devueltos: [] })).not.toContain(
      "No habías pagado nada",
    );
  });

  // C/H10 (Política 6.4): «si pagaste en efectivo contra entrega, te devolvemos en efectivo».
  for (const tipo of ["cancelaste_tu_compra", "devolucion_recibida", "cancelado"] as const) {
    it(`${tipo} lista las opciones reales de la compensación, también «en efectivo»`, () => {
      const t = correo(tipo, { compensaciones: [comp({ opciones: ["efectivo", "reembolso", "credito"] })] });
      expect(t).toContain("Te devolvemos $100.00");
      expect(t).toContain("• Reembolso en efectivo de $100.00");
      expect(t).toContain("• Reembolso por transferencia de $100.00");
      expect(t).toContain("• Saldo a favor de $100.00");
      // Ya no la frase fija que dejaba fuera el efectivo.
      expect(t).not.toContain("por transferencia o como saldo a favor");
    });
  }

  it("cancelaste_tu_compra nombra lo recibido de un pago incompleto y lo que se pagó de más (T14)", () => {
    const t = correo("cancelaste_tu_compra", {
      compensaciones: [
        comp(),
        comp({ causa: "pago_incompleto", monto_base: 300, monto_de_pago: 300 }),
        comp({ causa: "envio_no_prestado", monto_base: 200, monto_de_pago: 200 }),
      ],
    });
    expect(t).toContain(
      "Te devolvemos $100.00 de lo que pagaste, $300.00 de lo que ya nos habías transferido de un pago que quedó incompleto y $200.00 del envío que ya no hace falta.",
    );
    expect(t).toContain("Por $300.00 de lo que ya nos habías transferido de un pago que quedó incompleto, elige en «Mi pedido»:");
  });

  it("cancelado: el motivo fijo, el saldo devuelto y lo pagado; sin nada, no inventa opciones", () => {
    const motivo = ETIQUETA_CANCELACION_PANEL.error_inventario;
    const base = renderCompleto({ tipo: "cancelado" });
    const con = PLANTILLAS.cancelado(
      {
        ...base,
        pedido: { ...base.pedido!, motivo_cancelacion: motivo },
        saldos_devueltos: [{ monto: 40, expira_en: null }],
        compensaciones: [comp({ causa: "cancelacion_con_pago" })],
      },
      SITIO,
    ).parrafos.join("\n");
    expect(con).toContain(`Motivo: ${motivo}`);
    expect(con).toContain("Regresamos $40.00 a tu saldo a favor; no caduca.");
    expect(con).toContain("• Reembolso por transferencia de $100.00");
    expect(con).toContain("Una cancelación nuestra nunca te cuesta.");

    const sin = correo("cancelado", { compensaciones: [], saldos_devueltos: [] });
    expect(sin).not.toContain("• ");
    expect(sin).not.toContain("reembolso por transferencia o saldo a favor");
    // Por transferencia no sabemos si llegó dinero sin comprobante: T&C 8.3, sin parafrasear.
    expect(sin).toContain(
      "Si ya nos transferiste pero no habías subido tu comprobante, súbelo en «Mi pedido» o escríbenos, y te lo devolvemos.",
    );
    // Contra entrega sin compensación ni saldo: no pagó nada (T3 n.º 3: R = 0 no promete reembolso).
    const ce = PLANTILLAS.cancelado(
      { ...base, pedido: { ...base.pedido!, metodo_pago: "contra_entrega" }, compensaciones: [], saldos_devueltos: [] },
      SITIO,
    ).parrafos.join("\n");
    expect(ce).toContain("No habías pagado nada");
    expect(ce).not.toMatch(/reembolso/i);
  });

  it("cancelado con lo pagado ya resuelto: no vuelve a ofrecer opciones", () => {
    const t = correo("cancelado", {
      compensaciones: [
        comp({ causa: "cancelacion_con_pago", estado: "transferido", monto_transferir: 100 }),
        comp({ causa: "pago_incompleto", estado: "credito_emitido", monto_base: 50, monto_credito: 50 }),
      ],
    });
    expect(t).toContain("Ya te devolvimos $100.00 de lo que pagaste.");
    expect(t).not.toContain("• ");
  });

  it("devolucion_recibida con saldo repuesto lo dice, y sin compensación no dice «no queda nada»", () => {
    const t = correo("devolucion_recibida", {
      compensaciones: [],
      saldos_devueltos: [{ monto: 60, expira_en: "2027-03-31" }],
    });
    expect(t).toContain("Regresamos $60.00 a tu saldo a favor; vale hasta el 31 de marzo de 2027.");
    expect(t).not.toContain("No queda nada por devolverte");
  });

  it("paquete_perdido ya no dice «elegiste el reembolso» (D10: con ofrecer_eleccion ella elige después; R = 0 no paga)", () => {
    expect(ETIQUETA_CANCELACION_PANEL.paquete_perdido).not.toMatch(/reembolso/i);
  });

  it("las etiquetas de la preventa cancelada son las mismas que fija la 0048 (_cancelar_renglones_preventa)", () => {
    const sql = readFileSync(join(process.cwd(), "supabase/migrations/0048_postventa_dinero.sql"), "utf8");
    expect(Object.keys(ETIQUETA_CANCELACION_PREVENTA).sort()).toEqual(["proveedor", "retraso"]);
    for (const [causa, etiqueta] of Object.entries(ETIQUETA_CANCELACION_PREVENTA)) {
      expect(sql, causa).toMatch(new RegExp(`when '${causa}' +then '${etiqueta.replace(/[.]/g, "[.]")}'`));
    }
  });
});

// B4-bis T17: correos que decían algo falso o confuso.
describe("B4-bis T17 · correos de postventa que dicen lo que de verdad pasó", () => {
  const comp = (cambios: Record<string, unknown> = {}) => ({
    ...renderCompleto().compensaciones[0],
    causa: "revocacion",
    monto_base: 100,
    monto_de_pago: 100,
    monto_de_saldo: 0,
    monto_credito: null,
    bono_pct: null,
    estado: "esperando_eleccion",
    opcion_elegida: null,
    ...cambios,
  });

  // n.º 1 (T9): la bonificación no es un reembolso; su registro y su pago se nombran como bonificación.
  it("reembolso_registrado y reembolso_transferido de una bonificación usan su propio asunto y título", () => {
    const correo = (tipo: "reembolso_registrado" | "reembolso_transferido", medio: string) => {
      const base = renderCompleto({ tipo });
      return PLANTILLAS[tipo](
        { ...base, compensaciones: [comp({ causa: "bonificacion", estado: "por_transferir", medio_devolucion: medio })] },
        SITIO,
      );
    };
    expect(correo("reembolso_registrado", "transferencia")).toMatchObject({
      asunto: "Registramos la transferencia de tu bonificación · SK-01023",
      titulo: "Registramos la transferencia de tu bonificación",
    });
    expect(correo("reembolso_transferido", "transferencia")).toMatchObject({
      asunto: "Te transferimos tu bonificación · SK-01023",
      titulo: "Te transferimos tu bonificación",
    });
    // En efectivo no es una transferencia.
    expect(correo("reembolso_registrado", "efectivo")).toMatchObject({
      asunto: "Registramos la entrega de tu bonificación · SK-01023",
      titulo: "Registramos la entrega de tu bonificación",
    });
    expect(correo("reembolso_transferido", "efectivo")).toMatchObject({
      asunto: "Te entregamos tu bonificación · SK-01023",
      titulo: "Te entregamos tu bonificación",
    });
    // Por Mercado Pago (D12) tampoco es una transferencia: el cuerpo habla de la cuenta de Mercado Pago.
    expect(correo("reembolso_registrado", "mercadopago")).toMatchObject({
      asunto: "Registramos el envío de tu bonificación a Mercado Pago · SK-01023",
      titulo: "Registramos el envío de tu bonificación a Mercado Pago",
    });
    expect(correo("reembolso_transferido", "mercadopago")).toMatchObject({
      asunto: "Te enviamos tu bonificación a Mercado Pago · SK-01023",
      titulo: "Te enviamos tu bonificación a Mercado Pago",
    });
    for (const tipo of ["reembolso_registrado", "reembolso_transferido"] as const) {
      expect(JSON.stringify(correo(tipo, "mercadopago")), tipo).not.toMatch(/transfer/i);
      // B4-bis T18b (n.º 12): el cuerpo tampoco dice «Te devolveremos/devolvimos»: no es un reembolso.
      expect(JSON.stringify(correo(tipo, "mercadopago")), tipo).not.toMatch(/devolv/i);
    }
    const c0 = comp({ causa: "bonificacion", estado: "por_transferir", medio_devolucion: "mercadopago" });
    const montoBonif = pesos(Number(c0.monto_transferir ?? c0.monto_de_pago));
    expect(correo("reembolso_registrado", "mercadopago").parrafos[0]).toBe(
      `Te enviaremos tu bonificación de ${montoBonif} a la cuenta de Mercado Pago con la que pagaste.`,
    );
    expect(correo("reembolso_transferido", "mercadopago").parrafos[0]).toBe(
      `Te enviamos tu bonificación de ${montoBonif} a tu cuenta de Mercado Pago.`,
    );
    for (const tipo of ["reembolso_registrado", "reembolso_transferido"] as const) {
      expect(JSON.stringify(correo(tipo, "transferencia")), tipo).not.toMatch(/reembolso|devolvimos tu dinero/i);
    }
    // Lo demás sigue igual.
    expect(PLANTILLAS.reembolso_registrado(renderCompleto({ tipo: "reembolso_registrado" }), SITIO).asunto).toBe(
      "Registramos tu reembolso · SK-01023",
    );
    expect(PLANTILLAS.reembolso_transferido(renderCompleto({ tipo: "reembolso_transferido" }), SITIO).asunto).toBe(
      "Te devolvimos tu dinero · SK-01023",
    );
  });

  // n.º 2 (T13): «…y el proveedor no la surtió» no sale de T&C 6.11.
  it("la etiqueta del retraso es neutral: no dice que el proveedor no la surtió", () => {
    expect(ETIQUETA_CANCELACION_PREVENTA.retraso).toBe("Tu preventa se retrasó más de 90 días de la fecha estimada.");
    expect(ETIQUETA_CANCELACION_PREVENTA.retraso).not.toMatch(/surti/);
  });

  // n.º 3 (T13): lo ya devuelto dice también lo que volvió al saldo y hasta cuándo vale el saldo a favor.
  it("lineasDevolucion: lo transferido dice el saldo que volvió; el saldo a favor, su vigencia", () => {
    const t = (c: Record<string, unknown>) =>
      PLANTILLAS.cancelado(
        { ...renderCompleto({ tipo: "cancelado" }), saldos_devueltos: [], compensaciones: [comp({ causa: "cancelacion_con_pago", ...c })] },
        SITIO,
      ).parrafos.join("\n");
    expect(t({ estado: "transferido", monto_transferir: 100, monto_de_saldo: 50, monto_credito: 50 })).toContain(
      "Ya te devolvimos $100.00 de lo que pagaste (y $50.00 volvieron a tu saldo a favor).",
    );
    // Lo que volvió al saldo lo dice monto_credito (solo con cuenta, 0048 _aplicar_eleccion), no monto_de_saldo.
    expect(t({ estado: "transferido", monto_transferir: 100, monto_de_saldo: 50, monto_credito: null })).toContain(
      "Ya te devolvimos $100.00 de lo que pagaste.",
    );
    expect(t({ estado: "transferido", monto_transferir: 100, monto_de_saldo: 0 })).toContain(
      "Ya te devolvimos $100.00 de lo que pagaste.",
    );
    expect(t({ estado: "credito_emitido", monto_credito: 110, saldo_expira_en: "2027-11-28" })).toContain(
      "Ya te devolvimos $110.00 de lo que pagaste como saldo a favor; vale hasta el 28 de noviembre de 2027.",
    );
    expect(t({ estado: "credito_emitido", monto_credito: 110, saldo_expira_en: null })).toContain(
      "Ya te devolvimos $110.00 de lo que pagaste como saldo a favor; no caduca.",
    );
  });

  // B7 T3 (simulación): a la invitada a la que la tienda le registró saldo a favor (cancelar_pedido_panel,
  // destino credito) no le llega otro correo: su compensacion_ofrecida la descarta la premisa (0047 §6,
  // solo esperando_eleccion). El correo de la cancelación le dice cómo reclamarlo; «te escribimos aparte»
  // queda para el reembolso registrado, que sí tiene su correo (reembolso_registrado).
  it("lineasDevolucion: el saldo a favor sin cuenta dice cómo reclamarlo, no «te escribimos aparte»", () => {
    const t = (c: Record<string, unknown>) =>
      PLANTILLAS.cancelado(
        { ...renderCompleto({ tipo: "cancelado" }), saldos_devueltos: [], compensaciones: [comp({ causa: "cancelacion_con_pago", ...c })] },
        SITIO,
      ).parrafos.join("\n");
    const pendiente = t({ estado: "credito_pendiente_cuenta", monto_base: 720, monto_credito: 720 });
    // Revisión de T3: «como saldo a favor» junto al verbo (no «lo que pagaste con saldo a favor») y,
    // por M10, «o inicia sesión»: pudo comprar sin sesión aunque ya tuviera cuenta (como «Mi pedido»).
    expect(pendiente).toContain(
      "Te devolvemos como saldo a favor $720.00 de lo que pagaste. Para usarlo, crea una cuenta o inicia sesión con el correo de este pedido y reclámalo en «Mi pedido».",
    );
    expect(pendiente).not.toContain("te escribimos aparte");
    expect(t({ estado: "por_transferir", monto_base: 100, monto_transferir: 100 })).toContain(
      "Ya registramos cómo quieres recibir $100.00 de lo que pagaste; te escribimos aparte con los detalles.",
    );
  });

  // n.º 4 (T6): una explicación que ya termina en «?», «!» o «…» no lleva otro punto.
  it("no_procede y el motivo del daño no le agregan punto a «?», «!» ni «…»", () => {
    const rechazo = (explicacion: string) => {
      const base = renderCompleto({ tipo: "devolucion_rechazada" });
      return PLANTILLAS.devolucion_rechazada({ ...base, datos: { motivo: "no_procede", explicacion } }, SITIO).parrafos[0];
    };
    expect(rechazo("¿De verdad llegó así?")).toBe("Tu reclamación no procede: ¿De verdad llegó así?");
    expect(rechazo("Viene así de fábrica!")).toBe("Tu reclamación no procede: Viene así de fábrica!");
    expect(rechazo("Así viene de fábrica…")).toBe("Tu reclamación no procede: Así viene de fábrica…");
    expect(rechazo("Así viene de fábrica...")).toBe("Tu reclamación no procede: Así viene de fábrica...");
    expect(rechazo("Así viene de fábrica. ")).toBe("Tu reclamación no procede: Así viene de fábrica.");
    expect(rechazo("Así viene de fábrica")).toBe("Tu reclamación no procede: Así viene de fábrica.");
    const recibida = (motivo_dano: string) => {
      const base = renderCompleto({ tipo: "devolucion_recibida" });
      return PLANTILLAS.devolucion_recibida({ ...base, datos: { descuento_dano: 40, motivo_dano } }, SITIO).parrafos[0];
    };
    expect(recibida("¡Llegó rayada!")).toBe("Descontamos $40.00 por daño: ¡Llegó rayada!");
    expect(recibida("Rayón profundo.")).toBe("Descontamos $40.00 por daño: Rayón profundo.");
  });

  // n.º 6 (T9): el recordatorio de los 7 y 21 días solo trae compensacion_id; el motivo sale de la compensación.
  it("el recordatorio de una bonificación dice el motivo con el supuesto de la compensación", () => {
    const base = renderCompleto({ tipo: "compensacion_recordatorio" });
    const r = {
      ...base,
      datos: { compensacion_id: "c1" },
      compensaciones: [comp({ causa: "bonificacion", monto_base: 140, monto_de_pago: 140, bonificacion_supuesto: "defecto" })],
    };
    expect(PLANTILLAS.compensacion_recordatorio(r, SITIO).parrafos.join("\n")).toContain(
      "Te damos una bonificación de $140.00 porque tu pieza llegó con un defecto, incompleta o distinta (artículos 92 y 92 Ter de la Ley Federal de Protección al Consumidor).",
    );
  });
});

// B5 T8 (B/PV-06; T&C 6.9, viñeta «No aplicamos esta pena…», y aviso 4 «Siempre»): el correo del
// plazo nuevo que da la administradora (datos.plazo_nuevo de dar_plazo_nuevo_preventa, 0049) y la
// oferta de devolver todo lo adelantado cuando ya no hay pieza (datos.sin_pena).
describe("B5 T8 · plazo nuevo de una preventa y lo devuelto sin pena (T&C 6.9)", () => {
  const VENCE = "2026-12-26T05:59:59Z";
  const ANGLICISMOS = /\b(token|link|app|email|click|deadline|ok)\b/i;
  const saldo = (datos: Record<string, unknown>) =>
    renderCompleto({
      tipo: "plazo_extendido",
      datos,
      pedido: { ...renderCompleto().pedido!, estado: "preventa_anticipo", es_mixto: false },
      pago: { ...renderCompleto().pago!, concepto: "saldo", monto: 100, vence_en: VENCE },
    });
  const texto = (tipo: "plazo_extendido" | "compensacion_ofrecida", r: ReturnType<typeof renderCompleto>) =>
    componer(PLANTILLAS[tipo](r, SITIO), r, { enlace: ENLACE, sitio: SITIO, paraTienda: false }).texto;

  it("plazo_extendido con datos.plazo_nuevo: asunto, «no aplicamos la pena», la fecha y a dónde pagar", () => {
    const r = saldo({ pago_id: "p1", vence_en: VENCE, plazo_nuevo: true });
    const c = PLANTILLAS.plazo_extendido(r, SITIO);
    expect(c.asunto).toBe("Te damos un plazo nuevo para tu preventa · SK-01023");
    expect(c.titulo).toBe("Tienes un plazo nuevo");
    expect(c.parrafos).toEqual([
      "Como no pudiste pagar tu saldo o cancelar por una causa que no es tuya, no aplicamos la pena y te damos un plazo nuevo (cláusula 6.9).",
      `Ahora tienes hasta el ${fechaHora(VENCE)} para pagar tu saldo o cancelar; después tienes 3 días de gracia.`,
      "Paga $100.00 a: Titular Ejemplo · BBVA · CLABE 012180001234567890. Paga solo a esta cuenta: nunca te pediremos que pagues a otra.",
    ]);
    expect(c.parrafos.join(" ")).toContain("no aplicamos la pena");
    expect(texto("plazo_extendido", r)).not.toMatch(ANGLICISMOS);
  });

  it("plazo nuevo con dinero de menos: pide solo lo que falta (regla única, como «Mi pedido»)", () => {
    const r = { ...saldo({ pago_id: "p1", vence_en: VENCE, plazo_nuevo: true }), faltante_vigente: 40 };
    const t = PLANTILLAS.plazo_extendido(r, SITIO).parrafos.join(" ");
    expect(t).toContain(
      `Ahora tienes hasta el ${fechaHora(VENCE)} para pagar los $40.00 que faltan de tu saldo o cancelar; después tienes 3 días de gracia.`,
    );
    expect(t).toContain("Paga $40.00 a:");
    expect(t).not.toContain("$100.00");
  });

  // B5-bis T15 (2): con 3 rechazos u 8 comprobantes ya no puede subir (datos.sin_subida de
  // dar_plazo_nuevo_preventa): que nos mande su comprobante en un mensaje antes de la fecha nueva, como
  // el tercer rechazo. El monto sigue siendo lo que falta (regla única), no el saldo completo.
  it("plazo nuevo sin poder subir comprobantes: nos lo manda en un mensaje antes de la fecha nueva y paga solo lo que falta", () => {
    const r = { ...saldo({ pago_id: "p1", vence_en: VENCE, plazo_nuevo: true, sin_subida: true }), faltante_vigente: 40 };
    const c = PLANTILLAS.plazo_extendido(r, SITIO);
    expect(c.asunto).toBe("Te damos un plazo nuevo para tu preventa · SK-01023");
    expect(c.parrafos).toEqual([
      "Como no pudiste pagar tu saldo o cancelar por una causa que no es tuya, no aplicamos la pena y te damos un plazo nuevo (cláusula 6.9).",
      `Ahora tienes hasta el ${fechaHora(VENCE)} para pagar los $40.00 que faltan de tu saldo o cancelar; después tienes 3 días de gracia.`,
      "Paga $40.00 a: Titular Ejemplo · BBVA · CLABE 012180001234567890. Paga solo a esta cuenta: nunca te pediremos que pagues a otra.",
      `Ya no puedes subir comprobantes desde el sitio: escríbenos un mensaje con una captura de tu comprobante antes del ${fechaHora(VENCE)}.`,
    ]);
    expect(c.parrafos.join(" ")).not.toContain("$100.00");
    expect(texto("plazo_extendido", r)).not.toMatch(ANGLICISMOS);
    // Sin la marca (todavía puede subir) no dice nada de WhatsApp.
    const puede = PLANTILLAS.plazo_extendido(saldo({ pago_id: "p1", vence_en: VENCE, plazo_nuevo: true }), SITIO);
    expect(puede.parrafos.join(" ")).not.toContain("WhatsApp");
  });

  it("la bandera plazo_nuevo se evalúa antes que las ramas de B3 (contra entrega)", () => {
    const r = saldo({ pago_id: "p1", vence_en: VENCE, plazo_nuevo: true });
    const c = PLANTILLAS.plazo_extendido({ ...r, pedido: { ...r.pedido!, metodo_pago: "contra_entrega" } }, SITIO);
    expect(c.asunto).toBe("Te damos un plazo nuevo para tu preventa · SK-01023");
    expect(c.titulo).toBe("Tienes un plazo nuevo");
  });

  it("plazo_extendido sin la bandera: el texto de siempre (más tiempo para subir el comprobante)", () => {
    const r = saldo({ pago_id: "p1", vence_en: VENCE });
    const c = PLANTILLAS.plazo_extendido(r, SITIO);
    expect(c.asunto).toBe("Te dimos más tiempo para pagar · SK-01023");
    expect(c.titulo).toBe("Tienes más tiempo");
    expect(c.parrafos[0]).toBe(`Ahora puedes subir tu comprobante hasta el ${fechaHora(VENCE)}.`);
    expect(c.parrafos.join(" ")).not.toMatch(/pena|plazo nuevo/);
    // Regla única (B3-bis T23): con dinero de menos, los datos para pagar van por lo que falta.
    const falta = PLANTILLAS.plazo_extendido({ ...r, faltante_vigente: 40 }, SITIO).parrafos.join(" ");
    expect(falta).toContain("Paga $40.00 a:");
    expect(falta).not.toContain("$100.00");
  });

  it("el trabajador agrega lo que falta también a plazo_extendido (conFaltante)", async () => {
    const r = saldo({ pago_id: "p1", vence_en: VENCE, plazo_nuevo: true });
    const sb = {
      from: () => ({
        select: () => ({
          eq: async () => ({ data: [{ ronda: 1, estado_revision: "rechazado", faltante: 40 }], error: null }),
        }),
      }),
    };
    const conDato = await conFaltante(sb as never, r);
    expect(conDato.faltante_vigente).toBe(40);
  });

  const sinPena = (datos: Record<string, unknown>) => {
    const base = renderCompleto({ tipo: "compensacion_ofrecida" });
    return {
      ...base,
      datos,
      compensaciones: [{ ...base.compensaciones[0], causa: "no_liquidado", bono_pct: null, monto_base: 100 }],
    };
  };

  it("compensacion_ofrecida con datos.sin_pena: empieza con «No aplicamos la pena…» y no con la cancelación", () => {
    const r = sinPena({ compensacion_id: "c1", sin_pena: true });
    const c = PLANTILLAS.compensacion_ofrecida(r, SITIO);
    expect(c.parrafos[0]).toBe(
      "No aplicamos la pena de tu preventa (cláusula 6.9): te devolvemos todo lo que adelantaste por ella.",
    );
    expect(c.parrafos.join(" ")).not.toContain("Tu preventa se canceló porque no se liquidó a tiempo.");
    expect(c.parrafos.join("\n")).toContain("Reembolso por transferencia de $100.00");
    expect(texto("compensacion_ofrecida", r)).not.toMatch(ANGLICISMOS);
  });

  // B7-quater T1 ([3]; D-d): el saldo de una preventa caída llegó a tiempo y no había nada retenido que
  // devolver (regla «saldo a favor», o la pena ya se había quitado): aprobar_revision (0049) marca el aviso
  // con saldo_a_tiempo (y adelantado_en_saldo con «saldo a favor») en lugar de sin_pena.
  const A_TIEMPO_EN_SALDO = "Te devolvemos el saldo que nos transferiste; lo que adelantaste ya está en tu saldo a favor.";
  it("compensacion_ofrecida con datos.saldo_a_tiempo: solo el saldo; ni «sin pena» ni «no se liquidó a tiempo»", () => {
    const r = sinPena({ compensacion_id: "c1", saldo_a_tiempo: true, adelantado_en_saldo: true });
    const c = PLANTILLAS.compensacion_ofrecida(r, SITIO);
    expect(c.parrafos[0]).toBe(A_TIEMPO_EN_SALDO);
    expect(c.parrafos.join(" ")).not.toMatch(/No aplicamos la pena|no se liquidó a tiempo/);
    expect(texto("compensacion_ofrecida", r)).not.toMatch(ANGLICISMOS);
    // Sin adelantado_en_saldo (la pena ya se había quitado y lo adelantado se le ofreció aparte).
    expect(PLANTILLAS.compensacion_ofrecida(sinPena({ compensacion_id: "c1", saldo_a_tiempo: true }), SITIO).parrafos[0]).toBe(
      "Te devolvemos el saldo que nos transferiste.",
    );
  });

  it("compensacion_ofrecida de una preventa no liquidada sin la bandera: la causa de siempre", () => {
    const c = PLANTILLAS.compensacion_ofrecida(sinPena({ compensacion_id: "c1" }), SITIO);
    expect(c.parrafos[0]).toBe("Tu preventa se canceló porque no se liquidó a tiempo.");
  });

  // El recordatorio de los 7 y 21 días (programar_recordatorios, 0036) solo trae compensacion_id: el
  // trabajador toma la bandera del primer ofrecimiento (comp_of:<id>) para no contradecirlo.
  const avisosFalsos = (
    fila: { sin_pena: string | null; saldo_a_tiempo?: string | null; adelantado_en_saldo?: string | null } | null,
    error: { code: string } | null = null,
  ) => {
    const llamadas: unknown[][] = [];
    const sb = {
      from: (...a: unknown[]) => {
        llamadas.push(["from", ...a]);
        return {
          select: (...b: unknown[]) => {
            llamadas.push(["select", ...b]);
            return {
              eq: (...c: unknown[]) => {
                llamadas.push(["eq", ...c]);
                return { maybeSingle: async () => ({ data: fila, error }) };
              },
            };
          },
        };
      },
    };
    return { sb: sb as never, llamadas };
  };
  const recordatorio = (datos: Record<string, unknown>) => ({ ...sinPena(datos), tipo: "compensacion_recordatorio" });
  const SELECT_MARCAS =
    "sin_pena:datos->>sin_pena,saldo_a_tiempo:datos->>saldo_a_tiempo,adelantado_en_saldo:datos->>adelantado_en_saldo";

  it("compensacion_recordatorio del saldo que llegó a tiempo: el trabajador copia saldo_a_tiempo y adelantado_en_saldo (B7-quater T1)", async () => {
    const { sb, llamadas } = avisosFalsos({ sin_pena: null, saldo_a_tiempo: "true", adelantado_en_saldo: "true" });
    const r = await conSinPena(sb, recordatorio({ compensacion_id: "c1" }));
    expect(llamadas).toContainEqual(["select", SELECT_MARCAS]);
    expect(r.datos).toEqual({ compensacion_id: "c1", saldo_a_tiempo: true, adelantado_en_saldo: true });
    const c = PLANTILLAS.compensacion_recordatorio(r, SITIO);
    expect(c.parrafos[0]).toBe(A_TIEMPO_EN_SALDO);
    const soloSaldo = await conSinPena(
      avisosFalsos({ sin_pena: null, saldo_a_tiempo: "true", adelantado_en_saldo: null }).sb,
      recordatorio({ compensacion_id: "c1" }),
    );
    expect(soloSaldo.datos).toEqual({ compensacion_id: "c1", saldo_a_tiempo: true });
  });

  it("compensacion_recordatorio de lo devuelto sin pena: el trabajador lo marca y dice «No aplicamos la pena…»", async () => {
    const { sb, llamadas } = avisosFalsos({ sin_pena: "true" });
    const r = await conSinPena(sb, recordatorio({ compensacion_id: "c1" }));
    expect(llamadas).toEqual([
      ["from", "avisos"],
      ["select", SELECT_MARCAS],
      ["eq", "clave_idem", "comp_of:c1"],
    ]);
    expect(r.datos).toEqual({ compensacion_id: "c1", sin_pena: true });
    const c = PLANTILLAS.compensacion_recordatorio(r, SITIO);
    expect(c.asunto).toBe("Todavía no eliges cómo recibir tu dinero · SK-01023");
    expect(c.parrafos[0]).toBe(
      "No aplicamos la pena de tu preventa (cláusula 6.9): te devolvemos todo lo que adelantaste por ella.",
    );
    expect(c.parrafos.join(" ")).not.toContain("no se liquidó a tiempo");
  });

  it("el recordatorio de una pena de verdad, de otra causa u otro aviso: sin cambios", async () => {
    const sinMarca = avisosFalsos({ sin_pena: null });
    const r = recordatorio({ compensacion_id: "c1" });
    expect(await conSinPena(sinMarca.sb, r)).toBe(r);
    expect(await conSinPena(avisosFalsos(null).sb, r)).toBe(r);
    expect(PLANTILLAS.compensacion_recordatorio(r, SITIO).parrafos[0]).toBe(
      "Tu preventa se canceló porque no se liquidó a tiempo.",
    );
    // Sin leer la BD: otra causa, la primera oferta (ya trae la bandera) u otro tipo de aviso.
    const nada = avisosFalsos({ sin_pena: "true" });
    const otraCausa = { ...r, compensaciones: [{ ...r.compensaciones[0], causa: "proveedor" }] };
    expect(await conSinPena(nada.sb, otraCausa)).toBe(otraCausa);
    const oferta = sinPena({ compensacion_id: "c1" });
    expect(await conSinPena(nada.sb, oferta)).toBe(oferta);
    expect(nada.llamadas).toEqual([]);
  });

  it("si no puede leer el primer ofrecimiento lanza: el trabajador reintenta en vez de contradecirlo", async () => {
    await expect(
      conSinPena(avisosFalsos(null, { code: "57014" }).sb, recordatorio({ compensacion_id: "c1" })),
    ).rejects.toThrow("sin_pena_aviso 57014");
  });
});

// B7-bis T5 (revisión): «Pedido nuevo» a la tienda decía «Forma de pago: transferencia_manual.» (el valor
// interno). Ahora con las mismas etiquetas que el panel.
describe("B7-bis T5 · tienda_pedido_nuevo dice la forma de pago con su nombre", () => {
  it.each([
    ["transferencia_manual", "Transferencia manual"],
    ["contra_entrega", "Contra entrega"],
    ["mercadopago", "Mercado Pago"],
    ["spei_auto", "SPEI automático"],
  ])("%s → «%s»", (metodo, etiqueta) => {
    const base = renderCompleto({ tipo: "tienda_pedido_nuevo" });
    const r = { ...base, pedido: { ...base.pedido!, metodo_pago: metodo } };
    expect(PLANTILLAS.tienda_pedido_nuevo(r, SITIO).parrafos.at(-1)).toBe(`Forma de pago: ${etiqueta}.`);
  });
});

// B7-ter T2 ([20]): las etiquetas de la forma de pago vivían dos veces (la plantilla y el panel): si
// cambiaba una, el correo y el panel decían cosas distintas. Ahora salen de un solo módulo de src/lib.
describe("B7-ter T2 · la forma de pago, con las mismas etiquetas en el correo y en el panel", () => {
  const RAIZ = join(__dirname, "..", "..", "src");

  it("la plantilla y el panel dicen lo del módulo compartido, para cada forma de pago", async () => {
    const { ETIQUETA_METODO_PAGO } = await import("@/lib/pagos/metodos");
    const { etiquetaMetodo } = await import("@/app/panel/_componentes/etiquetas");
    expect(Object.keys(ETIQUETA_METODO_PAGO).sort()).toEqual(
      ["contra_entrega", "mercadopago", "spei_auto", "transferencia_manual"],
    );
    for (const [metodo, etiqueta] of Object.entries(ETIQUETA_METODO_PAGO)) {
      expect(etiquetaMetodo(metodo as keyof typeof ETIQUETA_METODO_PAGO)).toBe(etiqueta);
      const base = renderCompleto({ tipo: "tienda_pedido_nuevo" });
      const r = { ...base, pedido: { ...base.pedido!, metodo_pago: metodo } };
      expect(PLANTILLAS.tienda_pedido_nuevo(r, SITIO).parrafos.at(-1)).toBe(`Forma de pago: ${etiqueta}.`);
    }
    expect(etiquetaMetodo(null)).toBe("—");
  });

  it("ni la plantilla ni el panel tienen su propia copia de las etiquetas", () => {
    for (const archivo of [
      join(RAIZ, "lib", "avisos", "plantillas", "tienda.ts"),
      join(RAIZ, "app", "panel", "_componentes", "etiquetas.tsx"),
    ]) {
      const texto = readFileSync(archivo, "utf8");
      expect(texto, archivo).not.toMatch(/"Transferencia manual"|"SPEI automático"|"Contra entrega"/);
    }
  });
});

// P5·T1 (diseño 9 y 13.3; contrato 5.11): con enlace privado, `botonChat` cambia el botón y lo lleva
// a la conversación del pedido: la invitada, a `<enlace>#mensajes`; con `con_cuenta`, a «Mi cuenta →
// Mensajes» con su pedido. Para la tienda y sin enlace nada cambia, y el pie de la clienta se queda.
describe("componer · botonChat y con_cuenta (0053, P5·T1)", () => {
  const clienta: Contexto = { enlace: ENLACE, sitio: SITIO, paraTienda: false };
  const contenido = (extra: Partial<Contenido> = {}): Contenido => ({
    asunto: "Asunto",
    titulo: "Título",
    parrafos: ["Un párrafo."],
    ...extra,
  });
  const r = renderCompleto({ tipo: "pago_verificado" });
  const PIE_WA = `WhatsApp: https://wa.me/527443370833?text=${encodeURIComponent("Hola, te escribo por mi pedido SK-01023")}`;

  it("con botonChat y enlace, el botón dice botonChat y abre <enlace>#mensajes", () => {
    const { html, texto } = componer(contenido({ botonChat: "Escribir un mensaje" }), r, clienta);
    expect(texto).toContain(`Escribir un mensaje: ${ENLACE}#mensajes`);
    expect(html).toContain(`href="${ENLACE}#mensajes"`);
    expect(html).toContain(">Escribir un mensaje</a>");
    expect(texto).not.toContain("Ver mi pedido");
  });

  it("con con_cuenta, el botón abre /cuenta/mensajes?pedido=… y el correo no trae /p/", () => {
    const { html, texto } = componer(contenido({ botonChat: "Escribir un mensaje" }), { ...r, con_cuenta: true }, clienta);
    expect(texto).toContain(`Escribir un mensaje: ${SITIO}/cuenta/mensajes?pedido=SK-01023`);
    expect(html).toContain(`href="${SITIO}/cuenta/mensajes?pedido=SK-01023"`);
    expect(html).not.toContain("/p/");
    expect(texto).not.toContain("/p/");
  });

  it("el número del pedido va codificado en el enlace de la cuenta", () => {
    const raro = { ...r, con_cuenta: true, pedido: { ...r.pedido!, numero: "SK 01&23" } };
    const { texto } = componer(contenido({ botonChat: "Escribir un mensaje" }), raro, clienta);
    expect(texto).toContain(`Escribir un mensaje: ${SITIO}/cuenta/mensajes?pedido=SK%2001%2623`);
  });

  it("con con_cuenta en falso, o sin la llave (los renders de antes de la 0053), va a #mensajes", () => {
    for (const render of [{ ...r, con_cuenta: false }, r]) {
      const { texto } = componer(contenido({ botonChat: "Escribir un mensaje" }), render, clienta);
      expect(texto).toContain(`Escribir un mensaje: ${ENLACE}#mensajes`);
    }
  });

  it("sin botonChat sigue «Ver mi pedido», aunque el pedido sea de una cuenta", () => {
    for (const render of [r, { ...r, con_cuenta: true }]) {
      const { texto } = componer(contenido(), render, clienta);
      expect(texto).toContain(`Ver mi pedido: ${ENLACE}`);
      expect(texto).not.toContain("#mensajes");
      expect(texto).not.toContain("/cuenta/mensajes");
    }
  });

  it("con botonChat pero sin pedido (sin número), sigue «Ver mi pedido»", () => {
    const { texto } = componer(contenido({ botonChat: "Escribir un mensaje" }), { ...r, pedido: null }, clienta);
    expect(texto).toContain(`Ver mi pedido: ${ENLACE}`);
    expect(texto).not.toContain("Escribir un mensaje");
  });

  const SIN_ENLACE: [string, Contexto, Partial<Contenido>][] = [
    ["a la tienda, con ruta", { enlace: null, sitio: SITIO, paraTienda: true }, { ruta: "/panel/pedidos/1" }],
    ["a la tienda, sin ruta", { enlace: null, sitio: SITIO, paraTienda: true }, {}],
    [
      "a la clienta sin enlace, con ruta y botón",
      { enlace: null, sitio: SITIO, paraTienda: false },
      { ruta: "/cuenta/mensajes", boton: "Leer la respuesta" },
    ],
    ["a la clienta sin enlace ni ruta", { enlace: null, sitio: SITIO, paraTienda: false }, {}],
  ];
  for (const [caso, ctx, extra] of SIN_ENLACE) {
    it(`${caso}: botonChat no cambia nada`, () => {
      for (const render of [r, { ...r, con_cuenta: true }]) {
        expect(componer(contenido({ ...extra, botonChat: "Escribir un mensaje" }), render, ctx)).toEqual(
          componer(contenido(extra), render, ctx),
        );
      }
    });
  }

  it("el pie de la clienta conserva su WhatsApp, también con botonChat", () => {
    expect(componer(contenido(), r, clienta).texto).toContain(PIE_WA);
    expect(componer(contenido({ botonChat: "Escribir un mensaje" }), r, clienta).texto).toContain(PIE_WA);
  });

  it("sin WhatsApp de la tienda (como en los dos correos del chat) el pie no lo nombra", () => {
    const sinWa = { ...r, tienda: { ...r.tienda, whatsapp: null } };
    const { html, texto } = componer(contenido({ botonChat: "Leer la respuesta" }), sinWa, clienta);
    expect(texto).not.toContain("WhatsApp");
    expect(html).not.toContain("wa.me");
    expect(texto).toContain("Te vende Titular Ejemplo");
  });
});

// P5·T2 (diseño 9; contrato 5.5, 5.11, D27 y D36): los dos correos del chat. Nunca llevan el texto ni
// las fotos. A la tienda, el botón al panel; a la clienta, el botón a su conversación.
describe("plantillas del chat · tienda_mensaje_nuevo y te_contestamos (0053, P5·T2)", () => {
  const CONV = "00000000-0000-4000-8000-0000000000c1";
  const tiendaCtx: Contexto = { enlace: null, sitio: SITIO, paraTienda: true };
  const invitada: Contexto = { enlace: ENLACE, sitio: SITIO, paraTienda: false };
  const cuenta: Contexto = { enlace: null, sitio: SITIO, paraTienda: false };
  /** El render del chat (5.5): sin WhatsApp, sin pago ni renglones; `pedido` solo con id y número. */
  const renderChat = (
    tipo: "tienda_mensaje_nuevo" | "te_contestamos",
    datos: Record<string, unknown>,
    numero: string | null,
    conCuenta: boolean,
  ): Render => {
    const base = renderCompleto();
    return renderCompleto({
      tipo,
      para: [tipo === "tienda_mensaje_nuevo" ? "tienda@ejemplo.test" : "ana@ejemplo.test"],
      tienda: { ...base.tienda, whatsapp: null },
      datos: {
        conversacion_id: CONV,
        mensaje_id: 7,
        nombre: null,
        pedido_numero: numero,
        ruta: null,
        tienda_primero: false,
        ...datos,
      },
      pedido: numero ? ({ id: "00000000-0000-0000-0000-000000000001", numero } as Render["pedido"]) : null,
      con_cuenta: conCuenta,
      terminos_vigentes: null,
      renglones: [],
      pago: null,
      datos_bancarios: null,
      preventa: null,
      compensaciones: [],
      devolucion: null,
      saldo: null,
      tiempos_entrega: null,
    });
  };
  const correoDe = (r: Render, ctx: Contexto) =>
    componer(PLANTILLAS[r.tipo as keyof typeof PLANTILLAS](r, SITIO), r, ctx);

  it("a la tienda: asunto con nombre y pedido, el aviso de los 15 minutos y el botón al panel; sin WhatsApp ni «Te vende»", () => {
    const r = renderChat("tienda_mensaje_nuevo", { nombre: "Ana", ruta: `/panel/mensajes/${CONV}` }, "SK-01023", false);
    const c = PLANTILLAS.tienda_mensaje_nuevo(r, SITIO);
    expect(c.asunto).toBe("Tienes un mensaje nuevo de Ana (pedido SK-01023)");
    expect(c.titulo).toBe("Tienes un mensaje nuevo");
    expect(c.parrafos).toEqual([
      "Ana te escribió en la tienda web y nadie lo ha leído desde hace 15 minutos. Por seguridad, el mensaje no viene en este correo.",
    ]);
    const { html, texto } = componer(c, r, tiendaCtx);
    expect(texto).toContain(`Abrir en el panel: ${SITIO}/panel/mensajes/${CONV}`);
    expect(html).toContain(`href="${SITIO}/panel/mensajes/${CONV}"`);
    expect(texto).not.toContain("WhatsApp");
    expect(texto).not.toContain("Te vende");
  });

  it("a la tienda, sin nombre ni pedido: «una clienta»", () => {
    const r = renderChat("tienda_mensaje_nuevo", { ruta: `/panel/mensajes/${CONV}` }, null, true);
    const c = PLANTILLAS.tienda_mensaje_nuevo(r, SITIO);
    expect(c.asunto).toBe("Tienes un mensaje nuevo de una clienta");
    expect(c.parrafos[0]).toMatch(/^Una clienta te escribió en la tienda web /);
  });

  it("a la tienda: sin el pedido del render, el número sale de datos.pedido_numero", () => {
    const r = renderChat(
      "tienda_mensaje_nuevo",
      { nombre: "Ana", ruta: `/panel/mensajes/${CONV}`, pedido_numero: "SK-02000" },
      null,
      false,
    );
    expect(PLANTILLAS.tienda_mensaje_nuevo(r, SITIO).asunto).toBe("Tienes un mensaje nuevo de Ana (pedido SK-02000)");
  });

  it("a la tienda sin ruta: PlantillaIncompleta (el aviso queda con el error, D27)", () => {
    const r = renderChat("tienda_mensaje_nuevo", { nombre: "Ana" }, "SK-01023", false);
    expect(() => PLANTILLAS.tienda_mensaje_nuevo(r, SITIO)).toThrow(PlantillaIncompleta);
  });

  it("te_contestamos de invitada: «Saskesita te contestó», sobre su pedido, y el botón a <enlace>#mensajes", () => {
    const { asunto, html, texto } = correoDe(renderChat("te_contestamos", {}, "SK-01023", false), invitada);
    expect(asunto).toBe("Saskesita te contestó");
    expect(texto).toContain(
      "Tienes una respuesta de Saskesita sobre tu pedido SK-01023. Por seguridad, el mensaje no viene en este correo: léelo en «Mi pedido».",
    );
    expect(texto).toContain(`Leer la respuesta: ${ENLACE}#mensajes`);
    expect(html).toContain(`href="${ENLACE}#mensajes"`);
    expect(texto).not.toContain("Ver mi pedido");
    expect(texto).not.toContain("WhatsApp");
  });

  it("te_contestamos de cuenta (D36): sin «sobre tu pedido», «Mi cuenta → Mensajes» y el botón a /cuenta/mensajes", () => {
    const { asunto, html, texto } = correoDe(renderChat("te_contestamos", { ruta: "/cuenta/mensajes" }, null, true), cuenta);
    expect(asunto).toBe("Saskesita te contestó");
    expect(texto).toContain(
      "Tienes una respuesta de Saskesita. Por seguridad, el mensaje no viene en este correo: léelo en Mi cuenta → Mensajes.",
    );
    expect(texto).toContain(`Leer la respuesta: ${SITIO}/cuenta/mensajes`);
    expect(html).toContain(`href="${SITIO}/cuenta/mensajes"`);
    expect(texto).not.toContain("sobre tu pedido");
    expect(`${html}${texto}`).not.toContain("/p/");
  });

  it("la tienda escribió primero (opción 1): «Saskesita te escribió» y «Leer el mensaje», de invitada y de cuenta", () => {
    const inv = correoDe(renderChat("te_contestamos", { tienda_primero: true }, "SK-01023", false), invitada);
    expect(inv.asunto).toBe("Saskesita te escribió");
    expect(inv.texto).toContain(
      "Tienes un mensaje de Saskesita sobre tu pedido SK-01023. Por seguridad, el mensaje no viene en este correo: léelo en «Mi pedido».",
    );
    expect(inv.texto).toContain(`Leer el mensaje: ${ENLACE}#mensajes`);
    const cta = correoDe(
      renderChat("te_contestamos", { tienda_primero: true, ruta: "/cuenta/mensajes" }, null, true),
      cuenta,
    );
    expect(cta.asunto).toBe("Saskesita te escribió");
    expect(cta.texto).toContain(
      "Tienes un mensaje de Saskesita. Por seguridad, el mensaje no viene en este correo: léelo en Mi cuenta → Mensajes.",
    );
    expect(cta.texto).toContain(`Leer el mensaje: ${SITIO}/cuenta/mensajes`);
  });

  it("en te_contestamos el título es el asunto (D27)", () => {
    for (const r of [
      renderChat("te_contestamos", {}, "SK-01023", false),
      renderChat("te_contestamos", { tienda_primero: true }, "SK-01023", false),
    ]) {
      const c = PLANTILLAS.te_contestamos(r, SITIO);
      expect(c.titulo).toBe(c.asunto);
    }
  });

  it("ninguno lleva el texto ni las fotos del mensaje, aunque vinieran en datos", () => {
    const datos = { nombre: "Ana", texto: "Vivo en Calle Secreta 7", fotos: [`${CONV}/foto-secreta.jpg`] };
    const correos = [
      correoDe(
        renderChat("tienda_mensaje_nuevo", { ...datos, ruta: `/panel/mensajes/${CONV}` }, "SK-01023", false),
        tiendaCtx,
      ),
      correoDe(renderChat("te_contestamos", datos, "SK-01023", false), invitada),
      correoDe(renderChat("te_contestamos", { ...datos, ruta: "/cuenta/mensajes" }, null, true), cuenta),
    ];
    for (const { asunto, html, texto } of correos) {
      for (const secreto of ["Calle Secreta", "foto-secreta"]) {
        expect(`${asunto}${html}${texto}`).not.toContain(secreto);
      }
    }
  });
});
