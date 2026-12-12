import Link from "next/link";
import type { ReactNode } from "react";
import { fechaHoraPanel } from "@/lib/comprobantes/revision";
import type { FilaPorAtender } from "@/lib/datos/reembolsos-admin";
import { pesos } from "@/lib/formato";

/** Un pedido cancelado con dinero sin compensar (Por atender / sistema anterior, §8.2). */
export function TarjetaPorAtender({
  fila,
  legado,
  children,
}: {
  fila: FilaPorAtender;
  legado: boolean;
  children?: ReactNode;
}) {
  return (
    <article aria-labelledby={`atender-${fila.pedido.id}`} className="rounded-md border border-linea bg-white p-5">
      <header className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 id={`atender-${fila.pedido.id}`} className="font-serif text-lg text-tinta">
          <Link href={`/panel/pedidos/${fila.pedido.id}`} className="hover:text-rosa-vivo">
            Pedido #{fila.pedido.numero}
          </Link>
        </h3>
        <span className="text-xs text-gris">{legado ? "Del sistema anterior" : "Cancelado sin compensación"}</span>
      </header>
      <p className="text-sm text-tinta">
        {fila.pedido.nombre ?? "Sin nombre"} · {fila.pedido.email}
      </p>
      <p className="mt-1 text-sm text-tinta">
        Pagado sin compensar: <strong>{pesos(fila.bp)}</strong>
      </p>
      <p className="mt-1 text-xs text-gris">
        {fila.cancelado_en ? `Cancelado el ${fechaHoraPanel(fila.cancelado_en)}` : "Sin fecha de cancelación"}
        {fila.motivo ? ` · ${fila.motivo}` : ""}
      </p>
      {children ? <div className="mt-4 border-t border-linea pt-4">{children}</div> : null}
    </article>
  );
}
