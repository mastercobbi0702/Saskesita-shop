import type { Metadata } from "next";
import Link from "next/link";
import { AvisoSimplificado } from "@/components/legal/AvisoSimplificado";
import { obtenerConfigCheckout } from "@/lib/datos/config-publica";
import { BotonesSociales } from "../_componentes/botones-sociales";
import { FormularioRegistro } from "../_componentes/formulario-registro";

export const metadata: Metadata = {
  title: "Crear cuenta · Saskesita",
};

/**
 * Página de registro de cliente (correo + contraseña + proveedores sociales).
 */
export default async function PaginaRegistro() {
  const config = await obtenerConfigCheckout();
  return (
    <div className="rounded-md border border-linea bg-white p-8 shadow-sm">
      <h1 className="mb-1 font-serif text-2xl text-tinta">Crear cuenta</h1>
      <p className="mb-6 text-sm text-gris">
        Únete a Saskesita y empieza tu colección
      </p>

      {/* Aviso corto del registro (B6 T3, E/P-10): arriba de «Continuar con
          Google», que también crea la cuenta, y junto al formulario. Una sola
          vez: vale para las dos formas de registrarse. */}
      <AvisoSimplificado
        contexto="registro"
        activo={config.pedidoConfiableActivo}
        responsable={config.proveedor?.nombre_comercial}
        razonSocial={config.proveedor?.titular_o_razon_social}
        className="mb-4 text-[12px] text-gris"
      />
      <BotonesSociales />

      <div className="my-5 flex items-center gap-3">
        <span className="h-px flex-1 bg-linea" />
        <span className="text-xs uppercase tracking-wide text-gris">o</span>
        <span className="h-px flex-1 bg-linea" />
      </div>

      <FormularioRegistro />

      <p className="mt-6 text-center text-sm text-gris">
        ¿Ya tienes cuenta?{" "}
        <Link
          href="/login"
          className="text-dorado-osc underline underline-offset-2"
        >
          Inicia sesión
        </Link>
      </p>
    </div>
  );
}
