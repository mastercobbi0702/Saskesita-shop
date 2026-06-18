import type { Metadata } from "next";
import Header from "@/components/tienda/Header";
import Footer from "@/components/tienda/Footer";
import { obtenerConfigCheckout } from "@/lib/datos/pedidos";
import { enlaceWhatsApp } from "@/lib/contacto";

export const metadata: Metadata = {
  title: "Devoluciones · Saskesita",
  description:
    "Política de devoluciones de Saskesita: preventas y saldo a favor, daños en tránsito, ventana de solicitud y cómo iniciarla por WhatsApp o correo.",
};

/**
 * Política de devoluciones, basada en las reglas del negocio.
 * BORRADOR: debe revisarse con un abogado antes de publicarse en firme.
 * Lee WhatsApp y correo de la configuración para los canales de contacto.
 */
export default async function DevolucionesPage() {
  const config = await obtenerConfigCheckout();
  const email = config.contacto?.email ?? "hola@saskesita.com";
  const whatsapp = config.contacto?.whatsapp ?? "";
  // null si el número no está configurado o es el marcador del seed.
  const whatsappHref = enlaceWhatsApp(whatsapp);

  return (
    <>
      <Header />
      <main className="flex-1">
        <article className="mx-auto max-w-[820px] px-7 py-12 text-[#4a463f] leading-relaxed">
          <p className="mb-2 text-[12px] uppercase tracking-[0.3em] text-dorado-osc">
            Legal
          </p>
          <h1 className="font-serif text-[34px] font-medium text-tinta">
            Devoluciones
          </h1>
          <p className="mt-3 text-sm italic text-gris">
            Borrador sujeto a revisión legal.
          </p>

          <p className="mt-8">
            Queremos que tu colección llegue perfecta. Aquí te explicamos cómo
            funcionan las devoluciones, los reembolsos y qué hacer si algo no
            salió bien con tu pedido.
          </p>

          <h2 className="mt-10 font-serif text-[22px] font-medium text-tinta">
            1. Preventas y saldo a favor
          </h2>
          <p className="mt-3">
            Los anticipos de preventa{" "}
            <strong>no se reembolsan en efectivo</strong>. Si cancelas una
            preventa o no liquidas el saldo dentro del plazo de 7 días, el monto
            del anticipo se conserva como <strong>saldo a favor</strong> en tu
            cuenta, que podrás aplicar a cualquier compra futura sin fecha de
            caducidad.
          </p>

          <h2 className="mt-10 font-serif text-[22px] font-medium text-tinta">
            2. Daños en tránsito o producto incorrecto
          </h2>
          <p className="mt-3">
            Revisa tu paquete al recibirlo. Si el producto llega dañado por el
            traslado, con defectos de fábrica o no corresponde a lo que pediste,
            te ofreceremos la <strong>reposición</strong> de la pieza o, si no
            fuera posible, un saldo a favor o reembolso según el método de pago.
          </p>
          <p className="mt-3">
            Para agilizar el proceso, toma fotografías del producto y del
            empaque tal como los recibiste; nos ayudan a gestionar la
            reclamación con la paquetería.
          </p>

          <h2 className="mt-10 font-serif text-[22px] font-medium text-tinta">
            3. Ventana para solicitar la devolución
          </h2>
          <p className="mt-3">
            Cuentas con un plazo razonable de{" "}
            <strong>hasta 5 días naturales</strong> a partir de la recepción del
            pedido para reportar daños, defectos o errores. Pasado ese tiempo
            nos resulta difícil verificar el estado original del producto.
          </p>
          <p className="mt-3">
            Por tratarse de coleccionables, no se aceptan devoluciones de
            productos abiertos o usados por simple cambio de opinión, salvo lo
            que la legislación de protección al consumidor establezca.
          </p>

          <h2 className="mt-10 font-serif text-[22px] font-medium text-tinta">
            4. Cómo solicitar una devolución
          </h2>
          <p className="mt-3">
            Escríbenos con tu número de pedido y una breve descripción del
            problema por cualquiera de estos canales:
          </p>
          <ul className="mt-3 list-disc space-y-1 pl-6">
            {whatsappHref && (
              <li>
                WhatsApp:{" "}
                <a
                  className="text-rosa-vivo hover:underline"
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  escríbenos por WhatsApp
                </a>
                .
              </li>
            )}
            <li>
              Correo:{" "}
              <a
                className="text-rosa-vivo hover:underline"
                href={`mailto:${email}`}
              >
                {email}
              </a>
              .
            </li>
          </ul>
          <p className="mt-3">
            Una vez recibida tu solicitud, te indicaremos los siguientes pasos y
            el tiempo estimado de resolución.
          </p>

          <p className="mt-10 text-sm text-gris">
            Última actualización: pendiente de fijar tras la revisión legal.
          </p>
        </article>
      </main>
      <Footer />
    </>
  );
}
