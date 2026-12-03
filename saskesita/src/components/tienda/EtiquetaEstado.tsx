import { TEXTO_MOTIVO } from "@/lib/tienda/avisame";
import type { EstadoTarjeta } from "@/lib/tienda/estado-tarjeta";

const BASE =
  "inline-flex items-center gap-[7px] rounded-[14px] border border-linea bg-white px-[9px] py-[4px] text-[11px] font-bold leading-[1.2]";

/**
 * Etiqueta de estado (Sección 3 §6): el punto palpita en preventa y es fijo y
 * verde en existencia. El estado siempre va en texto (contraste AA sobre blanco).
 * Puede envolver en dos o más líneas (por eso `rounded-[14px]` y no `-full`).
 */
export default function EtiquetaEstado({
  estado,
  largo = false,
  className = "",
}: {
  estado: EstadoTarjeta;
  /** En la ficha: «En existencia · listo para enviar». */
  largo?: boolean;
  className?: string;
}) {
  if (estado.tipo === "preventa")
    return (
      <span className={`${BASE} text-rosa-osc ${className}`}>
        <span aria-hidden className="sk-punto sk-punto--vivo" />
        {estado.llega ? `Preventa · llega ${estado.llega}` : "Preventa"}
      </span>
    );
  if (estado.tipo === "existencia")
    return (
      <span className={`${BASE} text-verde-osc ${className}`}>
        <span aria-hidden className="sk-punto sk-punto--verde" />
        {largo ? "En existencia · listo para enviar" : "En existencia"}
      </span>
    );
  if (estado.tipo === "ultimas")
    return (
      <span className={`${BASE} text-rojo ${className}`}>
        {estado.piezas === 1 ? "¡Última pieza!" : `¡Últimas ${estado.piezas} piezas!`}
      </span>
    );
  return <span className={`${BASE} text-tinta ${className}`}>{TEXTO_MOTIVO[estado.motivo]}</span>;
}
