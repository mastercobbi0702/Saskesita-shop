import type { MetodoPago } from "@/types/database";

/**
 * B7-ter T2 ([20]): el nombre de cada forma de pago para la dueña, en un solo lugar. Lo usan el panel
 * (`etiquetaMetodo`, src/app/panel/_componentes/etiquetas.tsx) y el correo «Pedido nuevo» a la tienda
 * (src/lib/avisos/plantillas/tienda.ts); antes cada uno tenía su copia y podían desfasarse.
 */
export const ETIQUETA_METODO_PAGO: Record<MetodoPago, string> = {
  mercadopago: "Mercado Pago",
  spei_auto: "SPEI automático",
  transferencia_manual: "Transferencia manual",
  contra_entrega: "Contra entrega",
};
