import type { Metadata } from "next";
import Header from "@/components/tienda/Header";
import Footer from "@/components/tienda/Footer";
import { obtenerConfigCheckout } from "@/lib/datos/pedidos";

export const metadata: Metadata = {
  title: "Aviso de Privacidad · Saskesita",
  description:
    "Aviso de Privacidad de Saskesita conforme a la LFPDPPP: datos que recabamos, finalidades, transferencias y derechos ARCO.",
};

/**
 * Aviso de Privacidad (plantilla conforme a la LFPDPPP, México).
 * BORRADOR: debe revisarse con un abogado antes de publicarse en firme.
 * Lee el correo de contacto de la configuración para los derechos ARCO.
 */
export default async function AvisoPrivacidadPage() {
  const config = await obtenerConfigCheckout();
  const email = config.contacto?.email ?? "hola@saskesita.com";

  return (
    <>
      <Header />
      <main className="flex-1">
        <article className="mx-auto max-w-[820px] px-7 py-12 text-[#4a463f] leading-relaxed">
          <p className="mb-2 text-[12px] uppercase tracking-[0.3em] text-dorado-osc">
            Legal
          </p>
          <h1 className="font-serif text-[34px] font-medium text-tinta">
            Aviso de Privacidad
          </h1>
          <p className="mt-3 text-sm italic text-gris">
            Borrador sujeto a revisión legal.
          </p>

          <p className="mt-8">
            En cumplimiento de la{" "}
            <strong>
              Ley Federal de Protección de Datos Personales en Posesión de los
              Particulares
            </strong>{" "}
            (LFPDPPP), su Reglamento y demás disposiciones aplicables en México,
            ponemos a tu disposición el presente Aviso de Privacidad.
          </p>

          <h2 className="mt-10 font-serif text-[22px] font-medium text-tinta">
            1. Identidad y domicilio del responsable
          </h2>
          <p className="mt-3">
            <strong>Saskesita</strong>, tienda en línea de coleccionables
            japoneses operada por <strong>Amairani Zapata Bibiano</strong>, con
            domicilio en <strong>Acapulco de Juárez, Guerrero, México</strong>,
            es responsable del tratamiento, uso y protección de tus datos
            personales conforme al presente aviso.
          </p>

          <h2 className="mt-10 font-serif text-[22px] font-medium text-tinta">
            2. Datos personales que recabamos
          </h2>
          <p className="mt-3">
            Para brindarte nuestros productos y servicios, podemos recabar los
            siguientes datos personales:
          </p>
          <ul className="mt-3 list-disc space-y-1 pl-6">
            <li>Nombre completo.</li>
            <li>Correo electrónico.</li>
            <li>Número de teléfono.</li>
            <li>
              Dirección de envío (calle, número, colonia, ciudad, estado y
              código postal).
            </li>
          </ul>
          <p className="mt-3">
            No recabamos datos personales sensibles. Los datos de tus medios de
            pago son procesados directamente por la pasarela de pago y no se
            almacenan en nuestros sistemas.
          </p>

          <h2 className="mt-10 font-serif text-[22px] font-medium text-tinta">
            3. Finalidades del tratamiento
          </h2>
          <p className="mt-3">
            <strong>Finalidades primarias</strong> (necesarias para la relación
            con nosotros):
          </p>
          <ul className="mt-3 list-disc space-y-1 pl-6">
            <li>Procesar, confirmar y dar seguimiento a tus pedidos.</li>
            <li>Gestionar el envío y la entrega de los productos.</li>
            <li>Brindarte atención al cliente y resolver aclaraciones.</li>
            <li>
              Enviarte avisos relacionados con tu compra (confirmaciones, estado
              del pedido, preventas que liquidas).
            </li>
            <li>Emitir comprobantes y cumplir obligaciones legales.</li>
          </ul>
          <p className="mt-3">
            <strong>Finalidades secundarias</strong> (no necesarias, puedes
            oponerte a ellas): envío de promociones, novedades y avisos de
            preventas. Si no deseas que tus datos se traten para estas
            finalidades, puedes manifestarlo escribiéndonos a{" "}
            <a
              className="text-rosa-vivo hover:underline"
              href={`mailto:${email}`}
            >
              {email}
            </a>
            .
          </p>

          <h2 className="mt-10 font-serif text-[22px] font-medium text-tinta">
            4. Transferencias de datos
          </h2>
          <p className="mt-3">
            Para cumplir con las finalidades anteriores, tus datos pueden ser
            transferidos a terceros estrictamente necesarios para el servicio:
          </p>
          <ul className="mt-3 list-disc space-y-1 pl-6">
            <li>
              <strong>Empresas de paquetería</strong> (por ejemplo Estafeta,
              FedEx o Correos de México), para la entrega de tus pedidos.
            </li>
            <li>
              <strong>Pasarelas y proveedores de pago</strong> (por ejemplo
              Mercado Pago), para procesar las transacciones.
            </li>
            <li>
              Autoridades competentes, cuando exista un requerimiento legal.
            </li>
          </ul>
          <p className="mt-3">
            Estas transferencias no requieren de tu consentimiento conforme al
            artículo 37 de la LFPDPPP, al ser necesarias para el cumplimiento de
            la relación jurídica contigo.
          </p>

          <h2 className="mt-10 font-serif text-[22px] font-medium text-tinta">
            5. Derechos ARCO
          </h2>
          <p className="mt-3">
            Tienes derecho a <strong>Acceder</strong> a tus datos personales,
            <strong> Rectificarlos</strong> cuando sean inexactos,
            <strong> Cancelarlos</strong> cuando consideres que no se requieren
            para las finalidades señaladas y <strong>Oponerte</strong> a su
            tratamiento para fines específicos (derechos ARCO).
          </p>
          <p className="mt-3">
            Para ejercer cualquiera de estos derechos, así como para revocar tu
            consentimiento, envía una solicitud al correo{" "}
            <a
              className="text-rosa-vivo hover:underline"
              href={`mailto:${email}`}
            >
              {email}
            </a>{" "}
            indicando tu nombre, el derecho que deseas ejercer y los datos
            involucrados. Daremos respuesta en los plazos previstos por la ley.
          </p>

          <h2 className="mt-10 font-serif text-[22px] font-medium text-tinta">
            6. Uso de cookies
          </h2>
          <p className="mt-3">
            Nuestro sitio puede utilizar cookies y tecnologías similares para
            recordar tu carrito, mantener tu sesión iniciada y mejorar tu
            experiencia de navegación. Puedes deshabilitar las cookies desde la
            configuración de tu navegador, considerando que algunas funciones
            del sitio podrían dejar de operar correctamente.
          </p>

          <h2 className="mt-10 font-serif text-[22px] font-medium text-tinta">
            7. Cambios al Aviso de Privacidad
          </h2>
          <p className="mt-3">
            Este aviso puede modificarse en cualquier momento para atender
            novedades legislativas, internas o de nuestras prácticas. Las
            actualizaciones estarán disponibles en esta misma página, por lo que
            te recomendamos consultarla periódicamente.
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
