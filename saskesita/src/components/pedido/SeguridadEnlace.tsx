"use client";

import { useState, useTransition } from "react";
import { olvidarDispositivoAction, rotarEnlaceAction } from "@/lib/datos/acciones-mi-pedido";
import { conFallo } from "@/lib/errores/codigos";
import { AVISO_ENLACE_NUEVO } from "./AvisoEnlaceNuevo";

/**
 * «Seguridad del enlace» (spec §4 y legal §12.3). «Genera uno nuevo» solo con
 * la tienda activa: antes del encendido su correo sale descartado (3c, duda 8).
 * `porSesion` (`mi.por_sesion`): el pedido se abrió con la sesión de su dueña.
 */
export function SeguridadEnlace({
  numero,
  activo,
  porSesion = false,
}: {
  numero: string;
  activo: boolean;
  porSesion?: boolean;
}) {
  const [pendiente, iniciar] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [listo, setListo] = useState(false);

  const rotar = () =>
    iniciar(async () => {
      setError(null);
      const r = await conFallo(rotarEnlaceAction(numero));
      if (!r.ok) return setError(r.error);
      // B7-ter T2 ([13]): con la sesión de la dueña del pedido, ella lo sigue viendo por su sesión (la
      // página se vuelve a pintar con acceso): el «Listo» va aquí y no se va a «Recupera tu pedido».
      if (porSesion) return setListo(true);
      // B7-bis T4: por el enlace, la acción olvida la cookie y Next vuelve a pintar el pedido sin
      // acceso (esta tarjeta desaparece): el «Listo» va en /pedido/recuperar, como «Cerrar en este
      // dispositivo». B7-ter T2 ([14]): lo dice el aviso de un solo uso que deja la acción, no la URL.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign(`/pedido/recuperar?numero=${encodeURIComponent(numero)}`);
    });
  const cerrar = () =>
    iniciar(async () => {
      setError(null);
      const r = await conFallo(olvidarDispositivoAction(numero));
      if (!r.ok) return setError(r.error);
      // Recarga completa a propósito: así no queda en la caché del navegador el pedido que se acaba de cerrar.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/pedido/recuperar");
    });

  return (
    <section aria-labelledby="seguridad-enlace" className="mt-[22px] rounded-[16px] border border-linea bg-white px-6 py-5">
      <h2 id="seguridad-enlace" className="mb-2 font-serif text-[18px] text-tinta">
        Seguridad del enlace
      </h2>
      <p className="text-[13.5px] text-gris">
        Este enlace es solo tuyo: no lo compartas. Con él no se puede cambiar tu correo ni tu dirección.
      </p>
      <div className="mt-3 flex flex-wrap gap-3">
        {activo ? (
          <button type="button" onClick={rotar} disabled={pendiente} className="rounded-full border border-rosa-vivo px-5 py-2 text-[13px] font-semibold text-rosa-vivo hover:bg-rosa-suave disabled:opacity-60">
            ¿Compartiste este enlace? Genera uno nuevo
          </button>
        ) : null}
        <button type="button" onClick={cerrar} disabled={pendiente} className="rounded-full border border-linea px-5 py-2 text-[13px] text-tinta hover:bg-crema disabled:opacity-60">
          Cerrar en este dispositivo
        </button>
      </div>
      {listo ? (
        <p role="status" className="mt-3 text-[13px] text-verde">
          {AVISO_ENLACE_NUEVO}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-3 text-[13px] text-rojo">
          {error}
        </p>
      ) : null}
    </section>
  );
}
