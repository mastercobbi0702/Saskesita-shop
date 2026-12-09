import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ContenidoLegal } from "@/components/legales/contenido-legal";
import { QuienTeVende } from "@/components/legal/QuienTeVende";
import { obtenerContenidoLegal } from "@/lib/datos/legales";
import { obtenerConfigCheckout } from "@/lib/datos/config-publica";
import { obtenerTerminos } from "@/lib/datos/terminos";
import { resolverTerminos } from "@/lib/legales/pagina-terminos";
import { formatearInstante } from "@/lib/fechas";

export const metadata: Metadata = {
  title: "Términos y Condiciones · Saskesita",
  description:
    "Términos y condiciones de compra en la tienda web de Saskesita: preventas, pagos, envíos, cancelaciones y contacto.",
  alternates: { canonical: "/legal/terminos" },
};

const H2 = "mt-10 font-serif text-[22px] font-medium text-tinta";
const UL = "mt-3 list-disc space-y-2 pl-6";

/**
 * Términos y Condiciones.
 * - Con la tienda encendida (fase 3): la versión publicada en
 *   `terminos_versiones`; `?v=<version>` muestra la que aceptó la clienta
 *   (A.3; la enlazan los correos de 3f). Versión mala o inexistente → 404.
 * - Sin ella: el texto editable `legal_terminos` (/panel/legales) o, si no
 *   existe, el TEXTO OFICIAL hardcodeado de abajo (el documento original nunca
 *   desaparece).
 */
