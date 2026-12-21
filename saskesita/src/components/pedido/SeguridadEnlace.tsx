"use client";

import { useState, useTransition } from "react";
import { olvidarDispositivoAction, rotarEnlaceAction } from "@/lib/datos/acciones-mi-pedido";
import { conFallo } from "@/lib/errores/codigos";

/**
 * «Seguridad del enlace» (spec §4 y legal §12.3). «Genera uno nuevo» solo con
 * la tienda activa: antes del encendido su correo sale descartado (3c, duda 8).
 */
export function SeguridadEnlace({ numero, activo }: { numero: string; activo: boolean }) {
  const [pendiente, iniciar] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const rotar = () =>
    iniciar(async () => {
      setError(null);
      const r = await conFallo(rotarEnlaceAction(numero));
      if (!r.ok) return setError(r.error);
      // B7-bis T4: la acción olvida la cookie y Next vuelve a pintar el pedido sin acceso (esta
      // tarjeta desaparece): el «Listo» va en /pedido/recuperar, como «Cerrar en este dispositivo».
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign(`/pedido/recuperar?motivo=nuevo&numero=${encodeURIComponent(numero)}`);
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
      {error ? (
        <p role="alert" className="mt-3 text-[13px] text-rojo">
          {error}
        </p>
      ) : null}
    </section>
  );
}
