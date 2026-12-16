import Link from "next/link";
import { requiereRol } from "@/lib/auth/roles";
import { listarCategorias } from "@/lib/datos/productos-admin";
import { listarOpcionesEtiqueta } from "@/lib/datos/etiquetas-admin";
import { EncabezadoPanel } from "../../_componentes/etiquetas";
import { FormularioProducto } from "../_componentes/formulario-producto";

/**
 * Alta de producto. Solo accesible para administradoras. Carga las categorías
 * reales para el selector y delega el formulario al Client Component.
 */
export default async function PaginaNuevoProducto() {
  await requiereRol(["administradora"]);

  const [categorias, fabricantes, series] = await Promise.all([
    listarCategorias(),
    listarOpcionesEtiqueta("fabricantes"),
    listarOpcionesEtiqueta("franquicias"),
  ]);

  return (
    <div>
      <nav className="mb-4 text-sm text-gris">
        <Link href="/panel/productos" className="hover:text-tinta">
          Productos
        </Link>
        <span className="mx-2 text-linea">/</span>
        <span className="text-tinta">Nuevo</span>
      </nav>

      <EncabezadoPanel
        titulo="Nuevo producto"
        subtitulo="Crea un producto del catálogo con sus variantes y stock inicial."
      />

      <FormularioProducto
        categorias={categorias}
        fabricantes={fabricantes}
        series={series}
      />
    </div>
  );
}
