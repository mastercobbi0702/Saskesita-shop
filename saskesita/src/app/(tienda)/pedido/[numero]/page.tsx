import type { Metadata } from "next";
import { SinAcceso } from "@/components/pedido/SinAcceso";
import { VistaMiPedido } from "@/components/pedido/VistaMiPedido";
import { obtenerConfigCheckout } from "@/lib/datos/config-publica";
import { leerMiPedido } from "@/lib/mi-pedido/leer";

export const metadata: Metadata = {
  title: "Mi pedido · Saskesita",
  robots: { index: false, follow: false },
};

/**
 * «Mi pedido» por enlace privado (cookie `sk_token` de esta ruta) o por la
 * sesión de la dueña del pedido (spec §4). Sin acceso no se muestra nada del
 * pedido: solo cómo recuperarlo.
 */
export default async function MiPedidoPage({ params }: { params: Promise<{ numero: string }> }) {
  const { numero } = await params;
  const [{ mi, haySesion }, config] = await Promise.all([leerMiPedido(numero), obtenerConfigCheckout()]);
  if (!mi) return <SinAcceso numero={numero} whatsapp={config.contacto?.whatsapp ?? null} />;
  return <VistaMiPedido mi={mi} config={config} contexto="enlace" haySesion={haySesion} />;
}
