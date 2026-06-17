import { requiereRol } from "@/lib/auth/roles";
import { obtenerConfiguracion } from "@/lib/datos/reportes-admin";
import { EncabezadoPanel } from "../_componentes/etiquetas";
import {
  FormTarifasEnvio,
  FormUmbralEnvio,
  FormDatosBancarios,
  FormContacto,
  FormTextosLegales,
} from "./_componentes/formularios-config";
import {
  leerTarifasEnvio,
  leerUmbral,
  leerDatosBancarios,
  leerContacto,
  leerTextosLegales,
} from "./_componentes/lectura-config";

/**
 * Configuración: edición de la tabla `configuracion` (clave/valor jsonb).
 * Lee todas las claves del servidor y entrega cada valor (validado a su forma)
 * al formulario correspondiente, que guarda con `guardarConfigAction`.
 */
export default async function PaginaConfiguracion() {
  await requiereRol(["administradora"]);

  const config = await obtenerConfiguracion();

  return (
    <div>
      <EncabezadoPanel
        titulo="Configuración"
        subtitulo="Tarifas de envío, datos bancarios, contacto y textos legales."
      />

      <FormTarifasEnvio inicial={leerTarifasEnvio(config.tarifas_envio)} />
      <FormUmbralEnvio inicial={leerUmbral(config.umbral_envio_gratis)} />
      <FormDatosBancarios
        inicial={leerDatosBancarios(config.datos_bancarios)}
      />
      <FormContacto inicial={leerContacto(config.contacto)} />
      <FormTextosLegales inicial={leerTextosLegales(config.textos_legales)} />
    </div>
  );
}
