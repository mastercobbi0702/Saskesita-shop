import type { Metadata } from "next";
import { SinAcceso } from "@/components/pedido/SinAcceso";
import { VistaMiPedido } from "@/components/pedido/VistaMiPedido";
import { leerChatClienta } from "@/lib/chat/leer";
import { esClaveBorrador, textoBorrador } from "@/lib/chat/reglas";
import { obtenerConfigCheckout } from "@/lib/datos/config-publica";
import { leerMiPedido } from "@/lib/mi-pedido/leer";

export const metadata: Metadata = {
  title: "Mi pedido · Saskesita",
  robots: { index: false, follow: false },
};

/**
 * «Mi pedido» por enlace privado (cookie `sk_token` de esta ruta) o por la
 * sesión de la dueña del pedido (spec §4). Sin acceso no se muestra nada del
 * pedido: solo cómo recuperarlo. Con la tienda encendida lee también el chat
 * (diseño 4.2); `?escribir=` solo acepta las claves de BORRADORES (diseño 7.4).
 */
export default async function MiPedidoPage({
  params,
  searchParams,
}: {
  params: Promise<{ numero: string }>;
  searchParams: Promise<{ escribir?: string }>;
}) {
  const [{ numero }, { escribir }] = await Promise.all([params, searchParams]);
  const [{ mi, haySesion }, config] = await Promise.all([leerMiPedido(numero), obtenerConfigCheckout()]);
  if (!mi) return <SinAcceso numero={numero} whatsapp={config.contacto?.whatsapp ?? null} />;
  const chat = config.pedidoConfiableActivo ? await leerChatClienta(numero) : null;
  const borrador = esClaveBorrador(escribir) ? textoBorrador(escribir, mi.numero) : null;
  return (
    <VistaMiPedido mi={mi} config={config} contexto="enlace" haySesion={haySesion} chat={chat} borrador={borrador} />
  );
}
