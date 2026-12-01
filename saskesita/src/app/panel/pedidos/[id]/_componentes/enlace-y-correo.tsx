"use client";

import { useId, useState } from "react";
import { CLASES, MensajesAccion, useAccionPanel } from "@/app/panel/_componentes/accion-panel";
import { ReenviarEnlace } from "@/app/panel/_componentes/reenviar-enlace";
import { fechaHoraPanel } from "@/lib/comprobantes/revision";
import { corregirCorreoAction } from "@/lib/datos/acciones-enlaces-panel";
import type { ResumenAccesos } from "@/lib/datos/pedido-detalle-admin";

/**
 * Accesos del pedido (cuántos enlaces y su último uso), «Reenviar enlace» y
 * «Corregir correo» (solo administradora; la BD lo exige y aquí se oculta).
 */
export function EnlaceYCorreo({
  pedidoId,
  email,
  accesos,
  esAdministradora,
}: {
  pedidoId: string;
  email: string;
  accesos: ResumenAccesos | null;
  esAdministradora: boolean;
}) {
  const id = useId();
  const { pendiente, error, ejecutar, avisar } = useAccionPanel();
  const [abierto, setAbierto] = useState(false);
  const [nuevo, setNuevo] = useState(email);
  const [motivo, setMotivo] = useState("");

  return (
    <div className="space-y-3 border-t border-linea pt-4 text-sm">
      {accesos ? (
        <p className="text-tinta">
          {accesos.total} enlace(s) · {accesos.vigentes} vigente(s) · último uso:{" "}
          {accesos.ultimoUsoEn ? fechaHoraPanel(accesos.ultimoUsoEn) : "nunca"}
        </p>
      ) : (
        <p role="alert" className="text-xs text-rojo">
          No se pudieron leer los enlaces del pedido.
        </p>
      )}
      <ReenviarEnlace pedidoId={pedidoId} />
      {esAdministradora ? (
        abierto ? (
          <div className="space-y-2">
            <div>
              <label htmlFor={`${id}-correo`} className={CLASES.etiqueta}>
                Correo correcto
              </label>
              <input
                id={`${id}-correo`}
                type="email"
                className={CLASES.campo}
                value={nuevo}
                onChange={(e) => setNuevo(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor={`${id}-motivo`} className={CLASES.etiqueta}>
                Motivo de la corrección
              </label>
              <input
                id={`${id}-motivo`}
                className={CLASES.campo}
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
              />
            </div>
            <p className="text-xs text-gris">
              Se invalidan los enlaces anteriores, se avisa al correo anterior y le llega un enlace nuevo al correcto.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={pendiente}
                className={CLASES.primario}
                onClick={() => {
                  if (motivo.trim().length < 5) {
                    avisar("Escribe el motivo (mínimo 5 letras).");
                    return;
                  }
                  ejecutar(() => corregirCorreoAction(pedidoId, nuevo, motivo));
                }}
              >
                Guardar correo
              </button>
              <button type="button" disabled={pendiente} className={CLASES.secundario} onClick={() => setAbierto(false)}>
                Volver
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className={CLASES.secundario} onClick={() => setAbierto(true)}>
            Corregir correo
          </button>
        )
      ) : null}
      <MensajesAccion pendiente={pendiente} error={error} />
    </div>
  );
}
