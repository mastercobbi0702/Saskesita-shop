import type { Metadata } from "next";
import Link from "next/link";
import { AvisoSimplificado } from "@/components/legal/AvisoSimplificado";
import { obtenerConfigCheckout } from "@/lib/datos/config-publica";
import { BotonesSociales } from "../_componentes/botones-sociales";
import { FormularioLogin } from "../_componentes/formulario-login";

export const metadata: Metadata = {
  title: "Iniciar sesión · Saskesita",
};

/**
 * Página de inicio de sesión.
 *
 * En Next.js 16 `searchParams` es asíncrono, por eso se hace `await`.
 * - `redirect`: destino al que volver tras autenticarse.
 * - `registro=ok`: aviso de cuenta creada con éxito.
 * - `reset=ok`: aviso de contraseña cambiada con éxito.
 * - `error=auth`: el enlace del correo (confirmación o recuperación) venció o
 *   ya se usó; lo manda `/auth/callback` (B1 T7).
 */
export default async function PaginaLogin({
  searchParams,
}: {
  searchParams: Promise<{
    redirect?: string;
    registro?: string;
    reset?: string;
    error?: string;
  }>;
}) {
  const [{ redirect, registro, reset, error }, config] = await Promise.all([
    searchParams,
    obtenerConfigCheckout(),
  ]);

  return (
    <div className="rounded-md border border-linea bg-white p-8 shadow-sm">
      <h1 className="mb-1 font-serif text-2xl text-tinta">Iniciar sesión</h1>
      <p className="mb-6 text-sm text-gris">
        Entra a tu cuenta de Saskesita
      </p>

      {registro === "ok" ? (
        <p
          className="mb-5 rounded-sm border border-linea bg-rosa-suave px-3 py-2 text-sm text-tinta"
          role="status"
        >
          ¡Cuenta creada! Si te pedimos confirmar tu correo, revisa tu bandeja
          antes de entrar.
        </p>
      ) : null}

      {error === "auth" ? (
        <p
          className="mb-5 rounded-sm border border-rojo/40 bg-[#fbedec] px-3 py-2 text-sm text-[#9a4a4a]"
          role="alert"
        >
          El enlace que abriste ya no sirve: venció o ya se usó. Pide uno nuevo
          en «
          <Link href="/recuperar" className="font-medium underline underline-offset-2">
            ¿Olvidaste tu contraseña?
          </Link>
          » o inicia sesión.
        </p>
      ) : null}

      {reset === "ok" ? (
        <p
          className="mb-5 rounded-sm border border-linea bg-rosa-suave px-3 py-2 text-sm text-tinta"
          role="status"
        >
          ¡Contraseña actualizada! Ya puedes iniciar sesión con tu nueva
          contraseña.
        </p>
      ) : null}

      {/* Aviso corto del registro (B6 T3, E/P-10): «Continuar con Google»
          también crea la cuenta de quien entra por primera vez. */}
      <AvisoSimplificado
        contexto="registro"
        activo={config.pedidoConfiableActivo}
        responsable={config.proveedor?.nombre_comercial}
        razonSocial={config.proveedor?.titular_o_razon_social}
        className="mb-4 text-[12px] text-gris"
      />
      <BotonesSociales destino={redirect} />

      <div className="my-5 flex items-center gap-3">
        <span className="h-px flex-1 bg-linea" />
        <span className="text-xs uppercase tracking-wide text-gris">o</span>
        <span className="h-px flex-1 bg-linea" />
      </div>

      <FormularioLogin destino={redirect} />

      <p className="mt-4 text-center text-sm text-gris">
        <Link
          href="/recuperar"
          className="text-dorado-osc underline underline-offset-2"
        >
          ¿Olvidaste tu contraseña?
        </Link>
      </p>

      <p className="mt-6 text-center text-sm text-gris">
        ¿No tienes cuenta?{" "}
        <Link
          href="/registro"
          className="text-dorado-osc underline underline-offset-2"
        >
          Regístrate
        </Link>
      </p>
    </div>
  );
}
