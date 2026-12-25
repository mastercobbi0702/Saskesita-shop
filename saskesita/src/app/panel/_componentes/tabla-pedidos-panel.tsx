import Link from "next/link";
import type { FilaPedidoPanel } from "@/lib/datos/buscar-panel";
import { formatearInstante } from "@/lib/fechas";
import { pesos } from "@/lib/formato";
import { BadgeEstado, etiquetaMetodo } from "./etiquetas";

/**
 * Parte 1 (0051) · La tabla de pedidos de /panel/buscar y de la ficha de clienta: las columnas de
 * /panel/pedidos más quién recibe, y «como invitada» en los pedidos sin cuenta que la ficha junta por correo
 * o teléfono. Cada fila enlaza a su detalle.
 */
function formatearFecha(iso: string): string {
  return formatearInstante(iso, { day: "numeric", month: "short", year: "numeric" });
}

export function TablaPedidosPanel({ pedidos }: { pedidos: FilaPedidoPanel[] }) {
  return (
    <div className="overflow-x-auto rounded-md border border-linea bg-white">
      <table className="w-full min-w-[760px] text-sm">
        <thead>
          <tr className="border-b border-linea text-left text-xs uppercase tracking-wider text-gris">
            <th className="px-4 py-3 font-semibold">Pedido</th>
            <th className="px-4 py-3 font-semibold">Recibe</th>
            <th className="px-4 py-3 font-semibold">Cliente</th>
            <th className="px-4 py-3 font-semibold">Fecha</th>
            <th className="px-4 py-3 font-semibold">Método</th>
            <th className="px-4 py-3 font-semibold">Total</th>
            <th className="px-4 py-3 font-semibold">Estado</th>
            <th className="px-4 py-3" />
          </tr>
        </thead>
        <tbody>
          {pedidos.map((p) => {
            const numero = p.numero.replace(/^#+/, "");
            return (
              <tr key={p.id} className="border-b border-linea last:border-0 hover:bg-crema">
                <td className="px-4 py-3">
                  <div className="font-mono text-tinta">#{numero}</div>
                  {p.comoInvitada ? (
                    <span className="mt-1 inline-block rounded-full border border-linea bg-crema px-2 py-0.5 text-xs text-gris">
                      como invitada
                    </span>
                  ) : null}
                </td>
                <td className="px-4 py-3 text-tinta">{p.nombreDestinatario ?? "—"}</td>
                <td className="px-4 py-3">
                  <div className="text-tinta">{p.email ?? "—"}</div>
                  <div className="text-xs text-gris">{p.telefono ?? "Sin teléfono"}</div>
                </td>
                <td className="px-4 py-3 text-gris">{formatearFecha(p.creadoEn)}</td>
                <td className="px-4 py-3 text-gris">{etiquetaMetodo(p.metodoPago)}</td>
                <td className="px-4 py-3 font-mono text-tinta">{pesos(p.total)}</td>
                <td className="px-4 py-3">
                  <BadgeEstado estado={p.estado} />
                </td>
                <td className="px-4 py-3 text-right">
                  <Link
                    href={`/panel/pedidos/${p.id}`}
                    aria-label={`Ver el pedido #${numero}`}
                    className="text-dorado-osc hover:underline"
                  >
                    Ver
                  </Link>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
