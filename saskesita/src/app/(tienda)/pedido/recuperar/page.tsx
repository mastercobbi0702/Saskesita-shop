import type { Metadata } from "next";
import { AvisoEnlaceNuevo } from "@/components/pedido/AvisoEnlaceNuevo";
import { FormularioRecuperar } from "@/components/pedido/FormularioRecuperar";
import { leerAvisoEnlaceNuevo, leerTokenViejo } from "@/lib/acceso/cookie";
import { obtenerConfigCheckout } from "@/lib/datos/config-publica";
import MascotaTrasCarga from "@/components/tienda/MascotaTrasCarga";

export const metadata: Metadata = {
  title: "Recupera tu pedido · Saskesita",
  robots: { index: false, follow: false },
};

/**
 * Recuperación del enlace de «Mi pedido» (spec §4). Llega aquí `/p/<token>`
 * con un token vencido (`?motivo=vencido`, con la cookie corta), «Genera uno
 * nuevo» de «Mi pedido» (con el aviso corto de un solo uso; B7-ter T2, [14]: ya
 * no con `?motivo=nuevo`, que cualquiera podía armar) o la clienta desde
 * «Recuperar mi enlace».
 */
export default async function RecuperarPage({
  searchParams,
}: {
  searchParams: Promise<{ motivo?: string; numero?: string }>;
}) {
  const sp = await searchParams;
  const [config, viejo, avisoNuevo] = await Promise.all([
    obtenerConfigCheckout(),
    leerTokenViejo(),
    leerAvisoEnlaceNuevo(),
  ]);
  // B7-ter T2 ([14]): solo con la tienda activa (antes, ese correo sale descartado).
  const enlaceNuevo = config.pedidoConfiableActivo && avisoNuevo !== null;
  return (
    <div className="mx-auto max-w-[560px] px-4 py-10 sm:px-7">
      {/* «Al teléfono» (Sección 3 §5): consultar el pedido. */}
      <div className="flex items-center gap-4">
        <span className="relative block h-[72px] w-[72px] shrink-0">
          <MascotaTrasCarga momento="telefono" tamano={72} chispas={false} className="inset-0" />
        </span>
        <h1 className="font-serif text-[30px] font-medium italic text-tinta">Recupera tu pedido</h1>
      </div>
      {/* B7-bis T4: viene de «¿Compartiste este enlace? Genera uno nuevo» (SeguridadEnlace). */}
      <AvisoEnlaceNuevo mostrar={enlaceNuevo} />
      {sp.motivo === "vencido" && !enlaceNuevo ? (
        <p className="mt-3 text-[14px] text-tinta">
          Tu enlace ya no funciona: venció o lo reemplazaste por uno nuevo.
        </p>
      ) : null}
      <p className="mb-6 mt-3 text-[14px] text-gris">
        Escribe tu número de pedido y el correo con el que compraste. Te enviamos un código para abrirlo.
      </p>
      <FormularioRecuperar
        numeroInicial={sp.numero ?? (enlaceNuevo ? avisoNuevo : "")}
        // Con el enlace nuevo ya en camino no se ofrece otro por un enlace vencido de antes.
        enlaceVencido={Boolean(viejo) && !enlaceNuevo}
        activo={config.pedidoConfiableActivo}
        whatsapp={config.contacto?.whatsapp ?? null}
      />
    </div>
  );
}
