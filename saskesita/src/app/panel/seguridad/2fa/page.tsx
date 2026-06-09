import { requiereRol } from "@/lib/auth/roles";
import { Configurador2FA } from "./_componentes/configurador-2fa";

/*
 * IMPORTANTE: MFA (TOTP) debe habilitarse en el panel de Supabase
 * (Authentication → Multi-Factor Authentication) para que este flujo funcione.
 */

/**
 * Página de configuración de la verificación en dos pasos (2FA / MFA TOTP).
 * Solo accesible para la administradora; `requiereRol` redirige en caso
 * contrario.
 */
export default async function Pagina2FA() {
  await requiereRol(["administradora"]);

  return (
    <div className="max-w-xl">
      <h1 className="mb-1 font-serif text-2xl text-tinta">
        Verificación en dos pasos
      </h1>
      <p className="mb-6 text-sm text-gris">
        Protege tu cuenta de administradora con un código temporal de tu app
        autenticadora.
      </p>

      <Configurador2FA />
    </div>
  );
}
