import { VisorComprobante } from "@/app/panel/validacion-pagos/_componentes/visor-comprobante";
import { etiquetaConcepto, fechaHoraPanel } from "@/lib/comprobantes/revision";
import type { ComprobanteDetalle } from "@/lib/datos/pedido-detalle-admin";
import { pesos } from "@/lib/formato";
import type { ConceptoPago } from "@/types/database";

const ESTADO_RONDA: Record<string, string> = {
  en_revision: "En revisión",
  aceptado: "Aprobada",
  rechazado: "Rechazada",
  sustituido: "Sustituida",
  archivado: "Archivada",
};

/** Rondas de cada pago con su visor (spec §8.4). Los comprobantes llegan ordenados por ronda. */
export function RondasPedido({
  comprobantes,
  pagos,
}: {
  comprobantes: ComprobanteDetalle[];
  pagos: { id: string; concepto: ConceptoPago; monto: number }[];
}) {
  if (comprobantes.length === 0) return <p className="text-sm text-gris">Todavía no hay comprobantes.</p>;
  return (
    <div className="space-y-4">
      {pagos.map((pg) => {
        const delPago = comprobantes.filter((c) => c.pago_id === pg.id);
        if (delPago.length === 0) return null;
        const rondas = [...new Set(delPago.map((c) => c.ronda))];
        return (
          <div key={pg.id}>
            <p className="mb-2 text-xs text-gris">
              {etiquetaConcepto(pg.concepto)} · {pesos(pg.monto)}
            </p>
            <ul className="space-y-3">
              {rondas.map((n) => {
                const deRonda = delPago.filter((c) => c.ronda === n);
                const c0 = deRonda[0];
                return (
                  <li key={n} className="rounded-sm border border-linea bg-crema p-3">
                    <p className="text-sm text-tinta">
                      Ronda {n} · {ESTADO_RONDA[c0.estado_revision] ?? c0.estado_revision}
                    </p>
                    <p className="text-xs text-gris">
                      Subida el {fechaHoraPanel(c0.subido_en)}
                      {c0.revisado_en ? ` · revisada el ${fechaHoraPanel(c0.revisado_en)}` : ""}
                    </p>
                    {c0.motivo_rechazo ? (
                      <p className="text-xs text-rojo">
                        Motivo: {c0.motivo_rechazo}
                        {c0.tipo_rechazo === "monto_incompleto" && c0.faltante ? ` · faltan ${pesos(c0.faltante)}` : ""}
                      </p>
                    ) : null}
                    <div className="mt-2 flex flex-wrap gap-3">
                      {deRonda.map((c) => (
                        <VisorComprobante key={c.id} comprobante={c} />
                      ))}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
