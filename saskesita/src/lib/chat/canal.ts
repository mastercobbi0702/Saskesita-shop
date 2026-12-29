/**
 * El canal de `Conversacion` (contrato 5.9): envuelve las acciones del lado que mira y convierte lo que
 * leen en `PaginaVista`. Sin "use server" ni server-only: lo importa un componente de cliente. No importa
 * `rutaPedido` (`src/lib/acceso/cookie.ts` es server-only): arma la ruta él mismo. P4·T4 suma el panel.
 */
import {
  confirmarFotoAction,
  enviarMensajeAction,
  leerMensajesAction,
  marcarLeidaAction,
  prepararFotoAction,
} from "@/lib/datos/acciones-chat";
import { vistaDeClienta, vistaDePanel, type PaginaVista } from "@/lib/chat/vista";
import {
  confirmarFotoPanelAction,
  enviarMensajePanelAction,
  leerConversacionPanelAction,
  marcarLeidaPanelAction,
  prepararFotoPanelAction,
} from "@/lib/datos/acciones-chat-panel";
import { mensajeDeError } from "@/lib/errores/codigos";

export type ClaveCanal = { lado: "clienta"; numero: string | null } | { lado: "panel"; conversacionId: string };
export type RespuestaCanal<T> = { ok: true; datos: T } | { ok: false; codigo: string; error: string };
export interface CanalChat {
  leer(e: { desdeId?: number; antesId?: number }): Promise<RespuestaCanal<PaginaVista>>;
  /** `pedido`: el número (clienta) o el id (panel) del pedido marcado; nulo, ninguno. */
  enviar(e: {
    pedido: string | null;
    texto: string;
    fotos: string[];
    vistoHasta: number;
  }): Promise<RespuestaCanal<{ mensajeId: number }>>;
  prepararFoto(e: { mime: string; tamano: number }): Promise<RespuestaCanal<{ ruta: string; token: string }>>;
  confirmarFoto(ruta: string): Promise<RespuestaCanal<{ fotoId: string }>>;
  /** Nunca falla a la vista: un error se ignora y la siguiente lectura lo vuelve a intentar. */
  marcarLeida(hastaId: number): Promise<void>;
  urlFoto(fotoId: string): string;
}

const fallo = (r: { codigo: string; error: string }) => ({ ok: false as const, codigo: r.codigo, error: r.error });

export function canalClienta(numero: string | null): CanalChat {
  // La marca más alta que falló (0, ninguna). La reintenta la siguiente lectura buena: si se queda sin
  // marcar, la bandeja manda «Saskesita te contestó» aunque ella ya lo leyó (diseño 9, decisión 7).
  let pendiente = 0;
  async function marcar(hastaId: number) {
    let ok = false;
    try {
      ok = (await marcarLeidaAction({ numero, hastaId })).ok;
    } catch {
      // Red caída: cuenta como un fallo.
    }
    if (!ok) pendiente = Math.max(pendiente, hastaId);
    else if (hastaId >= pendiente) pendiente = 0;
  }
  return {
    async leer(e) {
      const r = await leerMensajesAction({ numero, ...e });
      if (r.ok && pendiente > 0) void marcar(pendiente);
      return r.ok ? { ok: true, datos: vistaDeClienta(r.pagina, numero) } : fallo(r);
    },
    async enviar(e) {
      const r = await enviarMensajeAction({ numero, ...e });
      return r.ok ? { ok: true, datos: { mensajeId: r.mensajeId } } : fallo(r);
    },
    async prepararFoto(e) {
      const r = await prepararFotoAction({ numero, ...e });
      return r.ok ? { ok: true, datos: { ruta: r.ruta, token: r.token } } : fallo(r);
    },
    async confirmarFoto(ruta) {
      const r = await confirmarFotoAction({ numero, ruta });
      return r.ok ? { ok: true, datos: { fotoId: r.fotoId } } : fallo(r);
    },
    marcarLeida: marcar,
    urlFoto(fotoId) {
      return numero
        ? `/pedido/${encodeURIComponent(numero)}/mensajes/foto/${fotoId}`
        : `/cuenta/mensajes/foto/${fotoId}`;
    },
  };
}

export function canalDe(clave: ClaveCanal): CanalChat {
  return clave.lado === "panel" ? canalPanel(clave.conversacionId) : canalClienta(clave.numero);
}

/** Una acción del panel que rechaza (red caída u origen ajeno) llega a la vista como un error más. */
async function seguroPanel<T>(accion: Promise<RespuestaCanal<T>>): Promise<RespuestaCanal<T>> {
  try {
    return await accion;
  } catch {
    return { ok: false, codigo: "ERROR_DESCONOCIDO", error: mensajeDeError(null) };
  }
}

/**
 * El canal del panel (P4·T4; contrato 5.9): las acciones de acciones-chat-panel.ts con la sesión del personal.
 * `leer` convierte con vistaDePanel; `pedido` es el id del pedido marcado; las fotos se ven por la ruta del
 * panel, que firma con la sesión.
 */
export function canalPanel(conversacionId: string): CanalChat {
  // La marca más alta que falló (0, ninguna). Como en canalClienta, la reintenta la siguiente lectura buena:
  // si se queda sin marcar, sale el correo «Tienes un mensaje nuevo» a la tienda aunque ya lo leyeron (diseño 9).
  let pendiente = 0;
  async function marcar(hastaId: number) {
    // Nunca falla a la vista: seguroPanel vuelve un rechazo un error más.
    const r = await seguroPanel(marcarLeidaPanelAction({ conversacionId, hastaId }));
    if (!r.ok) pendiente = Math.max(pendiente, hastaId);
    else if (hastaId >= pendiente) pendiente = 0;
  }
  return {
    async leer(e) {
      const r = await seguroPanel(
        leerConversacionPanelAction({ id: conversacionId, desdeId: e.desdeId, antesId: e.antesId }),
      );
      if (r.ok && pendiente > 0) void marcar(pendiente);
      return r.ok ? { ok: true, datos: vistaDePanel(r.datos) } : r;
    },
    enviar: (e) =>
      seguroPanel(
        enviarMensajePanelAction({
          conversacionId,
          pedidoId: e.pedido,
          texto: e.texto,
          fotos: e.fotos,
          vistoHasta: e.vistoHasta,
        }),
      ),
    prepararFoto: (e) => seguroPanel(prepararFotoPanelAction({ conversacionId, mime: e.mime, tamano: e.tamano })),
    confirmarFoto: (ruta) => seguroPanel(confirmarFotoPanelAction({ conversacionId, ruta })),
    marcarLeida: marcar,
    urlFoto: (fotoId) => `/panel/mensajes/foto/${fotoId}`,
  };
}
