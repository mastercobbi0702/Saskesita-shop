import { cache } from "react";
import { unstable_cache } from "next/cache";
import { crearClientePublico } from "@/lib/supabase/publico";
import {
  REVALIDATE_ESTABLE_S,
  TARIFAS_ENVIO_DEFECTO,
  UMBRAL_ENVIO_GRATIS_DEFECTO,
} from "@/lib/constantes";
import type { Paqueteria } from "@/types/database";

/**
 * Configuración pública de la tienda web: tarifas, umbral de envío gratis,
 * datos bancarios, contacto y, desde la fase 3, los datos del proveedor, los
 * tiempos de entrega, las banderas y los plazos públicos. Vive aparte de
 * `pedidos.ts` (Sección 6 · E2): así Header, Footer y las páginas públicas no
 * cargan `supabase/server` → `env.ts` → zod en cada arranque en frío.
 *
 * Se cachea: su RPC `obtener_config_publica` es pública (security definer) e
 * idéntica para todos. Tras cambiar `configuracion` se invalida la etiqueta
 * `config` (mapa §3.4).
 */

/** Datos del proveedor (A.5 · L4). Los llena la dueña; la activación los exige. */
export interface Proveedor {
  nombre_comercial: string;
  tipo_persona: string;
  titular_o_razon_social: string;
  rfc: string;
  domicilio: {
    calle: string;
    numero: string;
    colonia: string;
    cp: string;
    municipio: string;
    estado: string;
  };
  telefono: string;
  correo: string;
}

/** Tiempos de entrega en días hábiles por paquetería, más el texto de Acapulco. */
export interface TiemposEntrega {
  paqueteria: Partial<Record<Paqueteria, { min: number; max: number }>>;
  acapulco: string;
}

/** Plazos que se le prometen a la clienta (mapa §3.4). */
export interface PlazosPublicos {
  transferencia_horas: number;
  contra_entrega_horas: number;
  liquidar_dias: number;
  gracia_liquidar_dias: number;
  devolucion_dias_habiles: number;
  reembolso_dias_habiles: number;
}

export interface ConfigCheckout {
  /** Tarifa por paquetería de 1 a 3 piezas, ej. { estafeta: 250, fedex: 300, correos: 100 }. */
  tarifas: Record<Paqueteria, number>;
  /** Monto a partir del cual el envío es gratis. */
  umbralEnvioGratis: number;
  /** Anexo A.4 (Sección 6): listar lo que no se puede comprar, marcado. */
  mostrarAgotados: boolean;
  datosBancarios: { banco: string; clabe: string; titular: string } | null;
  contacto: {
    whatsapp?: string;
    email?: string;
    ciudad?: string;
    facebook?: string;
    instagram?: string;
  } | null;
  /** null mientras la dueña no capture al menos el titular o la razón social. */
  proveedor: Proveedor | null;
  tiemposEntrega: TiemposEntrega | null;
  /** Tarifa desde 4 piezas (decisión 8); vacía hasta que la dueña la capture. */
  tarifasDesde4: Partial<Record<Paqueteria, number>>;
  horario: string | null;
  mercadoPagoActivo: boolean;
  pedidoConfiableActivo: boolean;
  plazosPublicos: PlazosPublicos | null;
  terminosVersionVigente: string | null;
  /** `banderas_legales.consentimiento_expreso_clabe` (spec §1.6, A.5): casilla de la CLABE. Opcional para no romper los literales de prueba. */
  consentimientoExpresoClabe?: boolean;
  /**
   * Regla vigente de la preventa no liquidada (A.3). Elige la variante de la
   * casilla de la pena y de la copia legal (3h). Enmienda de 3h al contrato.
   */
  preventaNoLiquidada: "retener" | "saldo_a_favor";
  /** Tope de la pena L2 (`plazos.pena_preventa_tope`, A.3). Por omisión, el de 3a. */
  penaTope: "todo_lo_adelantado" | "anticipo_minimo";
  /** Regla de las preventas compradas antes de la fase 3 (`preventa_no_liquidada_legado`). */
  legado: "retener" | "saldo_a_favor";
}

