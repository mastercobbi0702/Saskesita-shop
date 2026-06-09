"use client";

import { useActionState } from "react";
import { iniciarSesion, type ResultadoAuth } from "@/lib/auth/actions";

const estadoInicial: ResultadoAuth = {};

/**
 * Formulario de correo + contraseña para iniciar sesión.
 * Usa `useActionState` (React 19) sobre la Server Action `iniciarSesion`.
 */
export function FormularioLogin({ destino }: { destino?: string }) {
  const [estado, accion, pendiente] = useActionState(
    iniciarSesion,
    estadoInicial,
  );

  return (
    <form action={accion} className="flex flex-col gap-4">
      {destino ? (
        <input type="hidden" name="redirect" value={destino} />
      ) : null}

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

      <label className="flex flex-col gap-1 text-sm text-tinta">
        Contraseña
        <input
          type="password"
          name="contrasena"
          required
          autoComplete="current-password"
          className="rounded-sm border border-linea bg-white px-3 py-2.5 text-sm text-tinta outline-none transition-colors focus:border-dorado"
          placeholder="••••••••"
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
        {pendiente ? "Entrando…" : "Iniciar sesión"}
      </button>
    </form>
  );
}
