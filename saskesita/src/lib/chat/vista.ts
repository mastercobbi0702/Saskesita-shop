/**
 * Lo que pinta `Conversacion`, del lado de quien mira (contrato 5.9). Puro: lo usan el servidor (la primera
 * página) y el navegador (`canal.ts`). P4·T4 agrega `vistaDePanel` al final.
 */
import type { PaginaClienta } from "@/lib/chat/tipos";

export interface MensajeVista {
  id: number;
  /** Del lado de quien mira: la clienta en la tienda web, la tienda en el panel. */
  mio: boolean;
  firma: string;
  texto: string;
  creadoEn: string;
  /** «Sobre el pedido SK-01023»; `href` nulo donde no se enlaza. */
  pedido: { numero: string; href: string | null } | null;
  fotos: string[];
}
export interface PaginaVista {
  conversacionId: string | null;
  mensajes: MensajeVista[];
  hayAnteriores: boolean;
  fotosUsadas: number;
}

/** `numero`: el del enlace; nulo en «Mi cuenta → Mensajes». La tienda firma siempre «Saskesita» (diseño 4.3). */
export function vistaDeClienta(p: PaginaClienta, numero: string | null): PaginaVista {
  return {
    conversacionId: p.conversacion?.id ?? null,
    mensajes: p.mensajes.map((m) => ({
      id: m.id,
      mio: m.autor === "clienta",
      firma: m.autor === "clienta" ? "Tú" : "Saskesita",
      texto: m.texto,
      creadoEn: m.creado_en,
      pedido: m.pedido_numero
        ? {
            numero: m.pedido_numero,
            href: numero === null ? `/cuenta/pedidos/${encodeURIComponent(m.pedido_numero)}` : null,
          }
        : null,
      fotos: m.fotos,
    })),
    hayAnteriores: p.hay_anteriores,
    fotosUsadas: p.conversacion?.fotos_usadas ?? 0,
  };
}
