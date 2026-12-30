import type { Metadata } from "next";
import { Conversacion } from "@/components/chat/Conversacion";
import { leerChatClienta } from "@/lib/chat/leer";
import { esClaveBorrador, textoBorrador } from "@/lib/chat/reglas";
import type { PaginaClienta } from "@/lib/chat/tipos";
import { vistaDeClienta } from "@/lib/chat/vista";
import { enlaceWhatsApp } from "@/lib/contacto";
import { obtenerConfigCheckout } from "@/lib/datos/config-publica";
import { leerMiPedido } from "@/lib/mi-pedido/leer";

export const metadata: Metadata = {
  title: "Mensajes · Saskesita",
};

const VACIA: PaginaClienta = { conversacion: null, mensajes: [], hay_anteriores: false };
const CAJA = "overflow-hidden rounded-[16px] border border-linea bg-white";
const CABEZA = "border-b border-linea bg-crema px-6 py-4";

/**
 * «Mi cuenta → Mensajes» (diseño 4.1 y 4.4; contrato 5.9): una conversación por cuenta. La protege el
 * layout de la cuenta (sin sesión, a /login). `?pedido=` se revisa con la sesión antes de marcarlo;
 * `?escribir=` solo acepta las claves de BORRADORES.
 */
export default async function MensajesPage({
  searchParams,
}: {
  searchParams: Promise<{ pedido?: string; escribir?: string }>;
}) {
  const [{ pedido, escribir }, config] = await Promise.all([searchParams, obtenerConfigCheckout()]);

  if (!config.pedidoConfiableActivo) {
    const wa = enlaceWhatsApp(config.contacto?.whatsapp ?? null);
    return (
      <section aria-labelledby="mensajes-titulo" className={CAJA}>
        <h1 id="mensajes-titulo" className={`${CABEZA} font-serif text-[22px] text-tinta`}>
          Mensajes
        </h1>
        <div className="px-6 py-5 text-[14px] text-tinta">
          <p>Muy pronto podrás escribirnos aquí. Mientras, escríbenos por WhatsApp.</p>
          {wa ? (
            <a href={wa} target="_blank" rel="noopener noreferrer" className="mt-3 inline-block font-semibold underline">
              Escribir por WhatsApp
            </a>
          ) : null}
        </div>
      </section>
    );
  }

  const [chat, revisado] = await Promise.all([
    leerChatClienta(null),
    typeof pedido === "string" && pedido !== "" ? leerMiPedido(pedido, { soloSesion: true }) : null,
  ]);
  const numero = revisado?.mi?.numero ?? null;
  // Con número nulo no llega { enCuenta: true }; null (la lectura falló) da la conversación vacía (D40).
  const pagina = chat && !("enCuenta" in chat) ? chat : VACIA;
  const borrador = esClaveBorrador(escribir) ? textoBorrador(escribir, numero) : null;

  return (
    <section aria-labelledby="mensajes-titulo" className={CAJA}>
      <div className={CABEZA}>
        <h1 id="mensajes-titulo" className="font-serif text-[22px] text-tinta">
          Mensajes con Saskesita
        </h1>
        {config.horario ? <p className="mt-1 text-[13px] text-gris">Contestamos {config.horario}</p> : null}
      </div>
      <div className="px-6 py-5">
        <Conversacion
          clave={{ lado: "clienta", numero: null }}
          inicial={vistaDeClienta(pagina, null)}
          pedidoInicial={numero}
          borrador={borrador}
        />
      </div>
    </section>
  );
}
