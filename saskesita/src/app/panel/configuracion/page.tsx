import Link from "next/link";
import { requiereRol } from "@/lib/auth/roles";
import { hoyEnTienda } from "@/lib/checkout/entrega";
import { compuertasMercadoPago } from "@/lib/config/fase3";
import {
  cargarDiasInhabiles,
  cargarPruebasCorreo,
  leerCompuertasMercadoPago,
} from "@/lib/datos/configuracion-fase3";
import { obtenerConfiguracion } from "@/lib/datos/reportes-admin";
import { createClient } from "@/lib/supabase/server";
import { EncabezadoPanel } from "../_componentes/etiquetas";
import {
  FormTarifasEnvio,
  FormUmbralEnvio,
  FormDatosBancarios,
  FormContacto,
} from "./_componentes/formularios-config";
import {
  FormCorreosTienda,
  FormDiasInhabiles,
  FormHorario,
  FormInterruptores,
  FormMercadoPago,
  FormProveedor,
  FormReglasLegales,
  FormTarifasDesde4,
  FormTiemposEntrega,
  FormTopeDescuento,
  TablaPlazos,
} from "./_componentes/formularios-fase3";
import { InterruptorAgotados } from "./_componentes/interruptor-agotados";
import {
  leerAvisos,
  leerContacto,
  leerDatosBancarios,
  leerHorario,
  leerInterruptores,
  leerMercadoPago,
  leerPlazos,
  leerProveedor,
  leerReglasLegales,
  leerTarifasDesde4,
  leerTarifasEnvio,
  leerTiempos,
  leerTopeDescuento,
  leerUmbral,
} from "./_componentes/lectura-config";

/**
 * Configuración: edición de la tabla `configuracion` (clave/valor jsonb), con
 * las claves de la fase 3 (spec pedido confiable §8.7; mapa §3.4). Lee todas
 * las claves del servidor y entrega cada valor, ya en su forma, a su formulario.
 */
export default async function PaginaConfiguracion() {
  await requiereRol(["administradora"]);

  const supabase = await createClient();
  const [config, dias, pruebas, compuertas] = await Promise.all([
    obtenerConfiguracion(),
    cargarDiasInhabiles(supabase, hoyEnTienda()),
    cargarPruebasCorreo(supabase),
    leerCompuertasMercadoPago(supabase),
  ]);

  return (
    <div>
      <EncabezadoPanel
        titulo="Configuración"
        subtitulo="Envíos, cobro, avisos, días inhábiles, proveedor y reglas de la tienda."
      />

      <FormTarifasEnvio inicial={leerTarifasEnvio(config.tarifas_envio)} />
      <FormTarifasDesde4 inicial={leerTarifasDesde4(config.tarifas_envio_desde_4)} />
      <FormUmbralEnvio inicial={leerUmbral(config.umbral_envio_gratis)} />
      <FormTiemposEntrega inicial={leerTiempos(config.tiempos_entrega)} />
      <FormDatosBancarios inicial={leerDatosBancarios(config.datos_bancarios)} />
      <FormMercadoPago activo={leerMercadoPago(config.mercadopago).activo} compuertas={compuertasMercadoPago(compuertas)} />
      <FormContacto inicial={leerContacto(config.contacto)} />
      <FormHorario inicial={leerHorario(config.horario_atencion)} />
      <FormCorreosTienda inicial={leerAvisos(config.avisos)} pruebas={pruebas} />
      <FormDiasInhabiles dias={dias} />
      <TablaPlazos plazos={leerPlazos(config.plazos)} />
      <FormInterruptores inicial={leerInterruptores(config.compensaciones_preventa)} />
      {/* S6-4: encendido salvo que se haya guardado `false`. */}
      <InterruptorAgotados inicial={config.mostrar_agotados !== false} />
      <FormProveedor inicial={leerProveedor(config.proveedor)} />
      <FormReglasLegales inicial={leerReglasLegales(config)} />
      <FormTopeDescuento inicial={leerTopeDescuento(config.devoluciones)} />
      {/* Los textos legales viven en /panel/legales (claves legal_*), que es lo
          que la tienda publica; aquí solo el enlace. */}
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
