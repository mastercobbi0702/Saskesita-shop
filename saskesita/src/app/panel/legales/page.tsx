import { requiereRol } from "@/lib/auth/roles";
import { siguienteVersion } from "@/lib/config/fase3";
import { cargarVersionesTerminos, leerTerminosVigentes } from "@/lib/datos/configuracion-fase3";
import { obtenerConfiguracion } from "@/lib/datos/reportes-admin";
import { DOCUMENTOS_LEGALES, leerContenidoLegal } from "@/lib/legales/documentos";
import { createClient } from "@/lib/supabase/server";
import { EncabezadoPanel } from "../_componentes/etiquetas";
import { EditorLegal } from "./_componentes/editor-legal";
import { PublicarTerminos } from "./_componentes/publicar-terminos";

/**
 * Legales: versiones inmutables de los Términos (fase 3, A.3) y edición del
 * contenido de las páginas /legal/* que usa la tienda mientras la fase 3 está
 * apagada. Cada documento se guarda en `configuracion` bajo su clave `legal_*`
 * con `guardarConfigAction`; un editor vacío NO borra el texto oficial.
 */
export default async function PaginaLegales() {
  await requiereRol(["administradora"]);

  const supabase = await createClient();
  const [config, versiones, vigente] = await Promise.all([
    obtenerConfiguracion(),
    cargarVersionesTerminos(supabase),
    leerTerminosVigentes(supabase),
  ]);

  return (
    <div>
      <EncabezadoPanel
        titulo="Textos legales"
        subtitulo="Contenido de Términos y Condiciones, Aviso de Privacidad y Devoluciones. Mientras un documento no se guarde, la tienda muestra su texto oficial."
      />

      <PublicarTerminos
        versiones={versiones}
        versionSugerida={siguienteVersion(vigente?.version ?? null)}
        textoInicial={vigente?.texto ?? leerContenidoLegal(config.legal_terminos)}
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
