import Link from "next/link";
import type { Tarjeta } from "@/lib/hoy/tareas";

const BORDE = { normal: "border-l-rosa-suave", ambar: "border-l-dorado", rojo: "border-l-rojo" } as const;
// Etiqueta visible: el color del borde solo no basta (WCAG 1.4.1 y 1.4.11; border-l-dorado da ~2.3:1 sobre blanco).
const LEIDO = { normal: "", ambar: " (atención)", rojo: " (urgente)" } as const;
const TONO = { normal: "", ambar: "text-dorado-osc", rojo: "text-[#9a4a4a]" } as const;

/** Una tarea de «Hoy» (spec panel-hoy §1): título, cuántas hay, el caso más viejo y su botón. */
export function TarjetaHoy({ tarjeta: t }: { tarjeta: Tarjeta }) {
  return (
    <li
      data-tarjeta={t.clave}
      data-semaforo={t.semaforo}
      className={`grid grid-cols-[1fr_auto] items-start gap-x-4 gap-y-1 rounded-[10px] border border-l-4 border-linea bg-white p-4 ${BORDE[t.semaforo]}`}
    >
      <h2 className="font-serif text-base text-tinta">
        {t.titulo}
        {LEIDO[t.semaforo] ? <span className={`text-sm ${TONO[t.semaforo]}`}>{LEIDO[t.semaforo]}</span> : null}
      </h2>
      <p className="row-span-2 text-right font-serif text-2xl leading-none text-tinta">
        {t.total}
        <span className="sr-only"> pendientes</span>
      </p>
      <p className="text-xs text-gris">{t.detalle}</p>
      {t.caso ? (
        <p className="col-span-2 text-xs text-gris">
          {t.caso.href ? (
            <Link href={t.caso.href} prefetch={false} className="text-tinta underline-offset-2 hover:underline">
              {t.caso.texto}
            </Link>
          ) : (
            t.caso.texto
          )}
        </p>
      ) : null}
      <div className="col-span-2 mt-2 flex flex-wrap gap-2">
        {/* aria-label y no un sr-only: Chrome mete un espacio antes del «:» y el nombre sale «Revisar : …». */}
        <Link
          href={t.href}
          prefetch={false}
          aria-label={`${t.accion}: ${t.titulo}`}
          className="inline-flex min-h-11 items-center rounded-full bg-rosa-vivo px-4 text-sm font-semibold text-white hover:bg-rosa-vivo/90"
        >
          {t.accion}
        </Link>
        {t.caso?.whatsapp ? (
          <a
            href={t.caso.whatsapp}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center rounded-full border border-verde bg-white px-4 text-sm text-verde"
          >
            Escribir por WhatsApp
          </a>
        ) : null}
      </div>
    </li>
  );
}
