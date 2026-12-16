import { requiereRol } from "@/lib/auth/roles";
import { listarEtiquetasAdmin } from "@/lib/datos/etiquetas-admin";
import { EncabezadoPanel } from "../_componentes/etiquetas";
import { GestorEtiquetas } from "../_componentes/gestor-etiquetas";

/** Fabricantes del catálogo. Solo para administradoras (Sección 6 §2.9). */
export default async function PaginaFabricantes() {
  await requiereRol(["administradora"]);
  const fabricantes = await listarEtiquetasAdmin("fabricantes");
  return (
    <div>
      <EncabezadoPanel
        titulo="Fabricantes"
        subtitulo="Quién fabrica cada pieza (Good Smile, Bandai…). La marca de un producto se toma de su fabricante."
      />
      <GestorEtiquetas tipo="fabricantes" etiquetas={fabricantes} />
    </div>
  );
}
