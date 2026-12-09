import type { EstadoPedido } from "@/types/database";
import type { PasoMiPedido } from "./tipos";

/** Etiqueta + clases Tailwind del badge para cada estado de pedido. */
interface PresentacionEstado {
  etiqueta: string;
  /** Clases de color para el badge (texto/fondo/borde). */
  clases: string;
}

// AA (4.5:1) sobre el tinte de cada insignia: text-verde y text-rojo se quedaban en ~4.2 y ~3.7.
const VERDE = "text-verde-osc bg-[#E6F1E8] border-[#BFDCC4]";
const DORADO = "text-dorado-osc bg-[#FAF0DD] border-[#E8D6AE]";
const GRIS = "text-gris bg-crema border-linea";
const ROSA_VIVO = "text-white bg-rosa-vivo border-rosa-vivo";
const ROJO = "text-[#8F3F3F] bg-[#F6E7E7] border-[#E2C5C5]";

const MAPA: Record<EstadoPedido, PresentacionEstado> = {
  pendiente_pago: { etiqueta: "Esperando tu pago", clases: GRIS },
  por_validar: { etiqueta: "Comprobante recibido", clases: DORADO },
  pagado: { etiqueta: "Pagado", clases: VERDE },
  preventa_anticipo: { etiqueta: "Apartado", clases: ROSA_VIVO },
  en_preparacion: { etiqueta: "En preparación", clases: DORADO },
  enviado: { etiqueta: "Enviado", clases: VERDE },
  en_reparto: { etiqueta: "En reparto", clases: VERDE },
  entregado: { etiqueta: "Entregado", clases: VERDE },
  cancelado: { etiqueta: "Cancelado", clases: ROJO },
};

const LLEGO: PresentacionEstado = { etiqueta: "¡Llegó! Liquida tu saldo", clases: DORADO };
const POR_PASO: Partial<Record<PasoMiPedido, PresentacionEstado>> = {
  pagas_al_recibir: { etiqueta: "Pagas al recibir", clases: GRIS },
  llego: LLEGO,
  liquidar: LLEGO,
  liquidar_vencido: LLEGO,
};

/** Etiqueta y clases del badge; el paso de `mi_pedido` la afina si se conoce. */
export function presentacionEstado(
  estado: EstadoPedido,
  paso?: PasoMiPedido,
): PresentacionEstado {
  return (paso && POR_PASO[paso]) ?? MAPA[estado] ?? { etiqueta: estado, clases: GRIS };
}
