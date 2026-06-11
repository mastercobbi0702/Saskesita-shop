import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { obtenerUsuario } from "@/lib/auth/session";
import { FormularioVerificar2FA } from "./_componentes/formulario-verificar-2fa";

export const metadata: Metadata = {
  title: "Verificación en dos pasos · Saskesita",
};

/**
 * Página del reto de segundo factor (2FA / TOTP) para el panel admin.
 *
 * Se llega aquí cuando el usuario ya inició sesión con contraseña pero su
 * sesión sigue en `aal1` teniendo un factor TOTP verificado. El middleware
 * (`actualizarSesion`) redirige a esta ruta con `?redirect=<destino>`.
 *
 * En Next.js 16 `searchParams` es asíncrono, por eso se hace `await`.
 * - `redirect`: destino al que volver tras pasar el segundo factor.
 */
export default async function PaginaVerificar2FA({
  searchParams,
}: {
  searchParams: Promise<{ redirect?: string }>;
}) {
  // Guard server-side: sin usuario en sesión no hay reto 2FA que mostrar.
  // (El parámetro de la URL se llama `redirect`; usamos un alias para no chocar
  // con la función `redirect` de next/navigation.)
  const usuario = await obtenerUsuario();
  if (!usuario) {
    redirect("/login");
  }

  const { redirect: destino } = await searchParams;

  return (
    <div className="rounded-md border border-linea bg-white p-8 shadow-sm">
      <h1 className="mb-1 font-serif text-2xl text-tinta">
        Verificación en dos pasos
      </h1>
      <p className="mb-6 text-sm text-gris">
        Introduce el código de tu aplicación de autenticación 🌸
      </p>

      <FormularioVerificar2FA destino={destino} />
    </div>
  );
}
