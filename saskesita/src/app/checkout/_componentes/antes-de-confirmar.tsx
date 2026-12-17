import Link from "next/link";
import { pesos } from "@/lib/formato";
import { NOMBRE_PAQUETERIA } from "@/lib/checkout/entrega";
import { saldoCubreTodo, type Resumen } from "@/lib/checkout/resumen";
import type { MetodoPago, Paqueteria } from "@/types/database";

/**
 * Bloque «Antes de confirmar» (spec A.5; copia de docs/legal §4.1 y §4.2).
 * Va antes del botón, solo con la tienda encendida.
 */
export function AntesDeConfirmar({
  resumen,
  metodo,
  paqueteria,
  entrega,
  llegada,
  tarifas13,
  tarifas4,
  importante,
  plazos,
}: {
  resumen: Resumen;
  metodo: MetodoPago;
  paqueteria: Paqueteria;
  entrega: string | null;
  llegada: string | null;
  tarifas13: string;
  tarifas4: string;
  importante: string;
  plazos: { transferenciaHoras: number; contraEntregaHoras: number; liquidarDias: number; graciaLiquidarDias: number };
}) {
  const suma = (k: "minimo" | "maximo" | "elegido") => resumen.preventa.reduce((s, r) => s + r[k], 0);
  const enlace = "text-rosa-osc underline hover:text-tinta";
  const cubre = saldoCubreTodo(resumen);
  // Hoy no hay nada que pagar (el saldo a favor cubre todo o el anticipo de la
  // preventa): no aplica ningún plazo para pagar hoy.
  const nadaHoy = resumen.aPagar === 0;
  return (
    <section
      aria-labelledby="antes-de-confirmar"
      className="mt-4 rounded-[12px] border border-linea bg-crema p-[14px_16px] text-[12.5px] leading-relaxed text-[#4a463f]"
    >
      <h3 id="antes-de-confirmar" className="mb-2 font-serif text-[16px] text-tinta">
        Antes de confirmar
      </h3>
      <ul className="list-disc space-y-1 pl-5">
        <li>
          Total del pedido: {pesos(resumen.total)}, con envío ({pesos(resumen.envio)}) e impuestos incluidos.
        </li>
        <li>
          {resumen.envio === 0
            ? "Envío: gratis."
            : `Envío (${resumen.piezas} ${resumen.piezas === 1 ? "pieza" : "piezas"}, ${NOMBRE_PAQUETERIA[paqueteria]}): ${pesos(resumen.envio)}. De 1 a 3 piezas: ${tarifas13}; desde 4 piezas: ${tarifas4}.`}
        </li>
        {entrega && <li>{entrega}</li>}
        {resumen.tienePreventa && (
          <li>
            Anticipo de hoy: {pesos(suma("elegido"))} (mínimo {pesos(suma("minimo"))}; puedes pagar hasta{" "}
            {pesos(suma("maximo"))}). Saldo cuando llegue: {pesos(resumen.saldoPosterior)}.
            {llegada ? ` Llegada estimada a la tienda: ${llegada}.` : ""}
          </li>
        )}
        {/* B2 T8 (A/H10; docs/legal §4.2): con contra entrega no se paga hoy, sino al recibir. */}
        <li>
          {metodo === "contra_entrega" ? "Pagas al recibir, en efectivo" : "Hoy pagas"}: {pesos(resumen.aPagar)}.
        </li>
        {/* Si el saldo a favor cubre todo, el pedido queda pagado: no hay plazo de pago ni apartado.
            Si solo cubre el anticipo de una preventa, tampoco hay plazo hoy, pero el pedido no queda
            pagado (falta el saldo) y §4.2 no trae texto para ese caso: no se dice nada más. */}
        {cubre && <li>Tu saldo a favor cubre todo: tu pedido queda pagado al confirmarlo.</li>}
        {!nadaHoy && metodo === "transferencia_manual" && (
          <li>
            Tendrás {plazos.transferenciaHoras} horas desde que confirmes para pagar y subir tu comprobante; te lo
            recordamos 24 horas antes. En cuanto lo subes, tu pedido ya no vence mientras lo revisamos. Si no podemos
            aceptarlo, te decimos por qué y puedes subir otro (hasta 3 intentos).
          </li>
        )}
        {!nadaHoy && metodo === "contra_entrega" && (
          <li>Tu pedido quedará apartado {plazos.contraEntregaHoras} horas corridas.</li>
        )}
        {!nadaHoy && metodo === "mercadopago" && (
          <li>
            Al confirmar te llevamos a Mercado Pago para pagar. Tienes 24 horas para completar el pago; no tienes que
            subir comprobante.
            {/* D1 (docs/legal §4.1): Mercado Pago solo para el pago inicial. */}
            {resumen.tienePreventa
              ? " Mercado Pago es solo para este primer pago: el resto de tu preventa y, si lo pides, el envío aparte de lo de existencia se pagan por transferencia."
              : ""}
          </li>
        )}
        {resumen.tienePreventa && (
          <li>
            Cuando llegue la preventa, tienes {plazos.liquidarDias} días desde nuestro aviso para pagar el resto, más{" "}
            {plazos.graciaLiquidarDias} días de gracia, o cancelar y recuperar lo que pagaste. {importante} Si el
            proveedor la cancela o se retrasa más de 90 días de la fecha estimada, eliges reembolso o saldo a favor con
            10 % extra.
          </li>
        )}
        {resumen.mixto && (
          <li>
            Pedido mixto: se envía completo cuando llegue la preventa. Si la preventa se cancela, te enviamos lo de
            existencia sin costo extra. Si se atrasa, te preguntamos si prefieres esperar o recibir ya lo de existencia
            pagando ese segundo envío.
          </li>
        )}
        <li>
          Puedes cancelar tu compra desde que la haces hasta 5 días hábiles después de recibirla (
          <Link href="/legal/devoluciones" target="_blank" className={enlace}>
            Política de cancelaciones
          </Link>
          ).
        </li>
        <li>Por ahora la tienda no emite factura (CFDI).</li>
      </ul>
      <p className="mt-2">
        Lee los{" "}
        <Link href="/legal/terminos" target="_blank" className={enlace}>
          Términos y condiciones
        </Link>{" "}
        y la{" "}
        <Link href="/legal/devoluciones" target="_blank" className={enlace}>
          Política de cancelaciones, devoluciones y reembolsos
        </Link>
        .
      </p>
    </section>
  );
}
