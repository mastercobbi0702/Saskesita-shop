import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Revisa tu correo · Saskesita",
};

/**
 * Página de aviso tras un registro que requiere confirmación de correo.
 *
 * Se llega aquí desde la acción `registrarse` cuando `signUp` NO devuelve
 * sesión (Supabase tiene la confirmación de correo activada). Le pedimos al
 * cliente que abra el enlace que le enviamos para activar su cuenta.
 */
export default function PaginaRevisaTuCorreo() {
  return (
    <div className="rounded-md border border-linea bg-white p-8 shadow-sm">
      <h1 className="mb-1 font-serif text-2xl text-tinta">Revisa tu correo</h1>
      <p className="mb-6 text-sm text-gris">
        Casi listo: confirma tu cuenta para empezar 🌸
      </p>

      <p
        className="mb-5 rounded-sm border border-linea bg-rosa-suave px-3 py-2 text-sm text-tinta"
        role="status"
      >
        Te enviamos un enlace de confirmación a tu correo. Ábrelo para activar tu
        cuenta y poder iniciar sesión. Revisa también la carpeta de spam.
      </p>

      <p className="text-center text-sm text-gris">
        ¿Ya confirmaste tu cuenta?{" "}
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
