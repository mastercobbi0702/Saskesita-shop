import type { Metadata } from "next";
import Header from "@/components/tienda/Header";
import Footer from "@/components/tienda/Footer";
import { obtenerConfigCheckout } from "@/lib/datos/config-publica";
import { enlaceWhatsApp } from "@/lib/contacto";

export const metadata: Metadata = {
  title: "Contacto · Saskesita",
  description:
    "Contáctanos por WhatsApp o correo. Coleccionables japoneses desde Acapulco para todo México.",
  alternates: { canonical: "/contacto" },
};

/**
 * Página de contacto: muestra los datos reales de la configuración
 * (WhatsApp, correo y ciudad) y un enlace directo a WhatsApp.
 */
export default async function ContactoPage() {
  const config = await obtenerConfigCheckout();
  const whatsapp = config.contacto?.whatsapp ?? "";
  const email = config.contacto?.email ?? "";
  const ciudad = config.contacto?.ciudad ?? "Acapulco, México";
  // null si el número no está configurado o es el marcador del seed.
  const whatsappHref = enlaceWhatsApp(whatsapp);

  return (
    <>
      <Header />
      <main id="contenido" tabIndex={-1} className="flex-1">
        <article className="mx-auto max-w-[820px] px-7 py-12 text-[#4a463f] leading-relaxed">
          <p className="mb-2 text-[12px] uppercase tracking-[0.3em] text-dorado-osc">
            Hablemos
          </p>
          <h1 className="font-serif text-[34px] font-medium text-tinta">
            Contacto
          </h1>
          <p className="mt-3 text-gris">
            Estamos para resolver tus dudas sobre productos, preventas y
            pedidos. Te respondemos lo antes posible.
          </p>

          <div className="mt-8 space-y-4">
            {whatsappHref && (
              <div className="rounded-[6px] border border-linea bg-crema p-5">
                <h2 className="font-serif text-[18px] font-medium text-tinta">
                  WhatsApp
                </h2>
                <p className="mt-1">{whatsapp}</p>
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-3 inline-block rounded-[2px] bg-dorado px-[18px] py-[9px] text-[13px] tracking-[0.04em] text-tinta transition-colors hover:bg-dorado-osc hover:text-white"
                >
                  💬 Escríbenos por WhatsApp
                </a>
              </div>
            )}

            {email && (
              <div className="rounded-[6px] border border-linea bg-crema p-5">
                <h2 className="font-serif text-[18px] font-medium text-tinta">
                  Correo
                </h2>
                <p className="mt-1">
                  <a
                    className="text-dorado-osc underline underline-offset-2 hover:text-tinta"
                    href={`mailto:${email}`}
                  >
                    {email}
                  </a>
                </p>
              </div>
            )}

            <div className="rounded-[6px] border border-linea bg-crema p-5">
              <h2 className="font-serif text-[18px] font-medium text-tinta">
                Ubicación
              </h2>
              <p className="mt-1">{ciudad}</p>
              <p className="mt-1 text-sm text-gris">
                Coleccionables japoneses, desde Acapulco para todo México.
              </p>
            </div>
          </div>

          <p className="mt-10 text-gris">
            ¿Buscas información sobre envíos, pagos o preventas? Visita la
            página de{" "}
            <a
              className="text-dorado-osc underline underline-offset-2 hover:text-tinta"
              href="/ayuda"
            >
              Ayuda
            </a>
            .
          </p>
        </article>
      </main>
      <Footer />
    </>
  );
}
