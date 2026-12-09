import type { Metadata } from "next";
import Link from "next/link";
import { obtenerConfigCheckout } from "@/lib/datos/config-publica";
import { obtenerTerminos } from "@/lib/datos/terminos";
import { mercadoPagoActivo } from "@/lib/pagos/mercadopago";
import { pesos } from "@/lib/formato";
import { NOMBRE_PAQUETERIA } from "@/lib/checkout/entrega";
import { datosLegales, GRACIA_DIAS, LIQUIDAR_DIAS } from "@/lib/legales/datos-legales";
import type { Paqueteria } from "@/types/database";
import MascotaTrasCarga from "@/components/tienda/MascotaTrasCarga";

export const metadata: Metadata = {
  title: "Ayuda · Saskesita",
  description:
    "Cómo comprar en Saskesita, envíos y pagos (Estafeta, FedEx, Correos), métodos de pago y preguntas frecuentes sobre preventas, tiempos y puntos.",
  alternates: { canonical: "/ayuda" },
};

const H2 = "mt-12 font-serif text-[24px] font-medium text-tinta";
const H3 = "font-serif text-[18px] font-medium text-tinta";

/**
 * Centro de ayuda. Las tarifas y el umbral salen de la MISMA configuración que
 * cobra el checkout. Con la tienda encendida, los textos son la «versión fase 3»
 * de docs/legal §5 (sin ella, los de hoy).
 */
