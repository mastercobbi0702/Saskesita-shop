import { requiereRol } from "@/lib/auth/roles";
import { obtenerConfiguracion } from "@/lib/datos/reportes-admin";
import {
  DOCUMENTOS_LEGALES,
  leerContenidoLegal,
} from "@/lib/legales/documentos";
import { EncabezadoPanel } from "../_componentes/etiquetas";
import { EditorLegal } from "./_componentes/editor-legal";

/**
 * Legales: edición del contenido de las páginas /legal/* desde el panel.
 *
 * Cada documento se guarda en `configuracion` bajo su clave `legal_*` (valor
 * `{ contenido }`) con `guardarConfigAction` (solo administradora). Si una
 * clave nunca se ha guardado, la página pública muestra el texto oficial
 * hardcodeado, por lo que un editor vacío aquí NO borra nada.
 */
export default async function PaginaLegales() {
  await requiereRol(["administradora"]);

  const config = await obtenerConfiguracion();

  return (
    <div>
      <EncabezadoPanel
        titulo="Textos legales"
        subtitulo="Contenido de Términos y Condiciones, Aviso de Privacidad y Devoluciones. Mientras un documento no se guarde, la tienda muestra su texto oficial."
      />

      {DOCUMENTOS_LEGALES.map((doc) => (
        <EditorLegal
          key={doc.clave}
          clave={doc.clave}
          titulo={doc.titulo}
          rutaPublica={doc.rutaPublica}
          inicial={leerContenidoLegal(config[doc.clave])}
        />
      ))}
    </div>
  );
}
