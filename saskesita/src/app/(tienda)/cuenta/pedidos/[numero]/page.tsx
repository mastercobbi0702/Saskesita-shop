import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { VistaMiPedido } from "@/components/pedido/VistaMiPedido";
import { obtenerConfigCheckout } from "@/lib/datos/config-publica";
import { leerMiPedido } from "@/lib/mi-pedido/leer";

export const metadata: Metadata = {
  title: "Detalle de pedido · Saskesita",
};

/**
 * Detalle de UN pedido de la clienta con sesión (spec §4 «En la cuenta»): la
 * misma vista de «Mi pedido», leída con la sesión (no con el enlace). Si el
 * pedido no es suyo, `mi_pedido` devuelve null y se responde 404.
 */
export default async function DetallePedidoPage({
  params,
}: {
  params: Promise<{ numero: string }>;
}) {
  const { numero } = await params;
  const [{ mi }, config] = await Promise.all([
    leerMiPedido(numero, { soloSesion: true }),
    obtenerConfigCheckout(),
  ]);
  if (!mi) notFound();

  return (
    <>
      <Link
        href="/cuenta"
        className="mb-5 inline-block text-[13px] text-gris transition-colors hover:text-rosa-vivo"
      >
        ← Volver a mis pedidos
      </Link>
      <VistaMiPedido mi={mi} config={config} contexto="cuenta" haySesion />
    </>
  );
}
