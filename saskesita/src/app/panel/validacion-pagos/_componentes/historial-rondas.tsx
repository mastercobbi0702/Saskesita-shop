import { fechaHoraPanel } from "@/lib/comprobantes/revision";
import type { RondaPrevia } from "@/lib/datos/comprobantes-admin";
import { pesos } from "@/lib/formato";

/** Rondas rechazadas antes, con su motivo (el «intento n de 3» va en la tarjeta). */
export function HistorialRondas({ previas }: { previas: RondaPrevia[] }) {
  if (previas.length === 0) return null;
  return (
    <details className="mt-2 text-xs text-gris">
      <summary className="cursor-pointer text-dorado-osc">
        Historial: {previas.length} ronda(s) rechazada(s)
      </summary>
      <ul className="mt-2 space-y-1">
        {previas.map((p) => (
          <li key={p.ronda}>
            Ronda {p.ronda}
            {p.revisado_en ? ` · ${fechaHoraPanel(p.revisado_en)}` : ""}
            {p.tipo_rechazo === "monto_incompleto" ? " · monto incompleto (no gasta intento)" : ""}
            {p.faltante ? ` · Faltaban ${pesos(p.faltante)}` : ""}:{" "}
            {p.motivo_rechazo ?? "sin motivo"}
          </li>
        ))}
      </ul>
    </details>
  );
}
