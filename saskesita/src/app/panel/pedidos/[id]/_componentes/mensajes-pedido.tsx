import Link from "next/link";
import { EscribirleClienta } from "@/app/panel/_componentes/escribirle-clienta";
import { textoFotos } from "@/lib/chat/bandeja";
import type { MensajeDePedido, MensajesDePedido } from "@/lib/chat/tipos";
import { fechaHoraPanel } from "@/lib/comprobantes/revision";

const SECCION = "rounded-md border border-linea bg-white p-6";
const TITULO = "mb-4 font-serif text-lg text-tinta";

/** Quién lo escribió, como lo firma la conversación del panel (vistaDePanel). */
function quien(m: MensajeDePedido): string {
  if (m.autor === "clienta") return "La clienta";
  return m.personal_nombre ? `Saskesita · contestó ${m.personal_nombre}` : "Saskesita";
}

/**
 * «Mensajes de este pedido» (diseño 5.5): los 5 más recientes marcados con el pedido (de invitada, los de su
 * conversación). Uno con solo fotos dice «Foto» o «2 fotos»: las fotos se ven al abrir la conversación. Con la
 * tienda apagada no sale «Escribirle a la clienta».
 */
export function MensajesPedido({
  datos,
  pedidoId,
  encendida,
}: {
  datos: MensajesDePedido | null;
  pedidoId: string;
  encendida: boolean;
}) {
  return (
    <section aria-labelledby="titulo-mensajes-pedido" className={SECCION}>
      <h2 id="titulo-mensajes-pedido" className={TITULO}>
        Mensajes de este pedido
      </h2>
      {datos === null ? (
        <p className="text-sm text-gris">No se pudieron leer los mensajes de este pedido.</p>
      ) : datos.mensajes.length === 0 ? (
        <p className="text-sm text-gris">Todavía no hay mensajes sobre este pedido.</p>
      ) : (
        <ol className="space-y-3 text-sm">
          {datos.mensajes.map((m) => (
            <li key={m.id}>
              <p className="text-xs text-gris">
                {quien(m)} · {fechaHoraPanel(m.creado_en)}
              </p>
              {m.texto ? (
                <p className="whitespace-pre-wrap break-words text-tinta">
                  {m.texto}
                  {m.fotos > 0 ? <span className="text-gris"> · {textoFotos(m.fotos)}</span> : null}
                </p>
              ) : (
                <p className="text-gris">{textoFotos(m.fotos)}</p>
              )}
            </li>
          ))}
        </ol>
      )}
      <div className="mt-4 flex flex-wrap items-start gap-3">
        {datos?.conversacion_id ? (
          <Link
            href={`/panel/mensajes/${datos.conversacion_id}?pedido=${encodeURIComponent(pedidoId)}`}
            className="py-1.5 text-sm text-dorado-osc hover:underline"
          >
            Abrir la conversación
          </Link>
        ) : null}
        {encendida ? <EscribirleClienta clienteId={null} pedidoId={pedidoId} /> : null}
      </div>
    </section>
  );
}
