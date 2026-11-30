import { formatearInstante } from "@/lib/fechas";
import Link from "next/link";
import { requiereRol } from "@/lib/auth/roles";
import { listarPagosPorValidar } from "@/lib/datos/admin";
import { createClient } from "@/lib/supabase/server";
import { pesos } from "@/lib/formato";
import { EncabezadoPanel, etiquetaMetodo } from "../_componentes/etiquetas";
import { BotonesValidacion } from "./_componentes/botones-validacion";

/**
 * Bandeja de validación de pagos: SOLO transferencias manuales con
 * `estado='pendiente'` por revisar (los pagos de Mercado Pago los confirma el
 * webhook y los de contra entrega se confirman al entregar). Cada tarjeta tiene
 * botones para aprobar o rechazar el pago.
 */

// Vigencia de la URL firmada del comprobante: 10 minutos, suficiente para que
// el admin lo revise sin dejar un enlace público durante mucho tiempo.
const VIGENCIA_FIRMA_SEG = 60 * 10;

function formatearFechaHora(iso: string): string {
  return formatearInstante(iso, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** true si la ruta del comprobante apunta a un PDF (se mostrará como enlace). */
function esPdf(ruta: string): boolean {
  return ruta.toLowerCase().endsWith(".pdf");
}

export default async function PaginaValidacionPagos({
  searchParams,
}: {
  searchParams: Promise<{ pagina?: string }>;
}) {
  await requiereRol(["administradora", "auxiliar"]);

  const sp = await searchParams;
  const pagina = Math.max(1, Number(sp.pagina) || 1);
  const { pagos, hayMas } = await listarPagosPorValidar(pagina);

  // El comprobante vive en un bucket PRIVADO: el cliente solo recibe la RUTA,
  // así que aquí (en el servidor, con RLS de lectura del admin) generamos una
  // URL firmada por cada pago que tenga comprobante. Las firmamos en paralelo.
  const supabase = await createClient();
  const firmas = await Promise.all(
    pagos.map(async (p) => {
      if (!p.comprobanteUrl) return null;
      const { data } = await supabase.storage
        .from("comprobantes")
        .createSignedUrl(p.comprobanteUrl, VIGENCIA_FIRMA_SEG);
      return data?.signedUrl ?? null;
    }),
  );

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
          {pagos.map((p, indice) => {
            // URL firmada ya resuelta en el servidor (o null si no hay comprobante).
            const comprobanteFirmadoUrl = firmas[indice];
            // `p.monto` es el importe que el cliente DEBE pagar por esta
            // transferencia (lo fijó `crear_pedido`), no necesariamente el total
            // del pedido: en preventas se cobra el anticipo y, si aplicó saldo a
            // favor, el monto baja. Por eso comparar `total === monto` daba un
            // falso "no coincide" en pagos legítimos con anticipo. Solo cuando el
            // monto a pagar IGUALA el total estamos ante un pago completo y
            // podemos confirmar la coincidencia; si es menor, es un anticipo
            // esperado y se muestra un aviso informativo (no una alarma).
            const pagoCompleto = p.pedido ? p.pedido.total === p.monto : false;
            const esAnticipo = p.pedido ? p.monto < p.pedido.total : false;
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
                      pagoCompleto ? "text-verde" : "text-gris"
                    }`}
                  >
                    {pagoCompleto
                      ? "✓ El monto coincide con el total del pedido"
                      : esAnticipo
                        ? `Anticipo esperado: ${pesos(p.monto)} de un total de ${pesos(p.pedido.total)}`
                        : `Monto a cobrar: ${pesos(p.monto)} (total del pedido ${pesos(p.pedido.total)})`}
                  </p>
                ) : null}

                <BotonesValidacion
                  pagoId={p.id}
                  concepto={p.concepto}
                  comprobanteFirmadoUrl={comprobanteFirmadoUrl}
                  comprobanteEsPdf={
                    p.comprobanteUrl ? esPdf(p.comprobanteUrl) : false
                  }
                />
              </li>
            );
          })}
        </ul>
      )}

      {/* C-035: paginación de la bandeja (acota los comprobantes firmados). */}
      {(pagina > 1 || hayMas) && (
        <nav
          aria-label="Paginación de pagos por validar"
          className="mt-6 flex items-center justify-center gap-4"
        >
          {pagina > 1 ? (
            <Link
              href={`/panel/validacion-pagos?pagina=${pagina - 1}`}
              className="rounded-md border border-linea px-4 py-2 text-sm text-tinta hover:border-dorado"
            >
              ← Anterior
            </Link>
          ) : (
            <span
              aria-disabled="true"
              className="rounded-md border border-linea px-4 py-2 text-sm text-gris"
            >
              ← Anterior
            </span>
          )}
          <span className="text-sm text-gris">Página {pagina}</span>
          {hayMas ? (
            <Link
              href={`/panel/validacion-pagos?pagina=${pagina + 1}`}
              className="rounded-md border border-linea px-4 py-2 text-sm text-tinta hover:border-dorado"
            >
              Siguiente →
            </Link>
          ) : (
            <span
              aria-disabled="true"
              className="rounded-md border border-linea px-4 py-2 text-sm text-gris"
            >
              Siguiente →
            </span>
          )}
        </nav>
      )}
    </div>
  );
}
