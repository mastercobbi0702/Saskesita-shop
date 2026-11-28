import type { Metadata } from "next";
import Header from "@/components/tienda/Header";
import Footer from "@/components/tienda/Footer";
import { ContenidoLegal } from "@/components/legales/contenido-legal";
import { obtenerContenidoLegal } from "@/lib/datos/legales";

export const metadata: Metadata = {
  title: "Aviso de Privacidad · Saskesita",
  description:
    "Aviso de Privacidad Integral de Saskesita Shop conforme a la LFPDPPP: datos que recabamos, finalidades, transferencias, medidas de seguridad y derechos ARCO.",
  alternates: { canonical: "/legal/aviso-privacidad" },
};

const H2 = "mt-10 font-serif text-[22px] font-medium text-tinta";
const UL = "mt-3 list-disc space-y-2 pl-6";
/* rosa-osc + subrayado permanente: AA de contraste sobre el fondo de página y
   SC 1.4.1 (los enlaces dentro de párrafos no se distinguen solo por color). */
const LINK = "text-rosa-osc underline";

// Correos oficiales del aviso (texto del cliente): privacidad/negativa/contacto
// en `administrador@`, ejercicio de derechos ARCO en la cuenta de la tienda.
const EMAIL_PRIVACIDAD = "administrador@saskesitashop.com.mx";
const EMAIL_ARCO = "saskesiita@gmail.com";

/**
 * Aviso de Privacidad. Si la administradora guardó un contenido en
 * `configuracion.legal_aviso_privacidad` (/panel/legales) se renderiza ese
 * texto con el mini-formato; si la clave no existe, se muestra el TEXTO
 * OFICIAL hardcodeado de abajo (fallback: el aviso original nunca desaparece).
 */
