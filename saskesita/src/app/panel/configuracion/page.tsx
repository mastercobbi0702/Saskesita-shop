import Link from "next/link";
import { requiereRol } from "@/lib/auth/roles";
import { obtenerConfiguracion } from "@/lib/datos/reportes-admin";
import { EncabezadoPanel } from "../_componentes/etiquetas";
import {
  FormTarifasEnvio,
  FormUmbralEnvio,
  FormDatosBancarios,
  FormContacto,
} from "./_componentes/formularios-config";
import {
  leerTarifasEnvio,
  leerUmbral,
  leerDatosBancarios,
  leerContacto,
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
        subtitulo="Tarifas de envío, datos bancarios y contacto."
      />

      <FormTarifasEnvio inicial={leerTarifasEnvio(config.tarifas_envio)} />
      <FormUmbralEnvio inicial={leerUmbral(config.umbral_envio_gratis)} />
      <FormDatosBancarios
        inicial={leerDatosBancarios(config.datos_bancarios)}
      />
      <FormContacto inicial={leerContacto(config.contacto)} />
      {/* Los textos legales viven en /panel/legales (claves legal_*), que es lo
          que la tienda publica. Aquí había un formulario que guardaba en
          `textos_legales`, una clave que nadie lee: decía "Guardado" y no
          publicaba nada. */}
      <section className="mb-6 rounded-md border border-linea bg-white p-6">
        <h2 className="font-serif text-lg text-tinta">Documentos legales</h2>
        <p className="mb-4 mt-1 text-xs text-gris">
          Términos y condiciones, Aviso de privacidad y Devoluciones se editan y
          publican desde su propia sección.
        </p>
        <Link
          href="/panel/legales"
          className="inline-flex rounded-md border border-linea px-4 py-2 text-sm text-tinta hover:border-dorado"
        >
          Editar textos legales →
        </Link>
      </section>
    </div>
  );
}
