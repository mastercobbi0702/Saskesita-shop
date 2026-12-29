import Link from "next/link";
import { Conversacion } from "@/components/chat/Conversacion";
import type { ChatDeMiPedido, PaginaClienta } from "@/lib/chat/tipos";
import { vistaDeClienta } from "@/lib/chat/vista";

/**
 * «Mensajes con la tienda» en «Mi pedido» por enlace (diseño 4.2; contrato 5.9). De servidor: la
 * conversación es de cliente y lee con sus acciones. El pedido de una cuenta manda a «Mi cuenta → Mensajes»
 * (CHAT_EN_TU_CUENTA): una cuenta tiene una sola conversación.
 */
const SECCION = "mb-[22px] scroll-mt-6 overflow-hidden rounded-[16px] border border-linea bg-white";
const CABEZA = "border-b border-linea bg-crema px-6 py-4 font-serif text-[18px] text-tinta";

/** La sección id="mensajes" «Mensajes con la tienda» de «Mi pedido» (enlace). */
export function SeccionMensajesPedido({
  numero,
  chat,
  borrador,
  horario,
}: {
  numero: string;
  chat: ChatDeMiPedido;
  borrador: string | null;
  horario: string | null;
}) {
  return (
    <section id="mensajes" aria-labelledby="mensajes-titulo" className={SECCION}>
      <h2 id="mensajes-titulo" className={CABEZA}>
        Mensajes con la tienda
      </h2>
      <div className="px-6 py-5">
        {"enCuenta" in chat ? (
          <p className="text-[14px] text-tinta">
            Este pedido es de una cuenta.{" "}
            <Link href={`/cuenta/mensajes?pedido=${encodeURIComponent(numero)}`} className="font-semibold underline">
              Escríbenos desde Mi cuenta → Mensajes
            </Link>
          </p>
        ) : (
          <>
            {horario ? <p className="mb-4 text-[13px] text-gris">Contestamos {horario}</p> : null}
            <Conversacion
              clave={{ lado: "clienta", numero }}
              inicial={vistaDeClienta(chat, numero)}
              borrador={borrador}
            />
          </>
        )}
      </div>
    </section>
  );
}

/** «Saskesita te contestó · Leer» (o «Saskesita te escribió · Leer» si `clienta_escribio` es falso), a #mensajes. Nulo sin nada por leer. */
export function AvisoMensajesPedido({ pagina }: { pagina: PaginaClienta }) {
  const c = pagina.conversacion;
  if (!c || c.sin_leer <= 0) return null;
  return (
    <p className="mb-4 rounded-[12px] border border-[#BFDCC4] bg-[#E6F1E8] px-4 py-3 text-[13.5px] text-verde-osc">
      {c.clienta_escribio ? "Saskesita te contestó" : "Saskesita te escribió"} ·{" "}
      <a href="#mensajes" className="font-semibold underline">
        Leer
      </a>
    </p>
  );
}
