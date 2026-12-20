import Link from "next/link";
import { notFound } from "next/navigation";
import { requiereRol } from "@/lib/auth/roles";
import {
  listarCategorias,
  obtenerProductoParaEditar,
} from "@/lib/datos/productos-admin";
import { listarOpcionesEtiqueta } from "@/lib/datos/etiquetas-admin";
import { EncabezadoPanel } from "../../../_componentes/etiquetas";
import {
  FormularioProducto,
  type ProductoInicial,
} from "../../_componentes/formulario-producto";

/**
 * Edición de producto. Solo para administradoras. Precarga el producto con sus
 * variantes y stock; si no existe, 404. En Next.js 16 `params` es una Promesa.
 */
export default async function PaginaEditarProducto({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requiereRol(["administradora"]);

  const { id } = await params;

  const [categorias, producto, fabricantes, series] = await Promise.all([
    listarCategorias(),
    obtenerProductoParaEditar(id),
    listarOpcionesEtiqueta("fabricantes"),
    listarOpcionesEtiqueta("franquicias"),
  ]);

  if (!producto) {
    notFound();
  }

  const inicial: ProductoInicial = {
    id: producto.id,
    nombre: producto.nombre,
    slug: producto.slug,
    descripcion: producto.descripcion,
    marca: producto.marca,
    atributos: producto.atributos,
    categoriaId: producto.categoriaId,
    precioBase: producto.precioBase,
    estado: producto.estado,
    esPreventa: producto.esPreventa,
    anticipoPct: producto.anticipoPct,
    anticipoMinimoMonto: producto.anticipoMinimoMonto,
    fechaEstimadaLlegada: producto.fechaEstimadaLlegada,
    paisOrigen: producto.paisOrigen,
    preventaCierreEn: producto.preventaCierreEn,
    preventaCupo: producto.preventaCupo,
    preventaLimitePorPersona: producto.preventaLimitePorPersona,
    preventasPorLlegar: producto.preventasPorLlegar,
    preventaCancelada: producto.preventaCancelada,
    imagenes: producto.imagenes,
    variantes: producto.variantes,
    clasificacion: producto.clasificacion,
  };

  return (
    <div>
      <nav className="mb-4 text-sm text-gris">
        <Link href="/panel/productos" className="hover:text-tinta">
          Productos
        </Link>
        <span className="mx-2 text-linea">/</span>
        <span className="text-tinta">Editar</span>
      </nav>

      <EncabezadoPanel titulo="Editar producto" subtitulo={producto.nombre} />

      <FormularioProducto
        categorias={categorias}
        fabricantes={fabricantes}
        series={series}
        producto={inicial}
      />
    </div>
  );
}
