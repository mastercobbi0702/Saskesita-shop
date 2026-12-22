import type { Metadata } from "next";
import Link from "next/link";
import Mascota from "@/components/tienda/Mascota";
import Boton from "@/components/ui/Boton";
import { bajaBoletinAction } from "@/lib/datos/acciones-boletin";

export const metadata: Metadata = {
  title: "Dejar de recibir el boletín · Saskesita",
  robots: { index: false, follow: false },
};

/**
 * Baja del boletín desde el enlace de cada correo (B6 T3; E/P-07), copia de la
 * de «Avísame». Pide confirmar con un botón (POST): abrir el enlace no da de
 * baja a nadie. Funciona aun con la tienda apagada. `?hecho=1` y `?error=1`
 * los pone `bajaBoletinAction`.
 */
export default async function BajaBoletinPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ hecho?: string; error?: string }>;
}) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  const hecho = sp.hecho === "1";
  const error = !hecho && sp.error === "1";
  return (
    <div className="mx-auto max-w-[520px] px-7 py-20 text-center">
      <Mascota momento={hecho ? "saluda" : "letrero"} tamano={110} className="mx-auto mb-4" />
      {hecho ? (
        <>
          <h1 className="font-serif text-[28px] text-tinta">Listo</h1>
          <p className="mt-3 text-[15px] text-gris">Borramos tu correo de la lista del boletín.</p>
          <Boton href="/catalogo" className="mt-6">
            Ver el catálogo
          </Boton>
        </>
      ) : (
        <>
          {error ? (
            <>
              <h1 className="font-serif text-[28px] text-tinta">No pudimos darte de baja</h1>
              <p className="mt-3 text-[15px] text-gris" role="alert">
                Intenta de nuevo en unos minutos o escríbenos desde{" "}
                <Link href="/contacto" className="underline underline-offset-2">
                  Contacto
                </Link>{" "}
                y te damos de baja nosotros.
              </p>
            </>
          ) : (
            <>
              <h1 className="font-serif text-[28px] text-tinta">¿Ya no quieres recibir el boletín?</h1>
              <p className="mt-3 text-[15px] text-gris">
                Si te das de baja, borramos tu correo de la lista y no te enviaremos más boletines.
              </p>
            </>
          )}
          <form action={bajaBoletinAction} className="mt-6">
            <input type="hidden" name="token" value={token} />
            <Boton type="submit">Darme de baja</Boton>
          </form>
        </>
      )}
    </div>
  );
}
