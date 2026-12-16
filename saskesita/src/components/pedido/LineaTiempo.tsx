import type { PasoLinea } from "@/lib/mi-pedido/linea-tiempo";
import { fechaHoraCentro } from "@/lib/plazos/formato";

/** Línea de tiempo de «Mi pedido» (spec §1.6 y §4: `aria-current` en el paso actual). */
export function LineaTiempo({ pasos, nota }: { pasos: PasoLinea[]; nota?: string | null }) {
  return (
    <section aria-labelledby="titulo-linea" className="mb-[22px] rounded-[16px] border border-linea bg-white px-6 py-5">
      <h2 id="titulo-linea" className="mb-4 font-serif text-[18px] text-tinta">
        Cómo va tu pedido
      </h2>
      <ol className="flex flex-col gap-3">
        {pasos.map((p) => (
          <li
            key={p.clave}
            aria-current={p.estado === "actual" ? "step" : undefined}
            className="flex items-start gap-3 text-[14px]"
          >
            {p.estado === "actual" ? (
              // Paso en curso: el punto palpita (Sección 3 §3, pieza 5).
              <span aria-hidden className="sk-punto sk-punto--vivo mx-px mt-[6px]" />
            ) : (
              <span
                aria-hidden
                className={`mt-[5px] h-[10px] w-[10px] shrink-0 rounded-full border ${
                  p.estado === "pendiente" ? "border-linea bg-white" : "border-verde bg-verde"
                }`}
              />
            )}
            <span className={p.estado === "pendiente" ? "text-gris" : "font-medium text-tinta"}>
              {p.etiqueta}
              {p.fecha ? (
                <span className="block text-[12.5px] font-normal text-gris">
                  <time dateTime={p.fecha}>{fechaHoraCentro(p.fecha)}</time>
                </span>
              ) : null}
            </span>
          </li>
        ))}
      </ol>
      {nota ? <p className="mt-4 text-[13px] text-gris">{nota}</p> : null}
    </section>
  );
}
