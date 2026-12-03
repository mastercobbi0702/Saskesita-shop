import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import {
  obtenerConfigCheckout,
  obtenerMiSaldoDisponible,
} from "@/lib/datos/pedidos";
import { mercadoPagoActivo } from "@/lib/pagos/mercadopago";
import SellosPago from "@/components/tienda/SellosPago";
import { QuienTeVende } from "@/components/legal/QuienTeVende";
import { AvisoSimplificado } from "@/components/legal/AvisoSimplificado";
import FormularioCheckout from "./_componentes/formulario-checkout";
import Icono from "@/components/ui/Icono";

export const metadata: Metadata = {
  title: "Pago · Saskesita",
  // Página transaccional: no debe aparecer en buscadores.
  robots: { index: false, follow: false },
};

export default async function CheckoutPage() {
  const [config, saldoDisponible] = await Promise.all([
    obtenerConfigCheckout(),
    obtenerMiSaldoDisponible(),
  ]);
  // Un solo cálculo del flag para los sellos y el formulario: token y bandera
  // (`mercadopago.activo`); si falta alguno, MP no se ofrece y la publicidad se ajusta sola.
  const mpActivo = mercadoPagoActivo(config);

  return (
    <>
      {/* Encabezado mínimo de pago */}
      <header className="border-b border-linea bg-crema">
        <div className="mx-auto flex max-w-[1100px] items-center justify-between px-7 py-[16px]">
          <Link href="/" aria-label="Saskesita · Inicio">
            <Image
              src="/logo.png"
              alt="Saskesita"
              width={48}
              height={48}
              preload
              className="h-12 w-auto"
            />
          </Link>
          <div className="flex flex-col items-end gap-[6px]">
            <span className="text-[12.5px] text-gris">
              <Icono nombre="candado" /> Pago <b className="text-dorado-osc">seguro</b>
            </span>
            {/* Sellos de método de pago: refuerzo de confianza discreto. */}
            <SellosPago mpActivo={mpActivo} className="text-gris" />
          </div>
        </div>
      </header>

      <main id="contenido" tabIndex={-1} className="flex-1">
        <div className="mx-auto max-w-[1100px] px-7">
          <FormularioCheckout
            config={config}
            saldoDisponible={saldoDisponible}
            mercadoPagoActivo={mpActivo}
            quienTeVende={<QuienTeVende config={config} />}
            avisoPrivacidad={
              <AvisoSimplificado contexto="checkout" activo={config.pedidoConfiableActivo} />
            }
          />
        </div>
      </main>
    </>
  );
}
