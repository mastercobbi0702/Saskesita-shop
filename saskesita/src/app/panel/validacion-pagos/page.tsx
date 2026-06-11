import Link from "next/link";
import { requiereRol } from "@/lib/auth/roles";
import { listarPagosPorValidar } from "@/lib/datos/admin";
import { pesos } from "@/lib/formato";
import { EncabezadoPanel, etiquetaMetodo } from "../_componentes/etiquetas";
import { BotonesValidacion } from "./_componentes/botones-validacion";

/**
 * Bandeja de validación de pagos: SOLO transferencias manuales con
 * `estado='pendiente'` por revisar (los pagos de Mercado Pago los confirma el
 * webhook y los de contra entrega se confirman al entregar). Cada tarjeta tiene
 * botones para aprobar o rechazar el pago.
 */

function formatearFechaHora(iso: string): string {
  return new Date(iso).toLocaleString("es-MX", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default async function PaginaValidacionPagos() {
  await requiereRol(["administradora", "auxiliar"]);

  const pagos = await listarPagosPorValidar();

  return (
    <div>
      <EncabezadoPanel
        titulo="Validación de pagos"
        subtitulo={`${pagos.length} comprobante(s) por revisar`}
      />

      {pagos.length === 0 ? (
        <div className="rounded-md border border-linea bg-white px-6 py-12 text-center">
          <p className="text-sm text-gris">
            No hay pagos pendientes de validación. 🌸
          </p>
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {pagos.map((p) => {
            const coincide = p.pedido ? p.pedido.total === p.monto : false;
            return (
              <li
                key={p.id}
                className="rounded-md border border-linea bg-white p-5"
              >
                <div className="mb-3 flex items-start justify-between gap-4">
                  <div>
                    <p className="font-serif text-lg text-tinta">
                      {p.pedido ? (
                        <Link
                          href={`/panel/pedidos/${p.pedido.id}`}
                          className="hover:underline"
                        >
                          Pedido #{p.pedido.numero}
                        </Link>
                      ) : (
                        "Pedido eliminado"
                      )}
                    </p>
                    <p className="text-xs text-gris">
                      {p.pedido?.es_invitado ? "Invitado · " : ""}
                      {p.pedido?.email ?? "—"}
                    </p>
                    <p className="mt-1 text-xs text-gris">
                      {formatearFechaHora(p.creado_en)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-serif text-xl text-tinta">
                      {pesos(p.monto)}
                    </p>
                    <p className="text-xs text-dorado-osc">
                      {etiquetaMetodo(p.tipo)}
                    </p>
                  </div>
                </div>

                {p.pedido ? (
                  <p
                    className={`mb-4 text-xs ${
                      coincide ? "text-verde" : "text-rojo"
                    }`}
                  >
                    {coincide
                      ? "✓ El monto coincide con el total del pedido"
                      : `⚠ El monto no coincide con el total (${pesos(p.pedido.total)})`}
                  </p>
                ) : null}

                <BotonesValidacion pagoId={p.id} />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
