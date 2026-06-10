import type { Metadata } from "next";
import Link from "next/link";
import { FormularioRecuperar } from "../_componentes/formulario-recuperar";

export const metadata: Metadata = {
  title: "Recuperar contraseña · Saskesita",
};

/**
 * Página para solicitar el enlace de recuperación de contraseña.
 *
 * En Next.js 16 `searchParams` es asíncrono, por eso se hace `await`.
 * - `enviado=1`: ya se solicitó el enlace; mostramos el aviso de revisar correo.
 */
export default async function PaginaRecuperar({
  searchParams,
}: {
  searchParams: Promise<{ enviado?: string }>;
}) {
  const { enviado } = await searchParams;

  return (
    <div className="rounded-md border border-linea bg-white p-8 shadow-sm">
      <h1 className="mb-1 font-serif text-2xl text-tinta">
        Recuperar contraseña
      </h1>
      <p className="mb-6 text-sm text-gris">
        Te enviaremos un enlace para crear una nueva contraseña 🌸
      </p>

      {enviado === "1" ? (
        <p
          className="mb-5 rounded-sm border border-linea bg-rosa-suave px-3 py-2 text-sm text-tinta"
          role="status"
        >
          Si el correo existe, te enviamos un enlace. Revisa tu correo (y la
          carpeta de spam).
        </p>
      ) : null}

      <FormularioRecuperar />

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
