import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { rutaInternaSegura } from "@/lib/auth/rutas";
import { createClient } from "@/lib/supabase/server";
import { FormularioVerificar2FA } from "./_componentes/formulario-verificar-2fa";

export const metadata: Metadata = {
  title: "Verificación en dos pasos · Saskesita",
};

/**
 * Página del reto de segundo factor (2FA / TOTP) para el panel.
 *
 * Se llega aquí cuando el usuario ya inició sesión con contraseña pero su
 * sesión sigue en `aal1` teniendo un factor TOTP verificado. El proxy
 * (`actualizarSesion`) y el inicio de sesión mandan aquí con `?redirect=<destino>`.
 *
 * - Sin sesión, al inicio de sesión.
 * - El destino pasa por `rutaInternaSegura` (B1 T4, H-B1-N2): nada que el
 *   navegador pudiera convertir en otro dominio; si no sirve, `/panel`.
 * - Si no hay código pendiente (sin factor o ya en aal2), directo al destino:
 *   una clienta sin factor no se queda aquí (el panel la manda a /cuenta).
 *   Si el nivel no se puede leer, se muestra el formulario: siempre se puede
 *   cerrar la sesión.
 *
 * En Next.js 16 `searchParams` es asíncrono, por eso se hace `await`.
 */
export default async function PaginaVerificar2FA({
  searchParams,
}: {
  searchParams: Promise<{ redirect?: string | string[] }>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect("/login");
  }

  // El parámetro de la URL se llama `redirect`; el alias evita chocar con la
  // función `redirect` de next/navigation.
  const { redirect: destinoCrudo } = await searchParams;
  const destino = rutaInternaSegura(
    typeof destinoCrudo === "string" ? destinoCrudo : null,
    "/panel",
  );

  const { data: aal, error } =
    await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (!error && !(aal.currentLevel === "aal1" && aal.nextLevel === "aal2")) {
    redirect(destino);
  }

  return (
    <div className="rounded-md border border-linea bg-white p-8 shadow-sm">
      <h1 className="mb-1 font-serif text-2xl text-tinta">
        Verificación en dos pasos
      </h1>
      <p className="mb-6 text-sm text-gris">
        Introduce el código de tu aplicación de autenticación
      </p>

      <FormularioVerificar2FA destino={destino} />
    </div>
  );
}
