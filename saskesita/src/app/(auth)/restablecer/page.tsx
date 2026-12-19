import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { FormularioRestablecer } from "../_componentes/formulario-restablecer";

export const metadata: Metadata = {
  title: "Nueva contraseña · Saskesita",
};

/**
 * Página para definir la nueva contraseña.
 *
 * Se llega aquí desde el enlace del correo, que pasa por `/auth/callback` y
 * deja una sesión activa para poder actualizar la contraseña.
 *
 * Con verificación en dos pasos (B1 T10), esa sesión es aal1 y Supabase no
 * deja cambiar la contraseña (`insufficient_aal`): antes se pide el código en
 * `/verificar-2fa`, que regresa aquí. Si el nivel no se puede leer, se muestra
 * el formulario: el cambio dirá que falta el código.
 */
export default async function PaginaRestablecer() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) {
    const { data: aal, error } =
      await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (!error && aal.currentLevel === "aal1" && aal.nextLevel === "aal2") {
      redirect(`/verificar-2fa?redirect=${encodeURIComponent("/restablecer")}`);
    }
  }

  return (
    <div className="rounded-md border border-linea bg-white p-8 shadow-sm">
      <h1 className="mb-1 font-serif text-2xl text-tinta">Nueva contraseña</h1>
      <p className="mb-6 text-sm text-gris">
        Elige una contraseña nueva para tu cuenta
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
