import type { EstadoPedido } from "@/types/database";

/** Etiqueta + clases Tailwind del badge para cada estado de pedido. */
interface PresentacionEstado {
  etiqueta: string;
  /** Clases de color para el badge (texto/fondo/borde). */
  clases: string;
}

const VERDE = "text-verde bg-[#E6F1E8] border-[#BFDCC4]";
const DORADO = "text-dorado-osc bg-[#FAF0DD] border-[#E8D6AE]";
const GRIS = "text-gris bg-crema border-linea";
const ROSA_VIVO = "text-white bg-rosa-vivo border-rosa-vivo";
const ROJO = "text-rojo bg-[#F6E7E7] border-[#E2C5C5]";

const MAPA: Record<EstadoPedido, PresentacionEstado> = {
  pendiente_pago: { etiqueta: "Pendiente de pago", clases: GRIS },
  por_validar: { etiqueta: "Validando pago", clases: DORADO },
  pagado: { etiqueta: "Pagado", clases: VERDE },
  preventa_anticipo: {
    etiqueta: "Preventa (anticipo pagado)",
    clases: ROSA_VIVO,
  },
  en_preparacion: { etiqueta: "En preparación", clases: DORADO },
  enviado: { etiqueta: "Enviado", clases: VERDE },
  en_reparto: { etiqueta: "En reparto", clases: VERDE },
  entregado: { etiqueta: "Entregado", clases: VERDE },
  cancelado: { etiqueta: "Cancelado", clases: ROJO },
};

/** Devuelve etiqueta y clases del badge para un estado de pedido. */
export function presentacionEstado(estado: EstadoPedido): PresentacionEstado {
  return MAPA[estado] ?? { etiqueta: estado, clases: GRIS };
}
