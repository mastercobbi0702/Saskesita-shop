import type { Metadata } from "next";
import Mascota from "@/components/tienda/Mascota";
import Boton from "@/components/ui/Boton";
import { bajaAvisameAction } from "@/lib/datos/acciones-avisame";

export const metadata: Metadata = {
  title: "Dejar de recibir el aviso · Saskesita",
  robots: { index: false, follow: false },
};

/**
 * Baja de «Avísame» desde el enlace del correo (Sección 3 §7). Pide confirmar
 * con un botón (POST): abrir el enlace no da de baja a nadie.
 */
export default async function BajaAvisamePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ hecho?: string }>;
}) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  const hecho = sp.hecho === "1";
  return (
    <div className="mx-auto max-w-[520px] px-7 py-20 text-center">
      <Mascota momento={hecho ? "saluda" : "letrero"} tamano={110} className="mx-auto mb-4" />
      {hecho ? (
        <>
          <h1 className="font-serif text-[28px] text-tinta">Listo</h1>
          <p className="mt-3 text-[15px] text-gris">Ya no te vamos a escribir por este aviso.</p>
          <Boton href="/catalogo" className="mt-6">
            Ver el catálogo
          </Boton>
        </>
      ) : (
        <>
          <h1 className="font-serif text-[28px] text-tinta">¿Ya no quieres este aviso?</h1>
          <p className="mt-3 text-[15px] text-gris">
            Si te das de baja, no te escribiremos cuando vuelva la pieza.
          </p>
          <form action={bajaAvisameAction} className="mt-6">
            <input type="hidden" name="token" value={token} />
            <Boton type="submit">Darme de baja</Boton>
          </form>
        </>
      )}
    </div>
  );
}
