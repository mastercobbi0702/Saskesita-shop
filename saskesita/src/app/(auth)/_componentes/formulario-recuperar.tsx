"use client";

import { useActionState } from "react";
import { solicitarRecuperacion, type ResultadoAuth } from "@/lib/auth/actions";

const estadoInicial: ResultadoAuth = {};

/**
 * Formulario para pedir el enlace de recuperación de contraseña.
 * Usa `useActionState` (React 19) sobre la Server Action `solicitarRecuperacion`.
 */
export function FormularioRecuperar() {
  const [estado, accion, pendiente] = useActionState(
    solicitarRecuperacion,
    estadoInicial,
  );

  return (
    <form action={accion} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1 text-sm text-tinta">
        Correo
        <input
          type="email"
          name="correo"
          required
          autoComplete="email"
          className="rounded-sm border border-linea bg-white px-3 py-2.5 text-sm text-tinta outline-none transition-colors focus:border-dorado"
          placeholder="tucorreo@ejemplo.com"
        />
      </label>

      {estado.error ? (
        <p className="text-sm text-rojo" role="alert">
          {estado.error}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={pendiente}
        className="rounded-sm bg-tinta px-4 py-2.5 text-sm font-medium text-crema transition-colors hover:bg-dorado-osc disabled:opacity-60"
      >
        {pendiente ? "Enviando…" : "Enviar enlace"}
      </button>
    </form>
  );
}
