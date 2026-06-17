import type { Metadata } from "next";
import Link from "next/link";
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
 */
export default async function PaginaLogin({
  searchParams,
}: {
  searchParams: Promise<{
    redirect?: string;
    registro?: string;
    reset?: string;
  }>;
}) {
  const { redirect, registro, reset } = await searchParams;

  return (
    <div className="rounded-md border border-linea bg-white p-8 shadow-sm">
      <h1 className="mb-1 font-serif text-2xl text-tinta">Iniciar sesión</h1>
      <p className="mb-6 text-sm text-gris">
        Entra a tu cuenta de Saskesita 🌸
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

      {reset === "ok" ? (
        <p
          className="mb-5 rounded-sm border border-linea bg-rosa-suave px-3 py-2 text-sm text-tinta"
          role="status"
        >
          ¡Contraseña actualizada! Ya puedes iniciar sesión con tu nueva
          contraseña.
        </p>
      ) : null}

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
          className="text-dorado-osc underline-offset-2 hover:underline"
        >
          ¿Olvidaste tu contraseña?
        </Link>
      </p>

      <p className="mt-6 text-center text-sm text-gris">
        ¿No tienes cuenta?{" "}
        <Link
          href="/registro"
          className="text-dorado-osc underline-offset-2 hover:underline"
        >
          Regístrate
        </Link>
      </p>
    </div>
  );
}
