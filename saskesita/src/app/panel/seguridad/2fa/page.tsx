import { requiereRol } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";
import { Configurador2FA } from "./_componentes/configurador-2fa";

/*
 * IMPORTANTE: MFA (TOTP) debe habilitarse en el panel de Supabase
 * (Authentication → Multi-Factor Authentication) para que este flujo funcione.
 */

/**
 * Página de configuración de la verificación en dos pasos (2FA / MFA TOTP).
 *
 * La abre TODO el personal (B1 T5, F13/5): con ENFORCE_2FA el proxy manda
 * aquí a quien todavía no tiene factor, así que no puede regresar a nadie a
 * /panel (eso era un bucle para la auxiliar y el almacén). El menú sigue
 * mostrando «Seguridad» solo a la administradora (`permisos.ts`).
 *
 * Lee del servidor si ya hay un factor verificado (`totp` solo trae los
 * verificados) para mostrar el estado en vez del botón «Activar».
 */
export default async function Pagina2FA() {
  await requiereRol(["administradora", "auxiliar", "almacen"]);

  const supabase = await createClient();
  const { data } = await supabase.auth.mfa.listFactors();
  const activa = (data?.totp ?? []).some((f) => f.status === "verified");

  return (
    <div className="max-w-xl">
      <h1 className="mb-1 font-serif text-2xl text-tinta">
        Verificación en dos pasos
      </h1>
      <p className="mb-6 text-sm text-gris">
        Protege tu cuenta del panel con un código temporal de tu aplicación de
        autenticación.
      </p>

      <Configurador2FA activa={activa} />
    </div>
  );
}