export default async function AyudaPage() {
  const config = await obtenerConfigCheckout();
  const mpActivo = mercadoPagoActivo(config);
  const fase3 = config.pedidoConfiableActivo;
  // Carga perezosa: el texto de docs/legal pesa y solo lo usa la tienda encendida (presupuesto de rendimiento).
  const preguntas = fase3
    ? (await import("@/lib/legales/ayuda-fase3")).preguntasAyuda(
        datosLegales(config, (await obtenerTerminos(null))?.publicado_en ?? null),
      )
    : null;
  // Filas de la tabla de tarifas, en el mismo orden que el checkout.
  const filasTarifas = (Object.keys(NOMBRE_PAQUETERIA) as Paqueteria[]).map((p) => ({
    nombre: NOMBRE_PAQUETERIA[p],
    tarifa: config.tarifas[p],
    desde4: config.tarifasDesde4[p],
  }));
  const conDesde4 = fase3 && filasTarifas.some((f) => typeof f.desde4 === "number");

  return (
    <>
        <article className="mx-auto max-w-[820px] px-7 py-12 text-[#4a463f] leading-relaxed">
          <p className="mb-2 text-[12px] uppercase tracking-[0.3em] text-dorado-osc">
            Estamos para ayudarte
          </p>
          <h1 className="font-serif text-[34px] font-medium text-tinta">Ayuda</h1>
          <p className="mt-3 text-gris">
            Todo lo que necesitas saber para comprar con confianza en Saskesita.
          </p>
          {/* «Al teléfono» (Sección 3 §5). */}
          <div className="mt-6 flex items-center gap-4 rounded-[16px] border border-linea bg-white p-4">
            <span className="relative block h-[72px] w-[72px] shrink-0">
              <MascotaTrasCarga momento="telefono" tamano={72} chispas={false} className="inset-0" />
            </span>
            <p className="text-[15px] text-tinta">
              ¿Dudas? Escríbenos por WhatsApp: el número está en{" "}
              <Link href="/contacto" className="text-rosa-osc underline">
                Contacto
              </Link>
              .
            </p>
          </div>

          {/* ── Cómo comprar ── */}
          <h2 className={H2}>Cómo comprar</h2>
          <ol className="mt-4 list-decimal space-y-2 pl-6">
            <li>
              <strong>Elige</strong> tus coleccionables favoritos en el catálogo
              y selecciona la variante que quieras (talla, color o edición).
            </li>
            <li>
              Agrégalos al <strong>carrito</strong> y revisa cantidades y totales.
            </li>
            <li>
              Pasa al <strong>checkout</strong>, captura tu dirección de envío y
              elige paquetería.
            </li>
            <li>
              {fase3 ? (
                <>
                  Paga por transferencia y sube tu comprobante en «Mi pedido» en las siguientes 48 horas, o elige pago
                  contra entrega si estás en Acapulco. Te llega la confirmación por correo.
                </>
              ) : (
                <>
                  Realiza el <strong>pago</strong> con el método que prefieras.
                  Recibirás la confirmación de tu pedido por correo.
                </>
              )}
            </li>
          </ol>
          <p className="mt-4">
            {fase3 ? (
              <>
                En una preventa apartas con un anticipo mínimo y pagas el resto cuando te avisamos que llegó: tienes{" "}
                {config.plazosPublicos?.liquidar_dias ?? LIQUIDAR_DIAS} días desde el aviso, más{" "}
                {config.plazosPublicos?.gracia_liquidar_dias ?? GRACIA_DIAS}{" "}
                de gracia.
              </>
            ) : (
              <>
                En el caso de <strong>preventas</strong>, pagas un anticipo para
                asegurar tu pieza y liquidas el saldo cuando llega a México (tienes
                7 días para hacerlo).
              </>
            )}
          </p>

          {/* ── Envíos y pagos ── */}
          <h2 className={H2}>Envíos y pagos</h2>

          <h3 className={`mt-5 ${H3}`}>Tarifas de envío</h3>
          <div className="mt-3 overflow-hidden rounded-[4px] border border-linea">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-crema text-left text-tinta">
                  <th className="px-4 py-2 font-medium">Paquetería</th>
                  <th className="px-4 py-2 font-medium">{conDesde4 ? "De 1 a 3 piezas" : "Tarifa"}</th>
                  {conDesde4 && <th className="px-4 py-2 font-medium">Desde 4 piezas</th>}
                </tr>
              </thead>
              <tbody>
                {filasTarifas.map((fila) => (
                  <tr key={fila.nombre} className="border-t border-linea">
                    <td className="px-4 py-2">{fila.nombre}</td>
                    <td className="px-4 py-2">{pesos(fila.tarifa)}</td>
                    {conDesde4 && (
                      <td className="px-4 py-2">{pesos(fila.desde4 ?? fila.tarifa)}</td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3">
            <strong className="text-rosa-osc">Envío gratis</strong> en compras
            desde <strong>{pesos(config.umbralEnvioGratis)} MXN</strong>.
          </p>

          <h3 className={`mt-6 ${H3}`}>Métodos de pago</h3>
          <ul className="mt-3 list-disc space-y-1 pl-6">
            {mpActivo && (
              <li>
                {fase3 ? (
                  <>Mercado Pago: pagas en su página al confirmar, en las siguientes 24 horas.</>
                ) : (
                  <>
                    <strong>Mercado Pago:</strong> tarjeta de crédito o débito y meses
                    sin intereses (MSI).
                  </>
                )}
              </li>
            )}
            <li>
              {fase3 ? (
                <>Transferencia: te damos los datos al confirmar y subes tu comprobante en «Mi pedido» antes de 48 horas.</>
              ) : (
                <>
                  <strong>Transferencia bancaria:</strong> te mostramos la CLABE y nos
                  envías tu comprobante por WhatsApp.
                </>
              )}
            </li>
            <li>
              {fase3 ? (
                <>
                  Pago contra entrega: solo en Acapulco y solo para piezas en existencia: apartamos tu pedido 72 horas
                  corridas y pagas al recibir, solo en efectivo.
                </>
              ) : (
                <>
                  <strong>Pago contra entrega:</strong> disponible{" "}
                  <strong>solo en Acapulco</strong>.
                </>
              )}
            </li>
          </ul>

          {/* ── Preguntas frecuentes ── */}
          <h2 className={H2}>Preguntas frecuentes</h2>

          <div className="mt-4 space-y-5">
            {preguntas ? (
              <>
                {preguntas.map((q) => (
                  <div key={q.pregunta}>
                    <h3 className={H3}>{q.pregunta}</h3>
                    <p className="mt-2">{q.respuesta}</p>
                  </div>
                ))}
                <div>
                  <h3 className={H3}>¿Cuánto tarda en llegar mi pedido?</h3>
                  <p className="mt-2">
                    Los productos en existencia se envían en cuanto se confirma el pago; el checkout te dice la entrega
                    estimada antes de confirmar. Las preventas llegan aproximadamente en la fecha estimada de su ficha; si
                    cambia, te avisamos.
                  </p>
                </div>
              </>
            ) : (
              <>
                <div>
                  <h3 className={H3}>¿Qué es una preventa?</h3>
                  <p className="mt-2">
                    Es la oportunidad de apartar un producto que aún se está
                    importando desde Japón. Pagas un anticipo (30%, 50% o 100% según
                    el producto) para asegurar tu pieza y liquidas el saldo cuando
                    llega. Cuentas con 7 días para hacerlo desde que te avisamos que
                    ya está disponible.
                  </p>
                </div>
                <div>
                  <h3 className={H3}>¿Cuánto tarda en llegar mi pedido?</h3>
                  <p className="mt-2">
                    Los productos en existencia se envían en cuanto se confirma el
                    pago; el tiempo de entrega depende de la paquetería y de tu
                    ubicación. Las preventas llegan a México en la fecha estimada
                    del producto y luego se envían a tu domicilio.
                  </p>
                </div>
              </>
            )}

            <div>
              <h3 className={H3}>¿Cómo funcionan los puntos?</h3>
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
    </>
  );
}
