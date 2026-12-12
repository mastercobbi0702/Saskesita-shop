import Link from "next/link";
import { requiereRol } from "@/lib/auth/roles";
import { listarProductosAdmin } from "@/lib/datos/admin";
import { preventasConFechaVencida } from "@/lib/datos/productos-admin";
import { pesos } from "@/lib/formato";
import Paginacion from "@/components/ui/Paginacion";
import {
  BadgeEstadoProducto,
  EncabezadoPanel,
} from "../_componentes/etiquetas";

// Filas por página en el catálogo de productos.
const POR_PAGINA = 25;

/**
 * Catálogo de productos del panel: nombre, categoría, precio, estado y nº de
 * variantes, con alta ("Nuevo producto") y edición por fila.
 */
export default async function PaginaProductos({
  searchParams,
}: {
  searchParams: Promise<{ pagina?: string }>;
}) {
  await requiereRol(["administradora"]);

  const sp = await searchParams;
  const pagina = Math.max(0, Number(sp.pagina ?? 0));

  const [{ filas: productos, total }, vencidas] = await Promise.all([
    listarProductosAdmin(pagina, POR_PAGINA),
    preventasConFechaVencida(),
  ]);

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <EncabezadoPanel
          titulo="Productos"
          subtitulo={`${total} producto(s) en el catálogo`}
        />
        <Link
          href="/panel/productos/nuevo"
          className="rounded-full border border-rosa-vivo bg-rosa-vivo px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-rosa-vivo/90"
        >
          + Nuevo producto
        </Link>
      </div>

      {vencidas.length > 0 ? (
        <section
          role="alert"
          aria-label="Preventas sin fecha futura"
          className="mb-5 rounded-md border border-dorado bg-[#fdf6ea] px-5 py-4 text-sm text-tinta"
        >
          <p className="mb-2">
            Estas preventas activas no tienen una fecha estimada futura. Muévela o desactívalas: sin fecha no se
            pueden vender.
          </p>
          <ul className="list-disc pl-5">
            {vencidas.map((p) => (
              <li key={p.id}>
                <Link href={`/panel/productos/${p.id}/editar`} className="text-rosa-osc underline">
                  {p.nombre}
                </Link>
                {p.fecha ? ` · ${p.fecha}` : " · sin fecha"}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="overflow-hidden rounded-md border border-linea bg-white">
        {productos.length === 0 ? (
          <p className="px-6 py-10 text-center text-sm text-gris">
            Aún no hay productos en el catálogo.
          </p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-linea text-left text-xs uppercase tracking-wider text-gris">
                <th className="px-4 py-3 font-semibold">Producto</th>
                <th className="px-4 py-3 font-semibold">Categoría</th>
                <th className="px-4 py-3 font-semibold">Precio</th>
                <th className="px-4 py-3 font-semibold">Variantes</th>
                <th className="px-4 py-3 font-semibold">Estado</th>
                <th className="px-4 py-3 font-semibold text-right">Acción</th>
              </tr>
            </thead>
            <tbody>
              {productos.map((p) => (
                <tr
                  key={p.id}
                  className="border-b border-linea last:border-0 hover:bg-crema"
                >
                  <td className="px-4 py-3 text-tinta">{p.nombre}</td>
                  <td className="px-4 py-3 text-gris">
                    {p.categoria ?? "Sin categoría"}
                  </td>
                  <td className="px-4 py-3 font-mono text-tinta">
                    {pesos(p.precio)}
                  </td>
                  <td className="px-4 py-3 text-gris">{p.numVariantes}</td>
                  <td className="px-4 py-3">
                    <BadgeEstadoProducto
                      estado={p.estado}
                      esPreventa={p.esPreventa}
                    />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link
                      href={`/panel/productos/${p.id}/editar`}
                      className="text-sm text-rosa-vivo hover:underline"
                    >
                      Editar
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <Paginacion
        pagina={pagina}
        total={total}
        porPagina={POR_PAGINA}
        basePath="/panel/productos"
      />
    </div>
  );
}