export default async function TerminosPage({
  searchParams,
}: {
  searchParams: Promise<{ v?: string | string[] }>;
}) {
  const [{ v }, config] = await Promise.all([searchParams, obtenerConfigCheckout()]);
  const pagina = await resolverTerminos({ activo: config.pedidoConfiableActivo, pedida: v, leer: obtenerTerminos });
  if (pagina.tipo === "no_existe") notFound();

  if (pagina.tipo === "version") {
    const { terminos, vigente } = pagina;
    return (
      <article className="mx-auto max-w-[820px] px-7 py-12 text-[#4a463f] leading-relaxed">
        <p className="mb-2 text-[12px] uppercase tracking-[0.3em] text-dorado-osc">Legal</p>
        <h1 className="font-serif text-[34px] font-medium text-tinta">Términos y condiciones</h1>
        <div className="mt-5">
          <QuienTeVende config={config} />
        </div>
        {vigente && vigente !== terminos.version && (
          <p role="note" className="mt-5 rounded-[12px] border border-linea bg-crema p-4 text-[13px]">
            Estás viendo la versión {terminos.version}, publicada el{" "}
            {formatearInstante(terminos.publicado_en, { day: "numeric", month: "long", year: "numeric" })}.{" "}
            <Link href="/legal/terminos" className="text-rosa-osc underline">
              Ver la versión vigente
            </Link>
            .
          </p>
        )}
        <div className="mt-5">
          <ContenidoLegal contenido={terminos.texto} />
        </div>
      </article>
    );
  }

  const contenido = await obtenerContenidoLegal("legal_terminos");

  return (
    <>
        <article className="mx-auto max-w-[820px] px-7 py-12 text-[#4a463f] leading-relaxed">
          <p className="mb-2 text-[12px] uppercase tracking-[0.3em] text-dorado-osc">
            Legal
          </p>
          <h1 className="font-serif text-[34px] font-medium text-tinta">
            Términos y Condiciones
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

/** Texto oficial de los Términos y Condiciones (Junio 2026), tal como se firmó. */
function ContenidoOficial() {
  return (
    <>
      <p className="mt-3 text-sm text-gris">Saskesita Shop · Junio 2026</p>

      <p className="mt-8">
        ¡Hola! Para hacer tu experiencia más amena en{" "}
        <strong>Saskesita Shop</strong> te recomendamos leer nuestros términos y
        condiciones citados a continuación; estos puntos fueron revisados con
        nuestro equipo de trabajo y también tomando en cuenta la opinión de
        algunos clientes.
      </p>
      <p className="mt-3">
        De igual manera, si tienes alguna duda sobre algún punto o apartado
        puedes mandarnos mensaje con confianza.
      </p>

      <h2 className={H2}>A) Preventas</h2>
      <ul className={UL}>
        <li>
          No apartaremos artículos de preventa que no cuenten con un pago
          registrado, <strong>sin excepción alguna</strong>.
        </li>
        <li>
          Las preventas deben liquidarse en el tiempo estipulado; de lo
          contrario la preventa se cancela y{" "}
          <strong>no hay derecho de reembolso</strong> para el cliente.
        </li>
        <li>
          Los envíos de preventas tienen un tiempo máximo de{" "}
          <strong>1 semana</strong> para liquidarse (si es que corresponde).
        </li>
        <li>
          Las fechas de salida y/o liberación de las preventas están sujetas al
          distribuidor; si sucede algún cambio, la preventa{" "}
          <strong>no se puede cancelar</strong>. Solo se pueden cancelar las
          preventas por demoras en paquetería internacional.
        </li>
        <li>
          Precio sujeto a cambio por el valor de divisas al momento de la
          preventa y/o impuestos de envío internacional (boleta aduanal).
        </li>
        <li>
          El tiempo de llegada de las preventas a nuestra tienda es de{" "}
          <strong>30 a 60 días naturales</strong> a partir de la fecha de
          liberación señalada en nuestra página. Posteriormente se envían y se
          entregan a nuestros clientes.
        </li>
        <li>
          El estado de las cajas puede presentar abolladuras o desgaste de
          manera regular; favor de considerarlo al adquirir el artículo, ya que
          esto <strong>no es motivo de devolución o reembolso</strong>.
        </li>
      </ul>

      <h2 className={H2}>B) Mercancía en stock</h2>
      <ul className={UL}>
        <li>
          Solo se procesará la mercancía que cuente con un pago registrado, sin
          excepción alguna. Si no hay registro de pago no se procesará la
          mercancía para su entrega y/o envío.
        </li>
        <li>
          El estado de las cajas puede presentar abolladuras o desgaste de
          manera regular; favor de considerarlo al adquirir el artículo, ya que
          esto no es motivo de devolución o reembolso.
        </li>
      </ul>

      <h2 className={H2}>C) Envíos</h2>
      <ul className={UL}>
        <li>
          <strong>Correos de México</strong> — costo <strong>$100 MXN</strong>{" "}
          (de 1 a 3 piezas). Si el pedido es de 4 piezas o más, la tarifa se
          ajustará. Tiempo de entrega aproximado:{" "}
          <strong>10 a 20 días hábiles</strong>.
        </li>
        <li>
          <strong>Estafeta</strong> — costo <strong>$200 MXN</strong> (de 1 a 3
          piezas). Si el pedido es de 4 piezas o más, la tarifa se ajustará.
          Tiempo de entrega aproximado: <strong>5 a 10 días hábiles</strong>.
        </li>
        <li>
          <strong>FedEx</strong> — costo <strong>$250 MXN</strong> (de 1 a 3
          piezas). Si el pedido es de 4 piezas o más, la tarifa se ajustará.
          Tiempo de entrega aproximado: <strong>5 a 10 días hábiles</strong>.
        </li>
      </ul>
      <p className="mt-3">
        El tiempo de llegada varía de acuerdo con la zona de entrega dentro de
        la República Mexicana y puede variar por situaciones fuera del control
        de nuestra tienda. La tienda no se hace responsable por daños
        ocasionados por las paqueterías, así como por el extravío de paquetes.
      </p>
      <p className="mt-3">
        <strong>Envíos combinados:</strong> se pueden combinar envíos de
        productos en stock y preventas. Los envíos combinados se procesarán
        hasta que esté <strong>completo</strong> el pedido y todos los productos
        estén en nuestra tienda.
      </p>

      <h2 className={H2}>D) Garantía de los artículos</h2>
      <p className="mt-3">
        Nuestros artículos <strong>no cuentan con garantía</strong> en caso de
        algún defecto de fábrica o faltante de pieza, ya que estos vienen
        sellados.
      </p>
      <p className="mt-3">
        Nuestros artículos son previamente revisados al llegar a nuestra tienda
        y, si llegan con algún defecto visible, se le notifica al cliente, con
        quien —mediante una negociación— se llega a un acuerdo de descuento o
        cambio.
      </p>
      <p className="mt-3">
        No hay garantía de los artículos por daños de la paquetería.
      </p>

      <h2 className={H2}>E) Entregas personales (pago contra entrega)</h2>
      <p className="mt-3">
        Las entregas personales son <strong>únicamente</strong> para la ciudad
        de Acapulco, en los siguientes puntos:
      </p>
      <ul className={UL}>
        <li>Walmart Las Palmas Diamante (Colosio)</li>
        <li>Zócalo de Acapulco</li>
        <li>Galerías Acapulco</li>
        <li>Galerías Diana</li>
      </ul>
      <p className="mt-3">
        Los horarios y días de entrega serán proporcionados de manera personal
        mediante la página al momento de generar el pedido.
      </p>

      <h2 className={H2}>F) Almacenamiento</h2>
      <p className="mt-3">
        Los artículos adquiridos en preventa no se pueden resguardar en bodega
        por más de <strong>2 semanas</strong>.
      </p>
      <p className="mt-3">
        La única opción de resguardo para los artículos es para juntarlos con
        otro pedido y/o preventa previamente pagada o separada por el cliente,
        cuando este quiera juntar los artículos para realizar un solo envío.
      </p>
      <p className="mt-3">
        No nos hacemos responsables de daños o pérdidas ocasionadas en mercancía
        retenida en bodega que no cumpla con el plazo de almacenamiento.
      </p>

      <h2 className={H2}>G) Horarios de atención</h2>
      <p className="mt-3">
        Nuestro horario de atención es de{" "}
        <strong>lunes a viernes de 11:00 a.m. a 5:00 p.m.</strong> Si el equipo
        se toma vacaciones, esto se avisará con anticipación.
      </p>

      <h2 className={H2}>Conformidad</h2>
      <p className="mt-3">
        Nuestros términos y condiciones están sujetos a cambios. Saskesita Shop
        se reserva el derecho de actualizarlos en cualquier momento; cuando se
        realice, se notificará en la página. Es responsabilidad del cliente y de
        las personas usuarias de nuestros servicios revisarlos periódicamente
        para mantenerse informados sobre los cambios.
      </p>
      <p className="mt-3">
        Al realizar una compra con nosotros, reconoce haber leído y tener
        conocimiento de los términos y condiciones establecidos y mencionados en
        el presente texto.
      </p>

      <p className="mt-10 text-sm text-gris">
        Última actualización: junio de 2026.
      </p>
    </>
  );
}
