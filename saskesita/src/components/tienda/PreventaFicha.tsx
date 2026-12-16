import Link from "next/link";
import { pesos } from "@/lib/formato";
import { mesAnio, rangoEntrega, type TiemposEntrega } from "@/lib/checkout/entrega";
import { importantePreventa, type PenaTope, type ReglaNoLiquidada } from "@/lib/legales/textos-checkout";
import ContadorCierre from "./ContadorCierre";
import { TEXTO_ESTADO, textoCierre, textoCupo, textoLimite, type EstadoPreventa } from "@/lib/preventas/estado";

/**
 * Bloque de preventa de la ficha, «versión fase 3» (docs/legal §3.1–3.3):
 * llegada en mes y año, entrega, anticipo mínimo, plazo, forma de pago,
 * derechos y línea de tiempo. Cierre, cupo y límite (fase 5) solo si existen.
 */
export default function PreventaFicha({
  fechaEstimada,
  anticipoPct,
  anticipoMinimo,
  precio,
  tiempos,
  mpActivo,
  regla,
  penaTope,
  liquidarDias,
  graciaDias,
  correo,
  cierreEn = null,
  lugaresRestantes = null,
  limitePorPersona = null,
  estado = "abierta",
}: {
  fechaEstimada: string | null;
  anticipoPct: number | null;
  anticipoMinimo: number;
  precio: number;
  tiempos: TiemposEntrega;
  mpActivo: boolean;
  regla: ReglaNoLiquidada;
  penaTope: PenaTope;
  liquidarDias: number;
  graciaDias: number;
  correo: string;
  /** Fase 5 (docs/legal §3.1, «Solo si existen»). */
  cierreEn?: string | null;
  lugaresRestantes?: number | null;
  limitePorPersona?: number | null;
  estado?: EstadoPreventa;
}) {
  const llegada = fechaEstimada ? mesAnio(fechaEstimada) : null;
  const r = rangoEntrega(tiempos);
  const rango = r ? `de ${r.min} a ${r.max} días hábiles más` : null;

  return (
    <section
      aria-labelledby="preventa-ficha"
      className="my-[18px] rounded-[12px] border border-[#E6CDD4] bg-rosa-suave p-[16px_18px] text-sm text-[#4a463f]"
    >
      <h2 id="preventa-ficha" className="mb-2 font-serif text-[16px] text-tinta">
        Preventa
      </h2>
      <ul className="flex flex-col gap-1">
        {llegada && (
          <li>
            Llega a la tienda aprox. en <b>{llegada}</b>. Es una fecha estimada del fabricante; si cambia, te avisamos.
          </li>
        )}
        <li>Cuando llegue y esté pagada, te la enviamos{rango ? `: ${rango}, según la paquetería` : ""}.</li>
        <li>
          {anticipoPct
            ? `Apártala con mínimo el ${anticipoPct} % (${pesos(anticipoMinimo)}).`
            : `Apártala con mínimo ${pesos(anticipoMinimo)} por pieza.`}{" "}
          Puedes adelantar más o pagarla completa.
        </li>
        <li>Precio total: {pesos(precio)}. El envío se paga con tu primer pago.</li>
        {/* Fase 5: cierre, cupo y límite, solo si existen (docs/legal §3.1). */}
        {estado !== "abierta" && (
          <li>
            <b>{TEXTO_ESTADO[estado]}</b>
          </li>
        )}
        {cierreEn && estado !== "cerrada" && (
          <li>
            {textoCierre(cierreEn)}
            <ContadorCierre cierreEn={cierreEn} />
          </li>
        )}
        {estado === "abierta" && textoCupo(lugaresRestantes) && <li>{textoCupo(lugaresRestantes)}</li>}
        {textoLimite(limitePorPersona) && <li>{textoLimite(limitePorPersona)}</li>}
        <li>
          Cuando llegue, tienes {liquidarDias} días desde nuestro aviso para pagar el resto, más {graciaDias} días de
          gracia. Si la pagas completa, te la enviamos en cuanto llegue.
        </li>
        <li>
          Preventas: se apartan por transferencia{mpActivo ? " o con Mercado Pago (el resto, cuando llegue, solo por transferencia)" : ""} (no aplica pago contra entrega).
        </li>
      </ul>

      <h3 className="mt-3 font-serif text-[15px] text-tinta">Tus derechos en una preventa: qué pasa si…</h3>
      <ul className="mt-1 list-disc space-y-1 pl-5">
        <li>
          Si cambias de opinión: cancela antes de que terminen tus días de gracia (o hasta 5 días hábiles después de
          recibirla) y te devolvemos el 100 % de lo que pagaste.
        </li>
        <li>Si el proveedor la cancela: eliges reembolso de lo que pagaste o saldo a favor con 10 % extra.</li>
        <li>
          Si se retrasa más de 90 días de la fecha estimada: eliges reembolso, saldo a favor con 10 % extra o seguir
          esperando.
        </li>
        <li>
          Si llega dañada, incompleta o distinta: avísanos en los 2 meses siguientes y te la cambiamos o te devolvemos tu
          dinero, más una bonificación de al menos el 20 %.
        </li>
        <li>
          Cómo usar estos derechos: te escribimos por correo y eliges en «Mi pedido»; también puedes escribirnos a{" "}
          {correo} o por WhatsApp. Además conservas la bonificación y los derechos que te da la ley.
        </li>
        <li>{importantePreventa({ regla, penaTope, minimo: anticipoMinimo })}</li>
      </ul>

      {/* Línea de tiempo (docs/legal §3.3; Sección 3 §8): la misma copia, en pasos. */}
      <ol aria-label="Cómo funciona tu preventa" className="mt-3 flex flex-col gap-2 text-[12.5px]">
        {[
          "Apartas con tu anticipo",
          "Verificamos tu anticipo: pieza apartada",
          `Llega a la tienda${llegada ? ` (aprox. ${llegada})` : ""} y te avisamos`,
          `Pagas tu saldo en ${liquidarDias} días (+${graciaDias} de gracia) o cancelas y recuperas lo que pagaste`,
          "Te la enviamos.",
        ].map((paso, i, pasos) => (
          <li key={paso} className="flex items-start gap-2">
            <span aria-hidden className="sk-punto mt-[5px]" />
            <span>
              {paso}
              {i < pasos.length - 1 ? <span aria-hidden> →</span> : null}
            </span>
          </li>
        ))}
      </ol>
      <Link href="/legal/terminos" className="mt-2 inline-block text-[13px] text-rosa-osc underline">
        Así funcionan las preventas
      </Link>
    </section>
  );
}
