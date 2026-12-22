import type { ConfigCheckout } from "@/lib/datos/config-publica";
import { formatearInstante } from "@/lib/fechas";
import { listaTarifas, type DatosLegales } from "@/lib/legales/textos-checkout";

/** Plazos de liquidación por omisión de 3a (`plazos`), por si `plazosPublicos` viniera null. */
export const LIQUIDAR_DIAS = 7;
export const GRACIA_DIAS = 3;

/** URL pública de la tienda web; también la usa el ticket de «Mi pedido» (B2 T10). */
export const SITIO = process.env.NEXT_PUBLIC_SITE_URL ?? "https://saskesitashop.com.mx";

/** Domicilio del proveedor (A.5) en una línea: «Calle 1, Colonia, C.P. 39300, Municipio, Estado». */
export function domicilioEnUnaLinea(d: {
  calle: string;
  numero: string;
  colonia: string;
  cp: string;
  municipio: string;
  estado: string;
}): string {
  return `${d.calle} ${d.numero}, ${d.colonia}, C.P. ${d.cp}, ${d.municipio}, ${d.estado}`;
}

/**
 * Datos de la dueña para la copia legal. Con la tienda encendida, `0036_activar`
 * (3k) ya exigió el proveedor completo; sin ella, la copia no se muestra.
 * `publicadoEn` es el `publicado_en` de los Términos vigentes.
 */
export function datosLegales(config: ConfigCheckout, publicadoEn: string | null): DatosLegales {
  const p = config.proveedor;
  return {
    correo: p?.correo ?? "",
    telefono: p?.telefono ?? "",
    domicilio: p ? domicilioEnUnaLinea(p.domicilio) : "",
    fechaPublicacion: publicadoEn
      ? formatearInstante(publicadoEn, { day: "numeric", month: "long", year: "numeric" })
      : "",
    horario: config.horario ?? "",
    regla: config.preventaNoLiquidada,
    penaTope: config.penaTope,
    legado: config.legado,
    tarifas13: listaTarifas(config.tarifas),
    tarifas4: listaTarifas(config.tarifasDesde4),
    recuperacion: `${SITIO.replace(/^https?:\/\//, "")}/pedido/recuperar`,
    liquidarDias: config.plazosPublicos?.liquidar_dias ?? LIQUIDAR_DIAS,
    graciaDias: config.plazosPublicos?.gracia_liquidar_dias ?? GRACIA_DIAS,
  };
}
