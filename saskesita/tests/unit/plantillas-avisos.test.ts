/**
 * Fase 3f · plantillas de avisos (§12 unit «plantillas-avisos»): una por tipo,
 * escapan el HTML, el enlace va en el botón y nunca en el asunto, y
 * pedido_recibido exige proveedor y versión de términos.
 */
import { describe, expect, it } from "vitest";
import { componer, PlantillaIncompleta } from "@/lib/avisos/plantillas/componer";
import { PLANTILLAS, TIPOS_AVISO } from "@/lib/avisos/plantillas";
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
  "reembolso_registrado", "reembolso_transferido", "reembolso_devuelto", "credito_emitido",
  "compensacion_recordatorio", "recordatorio_liquidar", "gracia_liquidar", "mixto_atrasado", "saldo_por_vencer",
  "tienda_pedido_nuevo", "tienda_comprobante", "tienda_pago_tardio", "tienda_reembolso_por_transferir",
  "tienda_cancelacion_clienta", "tienda_resumen", "prueba",
  "avisame_disponible",
  // Fase 5
  "preventa_nueva_fecha",
];

describe("plantillas de avisos", () => {
  it("hay exactamente una plantilla por cada tipo de §3.6", () => {
    expect([...TIPOS_AVISO].sort()).toEqual([...MAPA].sort());
    expect(Object.keys(PLANTILLAS).sort()).toEqual([...MAPA].sort());
  });

  for (const tipo of MAPA) {
    it(`${tipo}: escapa, sin token en el asunto, con su botón y texto plano`, () => {
      const r = renderCompleto({ tipo });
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

  it("correo_corregido no lleva enlace a Mi pedido aunque haya pedido", () => {
    const r = renderCompleto({ tipo: "correo_corregido" });
    const correo = componer(PLANTILLAS.correo_corregido(r, SITIO), r, { enlace: null, sitio: SITIO, paraTienda: false });
    expect(correo.html).not.toContain("/p/skp_");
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
