import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import {
  obtenerConfigCheckout,
  obtenerMiSaldoDisponible,
} from "@/lib/datos/pedidos";
import { mercadoPagoActivo } from "@/lib/pagos/mercadopago";
import FormularioCheckout from "./_componentes/formulario-checkout";

export const metadata: Metadata = {
  title: "Pago · Saskesita",
};

export default async function CheckoutPage() {
  const [config, saldoDisponible] = await Promise.all([
    obtenerConfigCheckout(),
    obtenerMiSaldoDisponible(),
  ]);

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
              priority
              className="h-12 w-auto"
            />
          </Link>
          <span className="text-[12.5px] text-gris">
            🔒 Pago <b className="text-dorado-osc">seguro</b>
          </span>
        </div>
      </header>

      <main className="flex-1">
        <div className="mx-auto max-w-[1100px] px-7">
          <FormularioCheckout
            config={config}
            saldoDisponible={saldoDisponible}
            mercadoPagoActivo={mercadoPagoActivo()}
          />
        </div>
      </main>
    </>
  );
}
