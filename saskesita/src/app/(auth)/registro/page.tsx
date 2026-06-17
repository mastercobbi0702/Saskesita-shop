import type { Metadata } from "next";
import Link from "next/link";
import { BotonesSociales } from "../_componentes/botones-sociales";
import { FormularioRegistro } from "../_componentes/formulario-registro";

export const metadata: Metadata = {
  title: "Crear cuenta · Saskesita",
};

/**
 * Página de registro de cliente (correo + contraseña + proveedores sociales).
 */
export default function PaginaRegistro() {
  return (
    <div className="rounded-md border border-linea bg-white p-8 shadow-sm">
      <h1 className="mb-1 font-serif text-2xl text-tinta">Crear cuenta</h1>
      <p className="mb-6 text-sm text-gris">
        Únete a Saskesita y empieza tu colección 🌸
      </p>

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
          className="text-dorado-osc underline-offset-2 hover:underline"
        >
          Inicia sesión
        </Link>
      </p>
    </div>
  );
}
