import type { MomentoMascota } from "@/lib/stickers";
import type { MiPedido, PasoMiPedido } from "@/lib/mi-pedido/tipos";

/** Pose por paso (Sección 3 §5). Si 3g–3k agregan un paso, tsc pide su pose aquí. */
const POR_PASO: Record<PasoMiPedido, MomentoMascota | null> = {
  esperando_pago: "anotando",
  pago_no_aceptado: "triste",
  comprobante_recibido: "anotando",
  pago_verificado: "celebrando",
  preparando: "trabajando",
  enviado: "trabajando",
  entregado: "celebrando",
  apartado: "anotando",
  llego: "celebrando",
  liquidar: "celebrando",
  liquidar_vencido: "letrero",
  pagas_al_recibir: "anotando",
  cancelado: null,
};

/**
 * La mascota de «Mi pedido» (Sección 3 §5). Un comprobante rechazado, sin otro
 * en revisión, manda sobre el paso: «Triste» (el motivo va en texto en «Lo que sigue»).
 */
export function momentoDePaso(mi: Pick<MiPedido, "paso" | "pago">): MomentoMascota | null {
  const ultima = mi.pago?.rondas_previas.at(-1);
  if (mi.pago && mi.pago.ronda.length === 0 && ultima?.estado === "rechazado") return "triste";
  return POR_PASO[mi.paso];
}
