import { CLASES } from "@/app/panel/_componentes/accion-panel";
import type { MensajeConstancia } from "@/lib/chat/tipos";
import { fechaHoraPanel } from "@/lib/comprobantes/revision";

/**
 * «¿Cuál mensaje?» (diseño 7.5 y 17.6): un radio por mensaje de la clienta que sirve de constancia, del más nuevo
 * al más viejo (así llegan de mensajes_para_constancia_panel). No tiene estado: el formulario guarda cuál se eligió
 * y llena su nota con `notaDeMensaje`. Sin "use client" a propósito: recibe una función por props y solo la usan
 * componentes de cliente (cancelar-pedido, preventa-pedido, registrar-devolucion y acciones-esperando), así que
 * corre en el navegador con ellos. «Ver la conversación» abre el chat en otra pestaña; si el mensaje ya se borró
 * no sale aquí (la base solo da los que existen).
 */
export function ElegirMensaje({
  nombre,
  mensajes,
  elegido,
  onElegir,
}: {
  /** `name` de los radios: único en la página (el formulario lo arma con su `useId`). */
  nombre: string;
  mensajes: MensajeConstancia[];
  elegido: number | null;
  onElegir: (m: MensajeConstancia) => void;
}) {
  if (mensajes.length === 0) {
    return <p className="text-xs text-gris">Este pedido no tiene mensajes de la clienta en la tienda web.</p>;
  }
  return (
    <fieldset className="space-y-2">
      <legend className={CLASES.etiqueta}>¿Cuál mensaje?</legend>
      {mensajes.map((m) => (
        <div key={m.id} className="rounded-[10px] border border-linea bg-white p-2 text-xs">
          <label className="flex items-start gap-2">
            <input
              type="radio"
              name={nombre}
              value={m.id}
              checked={elegido === m.id}
              onChange={() => onElegir(m)}
              className="mt-0.5"
            />
            <span className="min-w-0 flex-1">
              <span className="block text-gris">
                {`${fechaHoraPanel(m.creado_en)}${m.sobre_este_pedido ? " · Sobre este pedido" : ""}${
                  m.fotos > 0 ? ` · ${m.fotos === 1 ? "1 foto" : `${m.fotos} fotos`}` : ""
                }`}
              </span>
              <span className="mt-1 line-clamp-3 block whitespace-pre-wrap break-words text-tinta">
                {m.texto.trim() === "" ? "(solo fotos)" : m.texto}
              </span>
            </span>
          </label>
          <a
            href={`/panel/mensajes/${m.conversacion_id}`}
            target="_blank"
            rel="noopener"
            className="mt-1 inline-block text-dorado-osc underline"
          >
            Ver la conversación
          </a>
        </div>
      ))}
    </fieldset>
  );
}
