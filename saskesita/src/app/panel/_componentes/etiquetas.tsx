import type {
  EstadoPedido,
  MetodoPago,
  EstadoProducto,
} from "@/types/database";

/**
 * Componentes y utilidades de presentación compartidos por las páginas del
 * panel: insignias de estado de pedido, etiquetas de método de pago, etc.
 * Sin estado ni interactividad → seguros en Server Components.
 */

interface EstiloEstado {
  etiqueta: string;
  clases: string;
}

/** Etiqueta en español + clases de color para cada estado de pedido. */
const ESTADO_PEDIDO: Record<EstadoPedido, EstiloEstado> = {
  pendiente_pago: {
    etiqueta: "Pendiente de pago",
    clases: "bg-crema text-gris border-linea",
  },
  por_validar: {
    etiqueta: "Por validar",
    clases: "bg-[#fdf3e0] text-dorado-osc border-dorado",
  },
  pagado: {
    etiqueta: "Pagado",
    clases: "bg-[#e6f2e8] text-verde border-verde/40",
  },
  preventa_anticipo: {
    etiqueta: "Preventa",
    clases: "bg-rosa-suave text-rosa-vivo border-rosa-palo",
  },
  en_preparacion: {
    etiqueta: "En preparación",
    clases: "bg-[#e9eef7] text-[#4a6bbf] border-[#c7d3ec]",
  },
  enviado: {
    etiqueta: "Enviado",
    clases: "bg-[#e6f2e8] text-verde border-verde/40",
  },
  en_reparto: {
    etiqueta: "En reparto",
    clases: "bg-[#e9eef7] text-[#4a6bbf] border-[#c7d3ec]",
  },
  entregado: {
    etiqueta: "Entregado",
    clases: "bg-[#e6f2e8] text-verde border-verde/40",
  },
  cancelado: {
    etiqueta: "Cancelado",
    clases: "bg-[#fbedec] text-rojo border-rojo/40",
  },
};

/** Insignia (pill) con el estado de un pedido. */
export function BadgeEstado({ estado }: { estado: EstadoPedido }) {
  const e = ESTADO_PEDIDO[estado];
  return (
    <span
      className={`inline-block rounded-full border px-3 py-1 text-xs tracking-wide ${e.clases}`}
    >
      {e.etiqueta}
    </span>
  );
}

/** Texto legible para el estado de un pedido (sin estilo). */
export function etiquetaEstado(estado: EstadoPedido): string {
  return ESTADO_PEDIDO[estado].etiqueta;
}

const METODO_PAGO: Record<MetodoPago, string> = {
  mercadopago: "Mercado Pago",
  spei_auto: "SPEI automático",
  transferencia_manual: "Transferencia manual",
  contra_entrega: "Contra entrega",
};

/** Texto legible para un método de pago. */
export function etiquetaMetodo(metodo: MetodoPago | null): string {
  return metodo ? METODO_PAGO[metodo] : "—";
}

const ESTADO_PRODUCTO: Record<EstadoProducto, EstiloEstado> = {
  // Texto AA sobre su fondo (≥ 4.5:1): verde-osc 5.54, #9a4a4a 5.34, rosa-osc 5.10. `verde` y `rojo` daban 4.34 y 4.14.
  activo: {
    etiqueta: "Activo",
    clases: "bg-[#e6f2e8] text-verde-osc border-verde/40",
  },
  borrador: { etiqueta: "Borrador", clases: "bg-crema text-gris border-linea" },
  inactivo: {
    etiqueta: "Inactivo",
    clases: "bg-[#fbedec] text-[#9a4a4a] border-rojo/40",
  },
};

/** Insignia con el estado de publicación de un producto. */
export function BadgeEstadoProducto({
  estado,
  esPreventa,
}: {
  estado: EstadoProducto;
  esPreventa?: boolean;
}) {
  if (esPreventa) {
    return (
      <span className="inline-block rounded-full border border-rosa-palo bg-rosa-suave px-3 py-1 text-xs tracking-wide text-rosa-osc">
        Preventa
      </span>
    );
  }
  const e = ESTADO_PRODUCTO[estado];
  return (
    <span
      className={`inline-block rounded-full border px-3 py-1 text-xs tracking-wide ${e.clases}`}
    >
      {e.etiqueta}
    </span>
  );
}

/** Encabezado reutilizable de página del panel (título + subtítulo opcional). */
export function EncabezadoPanel({
  titulo,
  subtitulo,
}: {
  titulo: string;
  subtitulo?: string;
}) {
  return (
    <header className="mb-6">
      <h1 className="font-serif text-2xl text-tinta">{titulo}</h1>
      {subtitulo ? <p className="mt-1 text-sm text-gris">{subtitulo}</p> : null}
    </header>
  );
}
