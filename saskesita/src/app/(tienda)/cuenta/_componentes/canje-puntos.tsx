"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { canjearPuntosAction } from "@/lib/datos/acciones-puntos";
import { pesos } from "@/lib/formato";
import Icono, { type NombreIcono } from "@/components/ui/Icono";

/** Opciones de canje disponibles (puntos → saldo, 1 punto = $1). */
const OPCIONES = [
  { puntos: 50, icono: "cupon" as NombreIcono },
  { puntos: 100, icono: "cupon" as NombreIcono },
  { puntos: 200, icono: "regalo" as NombreIcono },
];

/** Estado del mensaje de retroalimentación tras un canje. */
type Aviso = { tipo: "ok" | "error"; texto: string } | null;

/**
 * Botonera de canje de puntos. Llama a `canjearPuntosAction` con useTransition;
 * tras éxito refresca la ruta para reflejar saldo e historial actualizados.
 */
export function CanjePuntos({
  puntosDisponibles,
}: {
  puntosDisponibles: number;
}) {
  const router = useRouter();
  const [pendiente, startTransition] = useTransition();
  const [aviso, setAviso] = useState<Aviso>(null);
  const [enCurso, setEnCurso] = useState<number | null>(null);

  function canjear(puntos: number) {
    setAviso(null);
    setEnCurso(puntos);
    startTransition(async () => {
      const r = await canjearPuntosAction(puntos);
      setEnCurso(null);
      if (r.ok) {
        setAviso({
          tipo: "ok",
          texto: `¡Listo! Generamos ${pesos(r.saldoGenerado)} de saldo a favor. Te quedan ${r.puntosRestantes} puntos.`,
        });
        router.refresh();
      } else {
        setAviso({ tipo: "error", texto: r.error });
      }
    });
  }

  return (
    <div>
      {aviso ? (
        <div
          role={aviso.tipo === "error" ? "alert" : "status"}
          className={`mb-4 rounded-[12px] border px-4 py-3 text-[13.5px] ${
            aviso.tipo === "ok"
              ? "border-[#BFDCC4] bg-[#E6F1E8] text-verde"
              : "border-[#E2C5C5] bg-[#F6E7E7] text-rojo"
          }`}
        >
          {aviso.texto}
        </div>
      ) : null}

      <div className="grid gap-[18px] md:grid-cols-3">
        {OPCIONES.map(({ puntos, icono }) => {
          const alcanza = puntosDisponibles >= puntos;
          const cargando = pendiente && enCurso === puntos;
          return (
            <div
              key={puntos}
              className="rounded-[16px] border border-linea bg-white p-[22px] text-center"
            >
              <Icono nombre={icono} className="mx-auto h-9 w-9 text-rosa-vivo" />
              <h3 className="my-1 font-serif text-base text-tinta">
                {pesos(puntos)} de saldo
              </h3>
              <div className="mt-2 inline-block rounded-full bg-rosa-suave px-[14px] py-[5px] text-[13px] font-bold text-rosa-vivo">
                {puntos} puntos
              </div>
              <button
                type="button"
                disabled={!alcanza || pendiente}
                onClick={() => canjear(puntos)}
                className={`mt-[14px] block w-full rounded-full border p-[10px] text-[13px] font-semibold transition-colors ${
                  alcanza
                    ? "border-rosa-vivo text-rosa-vivo hover:bg-rosa-suave"
                    : "cursor-not-allowed border-linea text-gris"
                }`}
              >
                {cargando
                  ? "Canjeando…"
                  : alcanza
                    ? "Canjear"
                    : `Te faltan ${puntos - puntosDisponibles}`}
              </button>
            </div>
          );
        })}
      </div>

      <p className="mt-4 text-[12px] text-gris">
        Al canjear, tus puntos se convierten en saldo a favor (1 punto = $1),
        visible en{" "}
        <span className="text-dorado-osc">Mis preventas y saldo</span>. Ya
        puedes usar ese saldo al pagar: se descuenta de lo que pagas hoy en el
        checkout.
      </p>
    </div>
  );
}