/** Configuración pública del checkout (sin caché, uso interno). */
async function obtenerConfigCheckoutImpl(): Promise<ConfigCheckout> {
  // Cliente sin cookies: lo exige `unstable_cache` (no puede leer datos de
  // request) y la RPC `obtener_config_publica` es accesible para `anon`.
  const supabase = crearClientePublico();
  if (!supabase) {
    // Sin env (build sin secretos): valores por defecto, sin reventar el build.
    return {
      tarifas: { ...TARIFAS_ENVIO_DEFECTO },
      umbralEnvioGratis: UMBRAL_ENVIO_GRATIS_DEFECTO,
      mostrarAgotados: true,
      datosBancarios: null,
      contacto: null,
      proveedor: null,
      tiemposEntrega: null,
      tarifasDesde4: {},
      horario: null,
      mercadoPagoActivo: false,
      pedidoConfiableActivo: false,
      plazosPublicos: null,
      terminosVersionVigente: null,
      consentimientoExpresoClabe: false,
      preventaNoLiquidada: "saldo_a_favor",
      penaTope: "todo_lo_adelantado",
      legado: "saldo_a_favor",
    };
  }
  const { data } = await supabase.rpc("obtener_config_publica");
  const c = (data ?? {}) as Record<string, unknown>;

  const tarifas =
    (c.tarifas_envio as Record<Paqueteria, number>) ?? TARIFAS_ENVIO_DEFECTO;
  const umbral =
    (c.umbral_envio_gratis as { monto?: number } | undefined)?.monto ??
    UMBRAL_ENVIO_GRATIS_DEFECTO;
  const proveedor = c.proveedor as Partial<Proveedor> | undefined;

  return {
    tarifas: { ...TARIFAS_ENVIO_DEFECTO, ...tarifas },
    umbralEnvioGratis: umbral,
    // Por omisión true (Anexo A.4); solo `false` explícito lo apaga.
    mostrarAgotados: c.mostrar_agotados !== false,
    datosBancarios:
      (c.datos_bancarios as ConfigCheckout["datosBancarios"]) ?? null,
    contacto: (c.contacto as ConfigCheckout["contacto"]) ?? null,
    proveedor: proveedor?.titular_o_razon_social ? (proveedor as Proveedor) : null,
    tiemposEntrega: (c.tiempos_entrega as TiemposEntrega | undefined) ?? null,
    tarifasDesde4:
      (c.tarifas_envio_desde_4 as ConfigCheckout["tarifasDesde4"] | undefined) ?? {},
    horario: (c.horario_atencion as { texto?: string } | undefined)?.texto || null,
    mercadoPagoActivo: c.mercadopago_activo === true,
    pedidoConfiableActivo: c.pedido_confiable_activo === true,
    plazosPublicos: (c.plazos_publicos as PlazosPublicos | undefined) ?? null,
    terminosVersionVigente:
      typeof c.terminos_version_vigente === "string" ? c.terminos_version_vigente : null,
    consentimientoExpresoClabe:
      (c.banderas_legales as { consentimiento_expreso_clabe?: boolean } | undefined)
        ?.consentimiento_expreso_clabe === true,
    preventaNoLiquidada:
      c.preventa_no_liquidada === "retener" ? "retener" : "saldo_a_favor",
    // obtener_config_publica (3a) ya expone estas dos claves; el valor por
    // omisión (el de 3a) cubre una config sin ellas.
    penaTope: c.pena_preventa_tope === "anticipo_minimo" ? "anticipo_minimo" : "todo_lo_adelantado",
    legado: c.preventa_no_liquidada_legado === "retener" ? "retener" : "saldo_a_favor",
  };
}

/**
 * Configuración pública. Cacheada 1 h entre requests y deduplicada dentro de
 * cada request con `cache()`.
 */
export const obtenerConfigCheckout = cache(
  unstable_cache(obtenerConfigCheckoutImpl, ["config-checkout"], {
    tags: ["config", "config-checkout"],
    revalidate: REVALIDATE_ESTABLE_S,
  }),
);
