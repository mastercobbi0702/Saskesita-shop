import Link from "next/link";
import { etiquetaConcepto, fechaHoraPanel } from "@/lib/comprobantes/revision";
import type { FilaArchivada } from "@/lib/datos/comprobantes-admin";
import { pesos } from "@/lib/formato";
import { VisorComprobante } from "./visor-comprobante";

const ESTADO: Record<FilaArchivada["estado_revision"], string> = {
  aceptado: "Aceptado",
  rechazado: "Rechazado",
  archivado: "Archivado",
  sustituido: "Sustituido",
};

export function ListaArchivados({ filas }: { filas: FilaArchivada[] }) {
  return (
    <ul className="divide-y divide-linea rounded-md border border-linea bg-white">
      {filas.map((c) => (
        <li key={c.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="text-sm">
            <Link href={`/panel/pedidos/${c.pagos.pedido_id}`} className="font-serif text-tinta hover:underline">
              Pedido #{c.pagos.pedidos.numero.replace(/^#+/, "")}
            </Link>
            <p className="text-xs text-gris">
              {etiquetaConcepto(c.pagos.concepto)} · {pesos(c.pagos.monto)} · ronda {c.ronda}
            </p>
            <p className="text-xs text-tinta">
              {ESTADO[c.estado_revision]}
              {c.revisado_en ? ` el ${fechaHoraPanel(c.revisado_en)}` : ""}
              {c.motivo_rechazo ? ` · ${c.motivo_rechazo}` : ""}
            </p>
          </div>
          <VisorComprobante comprobante={c} />
        </li>
      ))}
    </ul>
  );
}
