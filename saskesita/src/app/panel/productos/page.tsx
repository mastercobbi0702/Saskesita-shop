import { requiereRol } from "@/lib/auth/roles";
import { listarProductosAdmin } from "@/lib/datos/admin";
import { pesos } from "@/lib/formato";
import {
  BadgeEstadoProducto,
  EncabezadoPanel,
} from "../_componentes/etiquetas";

/**
 * Catálogo de productos del panel: nombre, categoría, precio, estado y nº de
 * variantes. El alta/edición de producto queda como "próximamente".
 */
export default async function PaginaProductos() {
  await requiereRol(["administradora"]);

  const productos = await listarProductosAdmin();

  return (
    <div>
      <EncabezadoPanel
        titulo="Productos"
        subtitulo={`${productos.length} producto(s) en el catálogo`}
      />

      <p className="mb-5 inline-block rounded-sm border border-dashed border-linea bg-white px-4 py-2 text-sm text-gris">
        El alta y edición de productos estará disponible próximamente.
      </p>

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
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
