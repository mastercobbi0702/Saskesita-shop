import type { Metadata } from "next";
import Header from "@/components/tienda/Header";
import Footer from "@/components/tienda/Footer";

export const metadata: Metadata = {
  title: "Términos y Condiciones · Saskesita",
  description:
    "Términos y Condiciones de Saskesita: cuenta, precios en MXN, proceso de compra, preventas, envíos, pagos y limitación de responsabilidad.",
};

/**
 * Términos y Condiciones de uso de la tienda.
 * BORRADOR: debe revisarse con un abogado antes de publicarse en firme.
 */
export default function TerminosPage() {
  return (
    <>
      <Header />
      <main className="flex-1">
        <article className="mx-auto max-w-[820px] px-7 py-12 text-[#4a463f] leading-relaxed">
          <p className="mb-2 text-[12px] uppercase tracking-[0.3em] text-dorado-osc">
            Legal
          </p>
          <h1 className="font-serif text-[34px] font-medium text-tinta">
            Términos y Condiciones
          </h1>
          <p className="mt-3 text-sm italic text-gris">
            Borrador sujeto a revisión legal.
          </p>

          <p className="mt-8">
            Al navegar y realizar compras en <strong>Saskesita</strong> aceptas
            los presentes Términos y Condiciones. Te pedimos leerlos con
            atención antes de hacer un pedido.
          </p>

          <h2 className="mt-10 font-serif text-[22px] font-medium text-tinta">
            1. Alcance
          </h2>
          <p className="mt-3">
            Saskesita es una tienda en línea de coleccionables japoneses
            (figuras, blind box, peluches y mangas, entre otros) operada desde
            Acapulco, Guerrero, México, con envíos a todo el país. Estos
            términos regulan el uso del sitio y la relación de compraventa entre
            Saskesita y la persona usuaria.
          </p>

          <h2 className="mt-10 font-serif text-[22px] font-medium text-tinta">
            2. Cuenta de usuario
          </h2>
          <p className="mt-3">
            Para algunos servicios puedes crear una cuenta. Eres responsable de
            mantener la confidencialidad de tus credenciales y de la veracidad
            de los datos que proporciones, especialmente la dirección de envío y
            los datos de contacto. Los datos de contacto incorrectos pueden
            retrasar o impedir la entrega de tu pedido.
          </p>

          <h2 className="mt-10 font-serif text-[22px] font-medium text-tinta">
            3. Precios
          </h2>
          <p className="mt-3">
            Todos los precios se muestran en{" "}
            <strong>pesos mexicanos (MXN)</strong> e incluyen los impuestos
            aplicables, salvo que se indique lo contrario. Los precios pueden
            cambiar sin previo aviso; el precio válido es el vigente al momento
            de confirmar tu pedido. El costo de envío se calcula y muestra
            durante el proceso de compra.
          </p>

          <h2 className="mt-10 font-serif text-[22px] font-medium text-tinta">
            4. Proceso de compra
          </h2>
          <p className="mt-3">
            Eliges tus productos, los agregas al carrito y completas el pago en
            el checkout. Una vez confirmado el pedido recibirás los detalles por
            correo. La confirmación de un pedido está sujeta a la disponibilidad
            de inventario; si un producto no estuviera disponible, te lo haremos
            saber y te ofreceremos una solución (reposición o saldo a favor).
          </p>

          <h2 className="mt-10 font-serif text-[22px] font-medium text-tinta">
            5. Preventas
          </h2>
          <p className="mt-3">
            Algunos productos se ofrecen en <strong>preventa</strong>: se
            importan desde Japón y llegan en una fecha posterior estimada. Para
            asegurar tu pieza pagas un <strong>anticipo</strong> (configurable
            según el producto, comúnmente del <strong>30%, 50% o 100%</strong>{" "}
            del precio).
          </p>
          <ul className="mt-3 list-disc space-y-1 pl-6">
            <li>
              Cuentas con <strong>7 días</strong> para liquidar el saldo
              restante a partir del aviso de que el producto está disponible.
            </li>
            <li>
              El anticipo <strong>no es reembolsable en efectivo</strong>. En
              caso de cancelación, el monto se convierte en{" "}
              <strong>saldo a favor</strong> que podrás usar en futuras compras.
            </li>
            <li>
              Si no liquidas el saldo dentro del plazo, el pedido podrá
              cancelarse y el anticipo se conservará como saldo a favor.
            </li>
          </ul>

          <h2 className="mt-10 font-serif text-[22px] font-medium text-tinta">
            6. Envíos
          </h2>
          <p className="mt-3">
            Realizamos envíos a todo México mediante distintas paqueterías. El
            costo y los tiempos estimados se muestran en el checkout y dependen
            de tu ubicación y del peso del pedido. El envío es gratuito a partir
            del monto indicado en la sección de{" "}
            <a className="text-rosa-vivo hover:underline" href="/ayuda">
              Ayuda
            </a>
            . Los tiempos de entrega son estimados y pueden variar por causas
            ajenas a Saskesita.
          </p>

          <h2 className="mt-10 font-serif text-[22px] font-medium text-tinta">
            7. Pagos
          </h2>
          <p className="mt-3">
            Aceptamos los métodos de pago indicados durante el checkout, que
            pueden incluir tarjeta (con o sin meses sin intereses), pago en
            efectivo en tiendas de conveniencia, transferencia SPEI y, para
            algunas zonas, pago contra entrega. El pedido se procesa una vez
            confirmado el pago correspondiente.
          </p>

          <h2 className="mt-10 font-serif text-[22px] font-medium text-tinta">
            8. Productos originales importados
          </h2>
          <p className="mt-3">
            Nuestros productos son artículos{" "}
            <strong>originales importados desde Japón</strong>. Las imágenes son
            ilustrativas y pueden presentar variaciones menores de color o
            empaque respecto al producto final. Las marcas y personajes
            pertenecen a sus respectivos titulares; Saskesita actúa únicamente
            como distribuidor.
          </p>

          <h2 className="mt-10 font-serif text-[22px] font-medium text-tinta">
            9. Limitación de responsabilidad
          </h2>
          <p className="mt-3">
            Saskesita no será responsable por retrasos o incumplimientos
            derivados de caso fortuito o fuerza mayor, ni por daños indirectos
            relacionados con el uso del sitio o de los productos. Nuestra
            responsabilidad se limita, en todo caso, al valor del producto
            adquirido. Nada de lo aquí señalado limita los derechos que la
            legislación de protección al consumidor te reconoce.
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
