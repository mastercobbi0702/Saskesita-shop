import type { Metadata } from "next";
import Header from "@/components/tienda/Header";
import Footer from "@/components/tienda/Footer";
import { obtenerConfigCheckout } from "@/lib/datos/config-publica";
import { mercadoPagoActivo } from "@/lib/pagos/mercadopago";
import { pesos } from "@/lib/formato";

export const metadata: Metadata = {
  title: "Ayuda · Saskesita",
  description:
    "Cómo comprar en Saskesita, envíos y pagos (Estafeta, FedEx, Correos), métodos de pago y preguntas frecuentes sobre preventas, tiempos y puntos.",
  alternates: { canonical: "/ayuda" },
};

/**
 * Centro de ayuda: cómo comprar, envíos y pagos, y preguntas frecuentes.
 * Server Component: las tarifas y el umbral de envío gratis se leen de la
 * MISMA configuración que usa el checkout (`obtenerConfigCheckout`, que ya
 * respalda con TARIFAS_ENVIO_DEFECTO/UMBRAL_ENVIO_GRATIS_DEFECTO), para que
 * lo documentado aquí nunca se desincronice de lo que se cobra.
 */
export default async function AyudaPage() {
  const config = await obtenerConfigCheckout();
  const mpActivo = mercadoPagoActivo();
  // Filas de la tabla de tarifas, en el mismo orden que el checkout.
  const filasTarifas = [
    { nombre: "Estafeta", tarifa: config.tarifas.estafeta },
    { nombre: "FedEx", tarifa: config.tarifas.fedex },
    { nombre: "Correos de México", tarifa: config.tarifas.correos },
  ];

  return (
    <>
      <Header />
      <main id="contenido" tabIndex={-1} className="flex-1">
        <article className="mx-auto max-w-[820px] px-7 py-12 text-[#4a463f] leading-relaxed">
          <p className="mb-2 text-[12px] uppercase tracking-[0.3em] text-dorado-osc">
            Estamos para ayudarte
          </p>
          <h1 className="font-serif text-[34px] font-medium text-tinta">
            Ayuda
          </h1>
          <p className="mt-3 text-gris">
            Todo lo que necesitas saber para comprar con confianza en Saskesita.
          </p>

          {/* ── Cómo comprar ── */}
          <h2 className="mt-12 font-serif text-[24px] font-medium text-tinta">
            Cómo comprar
          </h2>
          <ol className="mt-4 list-decimal space-y-2 pl-6">
            <li>
              <strong>Elige</strong> tus coleccionables favoritos en el catálogo
              y selecciona la variante que quieras (talla, color o edición).
            </li>
            <li>
              Agrégalos al <strong>carrito</strong> y revisa cantidades y
              totales.
            </li>
            <li>
              Pasa al <strong>checkout</strong>, captura tu dirección de envío y
              elige paquetería.
            </li>
            <li>
              Realiza el <strong>pago</strong> con el método que prefieras.
              Recibirás la confirmación de tu pedido por correo.
            </li>
          </ol>
          <p className="mt-4">
            En el caso de <strong>preventas</strong>, pagas un anticipo para
            asegurar tu pieza y liquidas el saldo cuando llega a México (tienes
            7 días para hacerlo).
          </p>

          {/* ── Envíos y pagos ── */}
          <h2 className="mt-12 font-serif text-[24px] font-medium text-tinta">
            Envíos y pagos
          </h2>

          <h3 className="mt-5 font-serif text-[18px] font-medium text-tinta">
            Tarifas de envío
          </h3>
          <div className="mt-3 overflow-hidden rounded-[4px] border border-linea">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-crema text-left text-tinta">
                  <th className="px-4 py-2 font-medium">Paquetería</th>
                  <th className="px-4 py-2 font-medium">Tarifa</th>
                </tr>
              </thead>
              <tbody>
                {filasTarifas.map((fila) => (
                  <tr key={fila.nombre} className="border-t border-linea">
                    <td className="px-4 py-2">{fila.nombre}</td>
                    <td className="px-4 py-2">{pesos(fila.tarifa)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3">
            <strong className="text-rosa-osc">Envío gratis</strong> en compras
            desde <strong>{pesos(config.umbralEnvioGratis)} MXN</strong>.
          </p>

          <h3 className="mt-6 font-serif text-[18px] font-medium text-tinta">
            Métodos de pago
          </h3>
          <ul className="mt-3 list-disc space-y-1 pl-6">
            {mpActivo && (
              <li>
                <strong>Mercado Pago:</strong> tarjeta de crédito o débito, meses
                sin intereses (MSI) y pago en efectivo en OXXO.
              </li>
            )}
            <li>
              <strong>Transferencia bancaria:</strong> te mostramos la CLABE y nos
              envías tu comprobante por WhatsApp.
            </li>
            <li>
              <strong>Pago contra entrega:</strong> disponible{" "}
              <strong>solo en Acapulco</strong>.
            </li>
          </ul>

          {/* ── Preguntas frecuentes ── */}
          <h2 className="mt-12 font-serif text-[24px] font-medium text-tinta">
            Preguntas frecuentes
          </h2>

          <div className="mt-4 space-y-5">
            <div>
              <h3 className="font-serif text-[18px] font-medium text-tinta">
                ¿Qué es una preventa?
              </h3>
              <p className="mt-2">
                Es la oportunidad de apartar un producto que aún se está
                importando desde Japón. Pagas un anticipo (30%, 50% o 100% según
                el producto) para asegurar tu pieza y liquidas el saldo cuando
                llega. Cuentas con 7 días para hacerlo desde que te avisamos que
                ya está disponible.
              </p>
            </div>

            <div>
              <h3 className="font-serif text-[18px] font-medium text-tinta">
                ¿Cuánto tarda en llegar mi pedido?
              </h3>
              <p className="mt-2">
                Los productos en existencia se envían en cuanto se confirma el
                pago; el tiempo de entrega depende de la paquetería y de tu
                ubicación. Las preventas llegan a México en la fecha estimada
                del producto y luego se envían a tu domicilio.
              </p>
            </div>

            <div>
              <h3 className="font-serif text-[18px] font-medium text-tinta">
                ¿Cómo funcionan los puntos?
              </h3>
              <p className="mt-2">
                Por cada compra acumulas puntos equivalentes al{" "}
                <strong>1%</strong> de tu gasto. Cada{" "}
                <strong>1 punto equivale a $1 MXN</strong> de descuento que
                puedes aplicar en tus próximas compras.
              </p>
            </div>
          </div>

          <p className="mt-12 text-gris">
            ¿No encontraste lo que buscabas? Escríbenos desde la página de{" "}
            <a className="text-rosa-osc underline" href="/contacto">
              Contacto
            </a>{" "}
            y con gusto te ayudamos.
          </p>
        </article>
      </main>
      <Footer />
    </>
  );
}
