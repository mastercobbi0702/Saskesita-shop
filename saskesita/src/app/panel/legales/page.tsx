import { Fragment } from "react";
import { requiereRol } from "@/lib/auth/roles";
import { siguienteVersion } from "@/lib/config/fase3";
import { cargarVersionesTerminos, leerTerminosVigentes } from "@/lib/datos/configuracion-fase3";
import { obtenerConfiguracion } from "@/lib/datos/reportes-admin";
import { DOCUMENTOS_LEGALES, leerContenidoLegal } from "@/lib/legales/documentos";
import { createClient } from "@/lib/supabase/server";
import { EncabezadoPanel } from "../_componentes/etiquetas";
import { EditorLegal } from "./_componentes/editor-legal";
import { EstadoAviso } from "./_componentes/estado-aviso";
import { PublicarTerminos } from "./_componentes/publicar-terminos";

/**
 * Legales: versiones inmutables de los Términos (fase 3, A.3) y edición del
 * contenido de las páginas /legal/* que usa la tienda mientras la fase 3 está
 * apagada. Cada documento se guarda en `configuracion` bajo su clave `legal_*`
 * con `guardarConfigAction`; un editor vacío NO borra el texto oficial.
 * Arriba del editor del Aviso de privacidad, lo que le falta para encender
 * (B6 T7: `pendientes_aviso_privacidad`, la misma revisión que el encendido).
 */
export default async function PaginaLegales() {
  await requiereRol(["administradora"]);

  const supabase = await createClient();
  const [config, versiones, vigente, aviso] = await Promise.all([
    obtenerConfiguracion(),
    cargarVersionesTerminos(supabase),
    leerTerminosVigentes(supabase),
    supabase.rpc("pendientes_aviso_privacidad"),
  ]);
  // null si la lectura falla: EstadoAviso lo dice en vez de darlo por listo.
  const pendientesAviso = aviso.error || !Array.isArray(aviso.data) ? null : aviso.data;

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
        <Fragment key={doc.clave}>
          {doc.clave === "legal_aviso_privacidad" && <EstadoAviso pendientes={pendientesAviso} />}
          <EditorLegal
            clave={doc.clave}
            titulo={doc.titulo}
            rutaPublica={doc.rutaPublica}
            inicial={leerContenidoLegal(config[doc.clave])}
          />
        </Fragment>
      ))}
    </div>
  );
}
