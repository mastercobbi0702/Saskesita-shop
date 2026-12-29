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
import { vistaDeClienta, type PaginaVista } from "@/lib/chat/vista";

export type ClaveCanal = { lado: "clienta"; numero: string | null };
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
  return canalClienta(clave.numero);
}
