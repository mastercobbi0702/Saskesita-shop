import type { Metadata } from "next";
import Header from "@/components/tienda/Header";
import Footer from "@/components/tienda/Footer";
import { ContenidoLegal } from "@/components/legales/contenido-legal";
import { obtenerContenidoLegal } from "@/lib/datos/legales";
import { obtenerConfigCheckout } from "@/lib/datos/config-publica";
import { enlaceWhatsApp } from "@/lib/contacto";

export const metadata: Metadata = {
  title: "Devoluciones y Garantía · Saskesita",
  description:
    "Política de devoluciones y garantía de Saskesita Shop: preventas y saldo a favor, artículos sellados, defectos visibles y daños de paquetería.",
  alternates: { canonical: "/legal/devoluciones" },
};

const H2 = "mt-10 font-serif text-[22px] font-medium text-tinta";

/**
 * Política de devoluciones y garantía. Si la administradora guardó un
 * contenido en `configuracion.legal_devoluciones` (/panel/legales) se
 * renderiza ese texto con el mini-formato; si la clave no existe, se muestra
 * el texto oficial hardcodeado de abajo (alineado con los Términos y
 * Condiciones), que lee WhatsApp y correo de la configuración.
 */
export default async function DevolucionesPage() {
  const contenido = await obtenerContenidoLegal("legal_devoluciones");

  return (
    <>
      <Header />
      <main id="contenido" tabIndex={-1} className="flex-1">
        <article className="mx-auto max-w-[820px] px-7 py-12 text-[#4a463f] leading-relaxed">
          <p className="mb-2 text-[12px] uppercase tracking-[0.3em] text-dorado-osc">
            Legal
          </p>
          <h1 className="font-serif text-[34px] font-medium text-tinta">
            Devoluciones y Garantía
          </h1>
          {contenido ? (
            <div className="mt-5">
              <ContenidoLegal contenido={contenido} />
            </div>
          ) : (
            <ContenidoOficial />
          )}
        </article>
      </main>
      <Footer />
    </>
  );
}

/**
 * Texto oficial de la política (fallback). Es async porque lee el contacto
 * (WhatsApp/correo) de la configuración del checkout, como hasta ahora.
 */
async function ContenidoOficial() {
  const config = await obtenerConfigCheckout();
  const email = config.contacto?.email ?? "saskesiita@gmail.com";
  const whatsapp = config.contacto?.whatsapp ?? "";
  const whatsappHref = enlaceWhatsApp(whatsapp);

  return (
    <>
      <p className="mt-8">
        Por tratarse de coleccionables originales importados, nuestra política
        de garantía y devoluciones tiene condiciones particulares. Te pedimos
        leerlas con atención; forman parte de nuestros{" "}
        <a className="text-rosa-osc underline" href="/legal/terminos">
          Términos y Condiciones
        </a>
        .
      </p>

      <h2 className={H2}>1. Garantía de los artículos</h2>
      <p className="mt-3">
        Nuestros artículos <strong>no cuentan con garantía</strong> en caso de
        algún defecto de fábrica o faltante de pieza, ya que estos vienen
        sellados.
      </p>
      <p className="mt-3">
        Nuestros artículos son previamente revisados al llegar a nuestra tienda
        y, si llegan con algún <strong>defecto visible</strong>, se le notifica
        al cliente, con quien —mediante una negociación— se llega a un acuerdo
        de descuento o cambio.
      </p>

      <h2 className={H2}>2. Estado de las cajas</h2>
      <p className="mt-3">
        El estado de las cajas puede presentar abolladuras o desgaste de manera
        regular; favor de considerarlo al adquirir el artículo, ya que esto{" "}
        <strong>no es motivo de devolución o reembolso</strong>.
      </p>

      <h2 className={H2}>3. Daños de paquetería</h2>
      <p className="mt-3">
        La tienda no se hace responsable por daños ocasionados por las
        paqueterías, así como por el extravío de paquetes.{" "}
        <strong>
          No hay garantía de los artículos por daños de la paquetería.
        </strong>{" "}
        Aun así, te recomendamos tomar fotografías del producto y del empaque al
        recibirlo; nos ayudan a apoyarte en la reclamación ante la paquetería
        cuando corresponda.
      </p>

      <h2 className={H2}>4. Preventas y saldo a favor</h2>
      <p className="mt-3">
        Los anticipos de preventa <strong>no se reembolsan en efectivo</strong>.
        Si cancelas una preventa o no liquidas el saldo dentro del plazo
        establecido, el monto del anticipo se conserva como{" "}
        <strong>saldo a favor</strong> en tu cuenta, que podrás aplicar a una
        compra futura.
      </p>

      <h2 className={H2}>5. Cómo contactarnos</h2>
      <p className="mt-3">
        Si tienes una duda o una situación con tu pedido, escríbenos con tu
        número de pedido y una breve descripción por cualquiera de estos
        canales:
      </p>
      <ul className="mt-3 list-disc space-y-1 pl-6">
        {whatsappHref && (
          <li>
            WhatsApp:{" "}
            <a
              className="text-rosa-osc underline"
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
          <a className="text-rosa-osc underline" href={`mailto:${email}`}>
            {email}
          </a>
          .
        </li>
      </ul>
    </>
  );
}