export default async function AvisoPrivacidadPage() {
  const contenido = await obtenerContenidoLegal("legal_aviso_privacidad");

  return (
    <>
      <Header />
      <main id="contenido" tabIndex={-1} className="flex-1">
        <article className="mx-auto max-w-[820px] px-7 py-12 text-[#4a463f] leading-relaxed">
          <p className="mb-2 text-[12px] uppercase tracking-[0.3em] text-dorado-osc">
            Legal
          </p>
          <h1 className="font-serif text-[34px] font-medium text-tinta">
            Aviso de Privacidad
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

/** Texto oficial del Aviso de Privacidad Integral (LFPDPPP), tal como se firmó. */
function ContenidoOficial() {
  return (
    <>
      <p className="mt-8">
        En cumplimiento con lo dispuesto por el artículo 16, segundo párrafo de
        la Constitución Política de los Estados Unidos Mexicanos y los artículos
        11, 12, 13, 14, 15 y demás aplicables de la{" "}
        <strong>
          Ley Federal de Protección de Datos Personales en Posesión de los
          Particulares
        </strong>{" "}
        (LFPDPPP), <strong>Saskesita Shops</strong>, con domicilio en Vicente
        Guerrero #96, pone a su disposición el presente Aviso de Privacidad
        Integral.
      </p>
      <p className="mt-3">
        Saskesita Shops, en su carácter de responsable del tratamiento y
        resguardo de sus datos personales, con domicilio en Vicente Guerrero
        #96, se encargará del tratamiento, resguardo y protección conforme a lo
        establecido en el marco normativo aplicable.
      </p>

      <h2 className={H2}>Datos personales que recabamos</h2>
      <ul className={UL}>
        <li>
          <strong>Datos de contacto:</strong> nombre, correo electrónico,
          teléfono y dirección.
        </li>
      </ul>
      <p className="mt-3">
        No recabamos datos personales sensibles de manera habitual. En caso de
        llegar a requerirlos, se solicitará consentimiento expreso y por
        escrito.
      </p>

      <h2 className={H2}>Finalidades necesarias (primarias)</h2>
      <p className="mt-3">
        Los datos personales recabados serán utilizados para las siguientes
        finalidades primarias, necesarias para la prestación del servicio:
      </p>
      <ul className={UL}>
        <li>
          Procesar los pedidos y, así mismo, realizar los envíos
          correspondientes de nuestros productos.
        </li>
      </ul>

      <h2 className={H2}>Finalidades secundarias</h2>
      <ul className={UL}>
        <li>Enviar comunicaciones de marketing, encuestas o invitaciones.</li>
        <li>Remitir promociones o información de la empresa.</li>
        <li>Suscripción y envío de nuestro newsletter.</li>
      </ul>
      <p className="mt-3">
        Si usted no desea que sus datos personales sean tratados para estas
        finalidades, puede manifestar su negativa enviando un correo electrónico
        a{" "}
        <a className={LINK} href={`mailto:${EMAIL_PRIVACIDAD}`}>
          {EMAIL_PRIVACIDAD}
        </a>
        . La negativa al uso de sus datos para estas finalidades no será motivo
        para negarle los servicios y productos que solicita o contrata con
        Saskesita Shops.
      </p>

      <h2 className={H2}>Principios del tratamiento</h2>
      <p className="mt-3">
        El tratamiento de datos personales en Saskesita Shops se rige por los
        principios de licitud, consentimiento, información, calidad, finalidad,
        lealtad, proporcionalidad, seguridad y responsabilidad, garantizando
        siempre el respeto a la privacidad y a los derechos humanos.
      </p>

      <h2 className={H2}>Transferencias de datos</h2>
      <p className="mt-3">
        Sus datos personales no serán compartidos ni transferidos con terceros
        sin su consentimiento, salvo por mandato legal o para el cumplimiento de
        obligaciones contractuales. Cuando compartimos sus datos con terceros
        (nacionales o extranjeros), estos deben respetar el mismo aviso de
        privacidad y finalidades que usted aceptó, cumpliendo las mismas
        obligaciones establecidas.
      </p>
      <p className="mt-3">
        En algunos casos, podemos transferir sus datos sin su consentimiento,
        por ejemplo:
      </p>
      <ul className={UL}>
        <li>Por leyes, tratados o requisitos legales.</li>
        <li>Para atención médica o servicios de salud.</li>
        <li>
          Entre empresas del mismo grupo que sigan las mismas políticas de
          privacidad.
        </li>
        <li>
          Para cumplir contratos, proteger derechos o intereses públicos, o
          procesos judiciales.
        </li>
      </ul>

      <h2 className={H2}>Cookies</h2>
      <p className="mt-3">
        No utilizamos cookies ni tecnologías de rastreo no esenciales. Puede
        gestionar las cookies necesarias desde la configuración de su navegador.
      </p>

      <h2 className={H2}>Medidas de seguridad</h2>
      <p className="mt-3">
        Saskesita Shops ha implementado medidas de seguridad administrativas,
        técnicas y físicas conforme a la LFPDPPP, incluyendo:
      </p>
      <ul className={UL}>
        <li>Contraseñas</li>
        <li>Cifrado</li>
        <li>Acceso restringido</li>
        <li>Antivirus</li>
        <li>Backups</li>
      </ul>

      <h2 className={H2}>Derechos ARCO</h2>
      <p className="mt-3">
        Usted tiene derecho a <strong>acceder</strong>,{" "}
        <strong>rectificar</strong>, <strong>cancelar</strong> u{" "}
        <strong>oponerse</strong> al tratamiento de sus datos personales
        (derechos ARCO), conforme a lo dispuesto en los artículos 22 al 27 de la
        LFPDPPP. Para ejercer estos derechos, deberá enviar una solicitud al
        correo electrónico{" "}
        <a className={LINK} href={`mailto:${EMAIL_ARCO}`}>
          {EMAIL_ARCO}
        </a>{" "}
        o acudir directamente a nuestro domicilio.
      </p>
      <p className="mt-3">Su solicitud deberá contener:</p>
      <ul className={UL}>
        <li>
          Nombre completo de la persona titular y medio para comunicarle la
          respuesta (correo electrónico o domicilio).
        </li>
        <li>
          Descripción clara y precisa de los datos personales respecto de los
          que se busca ejercer alguno de los derechos ARCO.
        </li>
        <li>
          Copia de una identificación oficial vigente de la persona titular o,
          en su caso, de su representante legal, así como el documento que
          acredite dicha representación.
        </li>
      </ul>
      <p className="mt-3">
        Saskesita Shops dará respuesta en un término de{" "}
        <strong>20 días hábiles</strong> a más tardar.
      </p>

      <h2 className={H2}>Consentimiento</h2>
      <p className="mt-3">
        El tratamiento de datos personales se basa en su consentimiento, el cual
        para este caso es tácito (habiendo puesto a su disposición este aviso,
        no se manifiesta oposición).
      </p>

      <h2 className={H2}>Cambios al Aviso de Privacidad</h2>
      <p className="mt-3">
        Nos reservamos el derecho de modificar o actualizar este Aviso de
        Privacidad. Cualquier cambio será notificado a través de nuestra página
        web{" "}
        <a className={LINK} href="https://saskesitashop.com.mx/">
          https://saskesitashop.com.mx/
        </a>{" "}
        o mediante correo electrónico a las personas usuarias registradas.
      </p>

      <h2 className={H2}>Contacto</h2>
      <p className="mt-3">
        Si tiene dudas o desea ejercer sus derechos en materia de protección de
        datos, puede contactarnos en:
      </p>
      <ul className={UL}>
        <li>
          Correo:{" "}
          <a className={LINK} href={`mailto:${EMAIL_PRIVACIDAD}`}>
            {EMAIL_PRIVACIDAD}
          </a>
        </li>
        <li>
          Teléfono:{" "}
          <a className={LINK} href="tel:+527443370833">
            744 337 0833
          </a>
        </li>
        <li>Domicilio: Vicente Guerrero #96, Acapulco de Juárez, Gro.</li>
      </ul>
    </>
  );
}
