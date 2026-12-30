/**
 * Lo que pinta `Conversacion`, del lado de quien mira (contrato 5.9). Puro: lo usan el servidor (la primera
 * página) y el navegador (`canal.ts`). P4·T4 agrega `vistaDePanel` al final.
 */
import type { ConversacionPanel, PaginaClienta } from "@/lib/chat/tipos";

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

/**
 * La conversación del panel (diseño 5.4; contrato 5.9). `mio` es lo de la tienda. La tienda firma «Saskesita ·
 * contestó Luz» (o «Saskesita» si no hay nombre); la clienta, con su nombre, o «Invitada» o «Clienta». La
 * etiqueta «Sobre el pedido …» enlaza al detalle del pedido en el panel. El nombre de quien contestó solo se ve
 * aquí: la clienta siempre ve «Saskesita» (vistaDeClienta).
 */
export function vistaDePanel(c: ConversacionPanel): PaginaVista {
  const clienta = c.clienta.nombre ?? (c.clienta.invitada ? "Invitada" : "Clienta");
  return {
    conversacionId: c.conversacion.id,
    mensajes: c.mensajes.map((m) => ({
      id: m.id,
      mio: m.autor === "tienda",
      firma:
        m.autor === "tienda"
          ? m.personal_nombre
            ? `Saskesita · contestó ${m.personal_nombre}`
            : "Saskesita"
          : clienta,
      texto: m.texto,
      creadoEn: m.creado_en,
      pedido: m.pedido_numero
        ? { numero: m.pedido_numero, href: m.pedido_id ? `/panel/pedidos/${m.pedido_id}` : null }
        : null,
      fotos: m.fotos,
    })),
    hayAnteriores: c.hay_anteriores,
    fotosUsadas: c.conversacion.fotos_usadas,
  };
}
