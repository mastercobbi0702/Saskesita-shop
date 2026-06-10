import type { Metadata } from "next";
import Link from "next/link";
import { FormularioRestablecer } from "../_componentes/formulario-restablecer";

export const metadata: Metadata = {
  title: "Nueva contraseña · Saskesita",
};

/**
 * Página para definir la nueva contraseña.
 *
 * Se llega aquí desde el enlace del correo, que pasa por `/auth/callback` y
 * deja una sesión activa para poder actualizar la contraseña.
 */
export default function PaginaRestablecer() {
  return (
    <div className="rounded-md border border-linea bg-white p-8 shadow-sm">
      <h1 className="mb-1 font-serif text-2xl text-tinta">Nueva contraseña</h1>
      <p className="mb-6 text-sm text-gris">
        Elige una contraseña nueva para tu cuenta 🌸
      </p>

      <FormularioRestablecer />

      <p className="mt-6 text-center text-sm text-gris">
        <Link
          href="/login"
          className="text-dorado-osc underline-offset-2 hover:underline"
        >
          Volver a iniciar sesión
        </Link>
      </p>
    </div>
  );
}
