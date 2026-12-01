import type { Metadata } from "next";
import { obtenerConfigCheckout } from "@/lib/datos/config-publica";
import { UMBRAL_ENVIO_GRATIS_DEFECTO } from "@/lib/constantes";
import ContenidoCarrito from "./_componentes/contenido-carrito";

export const metadata: Metadata = {
  title: "Tu carrito · Saskesita",
  // Página transaccional y personal: fuera del índice de los buscadores.
  robots: { index: false, follow: false },
};

export default async function CarritoPage() {
  // Umbral real de la configuración; si la consulta falla, el respaldo evita
  // que la barra de progreso mienta con un número inventado.
  const config = await obtenerConfigCheckout().catch(() => null);
  const umbralEnvioGratis = config?.umbralEnvioGratis ?? UMBRAL_ENVIO_GRATIS_DEFECTO;

  return (
    <>
        <div className="mx-auto max-w-[1180px] px-7">
          <div className="pb-[6px] pt-[46px] text-center">
            <div className="text-[12px] uppercase tracking-[0.3em] text-dorado-osc">
              Casi listo
            </div>
            <h1 className="mt-2 font-serif text-[38px] font-medium italic">
              Tu carrito
            </h1>
          </div>
          <ContenidoCarrito
            umbralEnvioGratis={umbralEnvioGratis}
            pedidoConfiableActivo={config?.pedidoConfiableActivo ?? false}
          />
        </div>
    </>
  );
}
