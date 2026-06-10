"use client";

import { useActionState } from "react";
import { actualizarContrasena, type ResultadoAuth } from "@/lib/auth/actions";

const estadoInicial: ResultadoAuth = {};

/**
 * Formulario para definir la nueva contraseña tras abrir el enlace del correo.
 * Usa `useActionState` (React 19) sobre la Server Action `actualizarContrasena`.
 */
export function FormularioRestablecer() {
  const [estado, accion, pendiente] = useActionState(
    actualizarContrasena,
    estadoInicial,
  );

  return (
    <form action={accion} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1 text-sm text-tinta">
        Contraseña
        <input
          type="password"
          name="contrasena"
          required
          minLength={8}
          autoComplete="new-password"
          className="rounded-sm border border-linea bg-white px-3 py-2.5 text-sm text-tinta outline-none transition-colors focus:border-dorado"
          placeholder="Al menos 8 caracteres"
        />
      </label>

      <label className="flex flex-col gap-1 text-sm text-tinta">
        Confirmar contraseña
        <input
          type="password"
          name="confirmar"
          required
          minLength={8}
          autoComplete="new-password"
          className="rounded-sm border border-linea bg-white px-3 py-2.5 text-sm text-tinta outline-none transition-colors focus:border-dorado"
          placeholder="Repite la contraseña"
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
        {pendiente ? "Guardando…" : "Guardar contraseña"}
      </button>
    </form>
  );
}
