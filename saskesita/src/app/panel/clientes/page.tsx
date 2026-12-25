import { formatearInstante } from "@/lib/fechas";
import Link from "next/link";
import { requiereRol } from "@/lib/auth/roles";
import { listarClientes } from "@/lib/datos/reportes-admin";
import Paginacion from "@/components/ui/Paginacion";
import { EncabezadoPanel } from "../_componentes/etiquetas";

// Filas por página en el listado de clientes.
const POR_PAGINA = 25;

/**
 * Clientes: lista de la base de clientes con su contacto, fecha de alta y nº
 * de pedidos de cada uno. La administradora lee todo gracias a RLS.
 */

function formatearFecha(iso: string): string {
  return formatearInstante(iso, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** Inicial para el avatar (primera letra del nombre o del email). */
function inicial(nombre: string | null, email: string | null): string {
  const base = nombre?.trim() || email?.trim() || "?";
  return base.charAt(0).toUpperCase();
}

export default async function PaginaClientes({
  searchParams,
}: {
  searchParams: Promise<{ pagina?: string }>;
}) {
  await requiereRol(["administradora"]);

  const sp = await searchParams;
  const pagina = Math.max(0, Number(sp.pagina ?? 0));

  const { filas: clientes, total } = await listarClientes(pagina, POR_PAGINA);
  const conPedidos = clientes.filter((c) => c.numPedidos > 0).length;

  return (
    <div>
      <EncabezadoPanel
        titulo="Clientes"
        subtitulo={`${total} cliente(s) registrado(s) · ${conPedidos} en esta página con al menos un pedido`}
      />

      <div className="overflow-hidden rounded-md border border-linea bg-white">
        {clientes.length === 0 ? (
          <p className="px-6 py-10 text-center text-sm text-gris">
            Todavía no hay clientes registrados.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-linea text-left text-xs uppercase tracking-wider text-gris">
                  <th className="px-4 py-3 font-semibold">Cliente</th>
                  <th className="px-4 py-3 font-semibold">Contacto</th>
                  <th className="px-4 py-3 font-semibold">Alta</th>
                  <th className="px-4 py-3 font-semibold">Nº de pedidos</th>
                </tr>
              </thead>
              <tbody>
                {clientes.map((c) => (
                  <tr
                    key={c.id}
                    className="border-b border-linea last:border-0 hover:bg-crema"
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-rosa-palo text-sm text-white">
                          {inicial(c.nombre, c.email)}
                        </span>
                        <Link
                          href={`/panel/clientes/${c.id}`}
                          className="text-tinta hover:text-dorado-osc hover:underline"
                        >
                          {c.nombre?.trim() || "Sin nombre"}
                        </Link>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-tinta">{c.email ?? "—"}</div>
                      <div className="text-xs text-gris">
                        {c.telefono ?? "Sin teléfono"}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-gris">
                      {formatearFecha(c.creadoEn)}
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-serif text-tinta">
                        {c.numPedidos}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Paginacion
        pagina={pagina}
        total={total}
        porPagina={POR_PAGINA}
        basePath="/panel/clientes"
      />
    </div>
  );
}
