import { requiereRol } from "@/lib/auth/roles";
import { listarCategoriasAdmin } from "@/lib/datos/categorias-admin";
import { EncabezadoPanel } from "../_componentes/etiquetas";
import { GestorCategorias } from "./_componentes/gestor-categorias";

/**
 * Gestión de categorías del catálogo. Solo para administradoras: crear, editar,
 * ocultar (activo) y borrar categorías que organizan los productos de la tienda.
 */
export default async function PaginaCategorias() {
  await requiereRol(["administradora"]);

  const categorias = await listarCategoriasAdmin();

  return (
    <div>
      <EncabezadoPanel
        titulo="Categorías"
        subtitulo="Organiza el catálogo de la tienda"
      />
      <GestorCategorias categorias={categorias} />
    </div>
  );
}
