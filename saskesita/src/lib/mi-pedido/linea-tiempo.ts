import { fechaHoraCentro } from "@/lib/plazos/formato";
import type { MiPedido, PasoMiPedido } from "./tipos";

/**
 * Línea de tiempo de «Mi pedido» (spec §1.6). Pura: recibe lo que devuelve
 * `mi_pedido` y arma los pasos con su estado y su fecha. Las fechas salen de
 * `linea` (bitácora, `creado` y `llego`); se muestran en hora del Centro.
 */
export interface PasoLinea {
  clave: string;
  etiqueta: string;
  fecha: string | null;
  estado: "hecho" | "actual" | "pendiente";
}

type Entrada = Pick<MiPedido, "tipo" | "paso" | "linea" | "pago">;
/** `evento` = paso de `linea` que da la fecha; `despuesDe` = solo si ocurrió después de ese evento. */
type Def = { clave: string; etiqueta: string; evento: string; despuesDe?: string };

const CONTADO: Def[] = [
  { clave: "esperando_pago", etiqueta: "Esperando tu pago", evento: "creado" },
  { clave: "comprobante_recibido", etiqueta: "Comprobante recibido", evento: "por_validar" },
  { clave: "pago_verificado", etiqueta: "Pago verificado", evento: "pagado" },
  { clave: "preparando", etiqueta: "Preparando", evento: "en_preparacion" },
  { clave: "enviado", etiqueta: "Enviado", evento: "enviado" },
  { clave: "entregado", etiqueta: "Entregado", evento: "entregado" },
];
const PREVENTA: Def[] = [
  CONTADO[0],
  CONTADO[1],
  { clave: "apartado", etiqueta: "Apartado", evento: "preventa_anticipo" },
  { clave: "llego", etiqueta: "¡Llegó! Liquida tu saldo", evento: "llego" },
  { clave: "comprobante_saldo", etiqueta: "Comprobante recibido", evento: "por_validar", despuesDe: "llego" },
  ...CONTADO.slice(2),
];
const CONTRA_ENTREGA: Def[] = [
  { clave: "pagas_al_recibir", etiqueta: "Pagas al recibir", evento: "creado" },
  { clave: "entregado", etiqueta: "Entregado y pagado", evento: "entregado" },
];
const CONTRA_ENTREGA_PAGADA: Def[] = [
  { clave: "pago_verificado", etiqueta: "Pago recibido", evento: "pagado" },
  CONTADO[3],
  CONTADO[5],
];

/** Índice del paso actual dentro de la lista, según `mi_pedido.paso`. */
function indiceActual(lista: Def[], e: Entrada): number {
  const porPaso: Partial<Record<PasoMiPedido, string>> = {
    esperando_pago: "esperando_pago",
    pago_no_aceptado: "esperando_pago",
    pagas_al_recibir: "pagas_al_recibir",
    comprobante_recibido:
      e.pago?.concepto === "saldo" ? "comprobante_saldo" : "comprobante_recibido",
    apartado: "apartado",
    llego: "llego",
    liquidar: "llego",
    liquidar_vencido: "llego",
    pago_verificado: "pago_verificado",
    preparando: "preparando",
    enviado: lista === CONTRA_ENTREGA_PAGADA ? "preparando" : "enviado",
    entregado: "entregado",
  };
  return Math.max(0, lista.findIndex((d) => d.clave === porPaso[e.paso]));
}

export function lineaDeTiempo(e: Entrada): PasoLinea[] {
  const eventos = [...e.linea].sort((a, b) => a.fecha.localeCompare(b.fecha));
  const fechaDe = (evento: string, despuesDe?: string): string | null => {
    const desde = despuesDe ? fechaDe(despuesDe) : null;
    if (despuesDe && !desde) return null;
    return eventos.find((x) => x.paso === evento && (!desde || x.fecha > desde))?.fecha ?? null;
  };

  // «Pagado» también lo deja `entregar_contra_entrega` (cobra y entrega a la vez), así que
  // solo cuenta como «pagada antes» si la dueña la marcó y el pedido siguió su curso después.
  const pagadaAntes =
    !!fechaDe("pagado") &&
    (["pago_verificado", "preparando", "enviado"].includes(e.paso) ||
      !!fechaDe("en_preparacion", "pagado") ||
      !!fechaDe("enviado", "pagado"));

  const lista =
    e.tipo === "contado"
      ? CONTADO
      : e.tipo === "contra_entrega"
        ? pagadaAntes
          ? CONTRA_ENTREGA_PAGADA
          : CONTRA_ENTREGA
        : PREVENTA;

  const etiqueta = (d: Def): string => {
    const vence = e.pago?.vence_en;
    if (d.clave === "llego" && e.pago?.concepto === "saldo" && vence) {
      return `¡Llegó! Liquida antes del ${fechaHoraCentro(vence)}`;
    }
    if (d.clave === "pagas_al_recibir" && vence) {
      return `Pagas al recibir (apartado hasta ${fechaHoraCentro(vence)})`;
    }
    return d.etiqueta;
  };

  if (e.paso === "cancelado") {
    const pasados: PasoLinea[] = lista
      .map((d) => ({ clave: d.clave, etiqueta: d.etiqueta, fecha: fechaDe(d.evento, d.despuesDe), estado: "hecho" as const }))
      .filter((p) => p.fecha !== null);
    return [...pasados, { clave: "cancelado", etiqueta: "Cancelado", fecha: fechaDe("cancelado"), estado: "actual" }];
  }

  const actual = indiceActual(lista, e);
  return lista.map((d, i) => ({
    clave: d.clave,
    etiqueta: etiqueta(d),
    fecha: i <= actual ? fechaDe(d.evento, d.despuesDe) : null,
    estado: i < actual ? "hecho" : i === actual ? "actual" : "pendiente",
  }));
}
