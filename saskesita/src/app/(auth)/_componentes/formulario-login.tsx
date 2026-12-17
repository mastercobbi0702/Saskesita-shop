"use client";

import { useActionState, useState } from "react";
import { iniciarSesion, type ResultadoAuth } from "@/lib/auth/actions";
import { Captcha, captchaActivo } from "@/components/Captcha";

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
  // Token del captcha (vacío mientras no se resuelve). Solo importa si el
  // captcha está activo; sin site key, `Captcha` no renderiza y el flujo es
  // idéntico al de siempre.
  const [captcha, setCaptcha] = useState("");
  const faltaCaptcha = captchaActivo() && !captcha;

  return (
    <form action={accion} className="flex flex-col gap-4">
      {destino ? <input type="hidden" name="redirect" value={destino} /> : null}

      <label className="flex flex-col gap-1 text-sm text-tinta">
        Correo
        <input
          type="email"
          name="correo"
          // React 19 reinicia el formulario tras la acción: con esto el
          // correo escrito vuelve al campo cuando hay un error (B1 T7).
          defaultValue={estado.correo}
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

      <Captcha onToken={setCaptcha} />

      {estado.error ? (
        <p className="text-sm text-rojo" role="alert">
          {estado.error}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={pendiente || faltaCaptcha}
        className="rounded-sm bg-tinta px-4 py-2.5 text-sm font-medium text-crema transition-colors hover:bg-dorado-osc disabled:opacity-60"
      >
        {pendiente ? "Entrando…" : "Iniciar sesión"}
      </button>
    </form>
  );
}
