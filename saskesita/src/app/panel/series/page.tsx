import { requiereRol } from "@/lib/auth/roles";
import { listarEtiquetasAdmin } from "@/lib/datos/etiquetas-admin";
import { EncabezadoPanel } from "../_componentes/etiquetas";
import { GestorEtiquetas } from "../_componentes/gestor-etiquetas";

/** Series (franquicias) del catálogo. Solo para administradoras (Sección 6 §2.9). */
export default async function PaginaSeries() {
  await requiereRol(["administradora"]);
  const series = await listarEtiquetasAdmin("franquicias");
  return (
    <div>
      <EncabezadoPanel
        titulo="Series"
        subtitulo="Las series o franquicias de los productos (Pokémon, Sanrio, Kimetsu no Yaiba…)"
      />
      <GestorEtiquetas tipo="franquicias" etiquetas={series} />
    </div>
  );
}
