/**
 * Fase 3g · `obtenerConfigCheckout` mapea las claves nuevas de
 * `obtener_config_publica()` (mapa §3.4) a `ConfigCheckout` (contrato §3.5).
 * Sin BD: se simula el cliente público y se quitan las cachés.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const sim = vi.hoisted(() => ({ data: null as unknown, sinCliente: false }));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache: <T,>(f: T) => f,
}));
vi.mock("next/cache", () => ({ unstable_cache: <T,>(f: T) => f }));
vi.mock("@/lib/supabase/publico", () => ({
  crearClientePublico: () =>
    sim.sinCliente ? null : { rpc: async () => ({ data: sim.data, error: null }) },
}));

import { obtenerConfigCheckout } from "@/lib/datos/config-publica";

const PROVEEDOR = {
  nombre_comercial: "Saskesita Shop",
  tipo_persona: "fisica",
  titular_o_razon_social: "Titular de Prueba",
  rfc: "XAXX010101000",
  domicilio: { calle: "Calle", numero: "1", colonia: "Centro", cp: "39300", municipio: "Acapulco", estado: "Guerrero" },
  telefono: "7440000001",
  correo: "hola@ejemplo.test",
};

beforeEach(() => {
  sim.data = null;
  sim.sinCliente = false;
});

describe("obtenerConfigCheckout (3g)", () => {
  it("mapea las claves nuevas de la fase 3", async () => {
    sim.data = {
      tarifas_envio: { estafeta: 200, fedex: 250, correos: 100 },
      umbral_envio_gratis: { monto: 3000 },
      datos_bancarios: { banco: "Banco", clabe: "012180001234567890", titular: "Titular" },
      contacto: { whatsapp: "527441112233" },
      horario_atencion: { texto: "lunes a viernes de 11:00 a 17:00 (hora del Centro)" },
      plazos_publicos: {
        transferencia_horas: 48, contra_entrega_horas: 72, liquidar_dias: 7,
        gracia_liquidar_dias: 3, devolucion_dias_habiles: 5, reembolso_dias_habiles: 5,
      },
      proveedor: PROVEEDOR,
      tiempos_entrega: { paqueteria: { estafeta: { min: 3, max: 5 } }, acapulco: "1 a 2 días hábiles" },
      tarifas_envio_desde_4: { estafeta: 300 },
      mercadopago_activo: true,
      pedido_confiable_activo: true,
      terminos_version_vigente: "1.0",
      banderas_legales: { consentimiento_expreso_clabe: true, revocacion_descuenta_envio: false },
    };
    const c = await obtenerConfigCheckout();
    expect(c.consentimientoExpresoClabe).toBe(true);
    expect(c.proveedor).toEqual(PROVEEDOR);
    expect(c.horario).toBe("lunes a viernes de 11:00 a 17:00 (hora del Centro)");
    expect(c.plazosPublicos?.gracia_liquidar_dias).toBe(3);
    expect(c.tiemposEntrega?.paqueteria.estafeta).toEqual({ min: 3, max: 5 });
    expect(c.tarifasDesde4).toEqual({ estafeta: 300 });
    expect(c.mercadoPagoActivo).toBe(true);
    expect(c.pedidoConfiableActivo).toBe(true);
    expect(c.terminosVersionVigente).toBe("1.0");
    expect(c.tarifas.estafeta).toBe(200);
  });

  it("con los valores iniciales de la expand: sin proveedor y todo apagado", async () => {
    sim.data = {
      proveedor: {},
      tiempos_entrega: { paqueteria: {}, acapulco: "" },
      tarifas_envio_desde_4: {},
      mercadopago_activo: false,
      pedido_confiable_activo: false,
      terminos_version_vigente: null,
    };
    const c = await obtenerConfigCheckout();
    expect(c.proveedor).toBeNull();
    expect(c.pedidoConfiableActivo).toBe(false);
    expect(c.mercadoPagoActivo).toBe(false);
    expect(c.terminosVersionVigente).toBeNull();
    expect(c.tarifasDesde4).toEqual({});
    expect(c.horario).toBeNull();
    expect(c.consentimientoExpresoClabe).toBe(false);
  });

  it("sin cliente (build sin secretos) devuelve valores por omisión", async () => {
    sim.sinCliente = true;
    const c = await obtenerConfigCheckout();
    expect(c).toMatchObject({
      proveedor: null, tiemposEntrega: null, tarifasDesde4: {}, horario: null,
      mercadoPagoActivo: false, pedidoConfiableActivo: false, plazosPublicos: null,
      terminosVersionVigente: null, datosBancarios: null,
    });
  });
});
