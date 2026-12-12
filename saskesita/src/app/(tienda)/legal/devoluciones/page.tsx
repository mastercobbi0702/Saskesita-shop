import type { Metadata } from "next";
import { ContenidoLegal } from "@/components/legales/contenido-legal";
import { QuienTeVende } from "@/components/legal/QuienTeVende";
import { obtenerContenidoLegal } from "@/lib/datos/legales";
import { obtenerConfigCheckout } from "@/lib/datos/config-publica";
import { obtenerTerminos } from "@/lib/datos/terminos";
import { enlaceWhatsApp } from "@/lib/contacto";
import { datosLegales } from "@/lib/legales/datos-legales";

export async function generateMetadata(): Promise<Metadata> {
  const config = await obtenerConfigCheckout();
  return config.pedidoConfiableActivo
    ? {
        title: "Cancelaciones, devoluciones y reembolsos · Saskesita",
        description: "Cómo cancelar tu compra, devolver una pieza y recibir tu reembolso en la tienda web de Saskesita.",
        alternates: { canonical: "/legal/devoluciones" },
      }
    : {
        title: "Devoluciones y Garantía · Saskesita",
        description:
          "Política de devoluciones y garantía de Saskesita Shop: preventas y saldo a favor, artículos sellados, defectos visibles y daños de paquetería.",
        alternates: { canonical: "/legal/devoluciones" },
      };
}

const H2 = "mt-10 font-serif text-[22px] font-medium text-tinta";

/**
 * Política de cancelaciones, devoluciones y reembolsos.
 * - Con la tienda encendida (fase 3): «versión fase 3» de docs/legal §2 con los
 *   datos de la dueña y «Quién te vende» arriba (A.5). El texto editable viejo
 *   no se usa: promete «no cuentan con garantía» (cambio 16 del borrador).
 * - Sin ella: el texto editable `legal_devoluciones` o el oficial de hoy.
 */
export default async function DevolucionesPage() {
  const config = await obtenerConfigCheckout();

  if (config.pedidoConfiableActivo) {
    const vigente = await obtenerTerminos(null);
    // Carga perezosa: el texto de docs/legal pesa y solo lo usa la tienda encendida (presupuesto de rendimiento).
    const { politicaFase3 } = await import("@/lib/legales/politica-fase3");
    const texto = politicaFase3(datosLegales(config, vigente?.publicado_en ?? null));
    return (
      <article className="mx-auto max-w-[820px] px-7 py-12 text-[#4a463f] leading-relaxed">
        <p className="mb-2 text-[12px] uppercase tracking-[0.3em] text-dorado-osc">Legal</p>
        <h1 className="font-serif text-[34px] font-medium text-tinta">Cancelaciones, devoluciones y reembolsos</h1>
        <div className="mt-5">
          <QuienTeVende config={config} />
        </div>
        <div className="mt-5">
          <ContenidoLegal contenido={texto} />
        </div>
      </article>
    );
  }

  const contenido = await obtenerContenidoLegal("legal_devoluciones");

  return (
    <>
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
