import { fechaHoraPanel } from "@/lib/comprobantes/revision";
import {
  estadoAviso,
  resumenBitacora,
  type AvisoDetalle,
  type EntradaBitacora,
} from "@/lib/datos/pedido-detalle-admin";
import { BotonRebotado } from "./boton-rebotado";

const SUBTITULO = "mb-2 text-xs uppercase tracking-wider text-gris";

/** Historial del pedido (spec §8.4): avisos, también los descartados con su motivo, y bitácora. */
export function HistorialPedido({ avisos, bitacora }: { avisos: AvisoDetalle[]; bitacora: EntradaBitacora[] }) {
  return (
    <div className="space-y-5">
      <div>
        <p id="titulo-avisos" className={SUBTITULO}>
          Avisos
        </p>
        {avisos.length === 0 ? (
          <p className="text-sm text-gris">Sin avisos.</p>
        ) : (
          <ul aria-labelledby="titulo-avisos" className="divide-y divide-linea text-sm">
            {avisos.map((a) => (
              <li key={a.id} className="py-2">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="text-tinta">
                    {a.tipo.replaceAll("_", " ")} · {a.para === "clienta" ? "a la clienta" : "a la tienda"}
                  </span>
                  <span className="text-xs text-gris">{fechaHoraPanel(a.creado_en)}</span>
                </div>
                <p className="text-xs text-gris">{estadoAviso(a)}</p>
                {a.para === "clienta" && a.enviado_en && !a.rebotado_en ? <BotonRebotado avisoId={a.id} /> : null}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <p id="titulo-bitacora" className={SUBTITULO}>
          Bitácora
        </p>
        {bitacora.length === 0 ? (
          <p className="text-sm text-gris">Sin movimientos.</p>
        ) : (
          <ul aria-labelledby="titulo-bitacora" className="divide-y divide-linea text-sm">
            {bitacora.map((e) => (
              <li key={e.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span className="text-tinta">{resumenBitacora(e)}</span>
                <span className="text-xs text-gris">{fechaHoraPanel(e.creado_en)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
