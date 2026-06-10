"use client";

import { useActionState, useState } from "react";
import { registrarse, type ResultadoAuth } from "@/lib/auth/actions";
import { Captcha, captchaActivo } from "@/components/Captcha";

const estadoInicial: ResultadoAuth = {};

/**
 * Formulario de registro de cliente (nombre + correo + contraseña).
 * Usa `useActionState` (React 19) sobre la Server Action `registrarse`.
 */
export function FormularioRegistro() {
  const [estado, accion, pendiente] = useActionState(
    registrarse,
    estadoInicial,
  );
  // Token del captcha (vacío mientras no se resuelve). Solo importa si el
  // captcha está activo; sin site key, `Captcha` no renderiza y el flujo es
  // idéntico al de siempre.
  const [captcha, setCaptcha] = useState("");
  const faltaCaptcha = captchaActivo() && !captcha;

  return (
    <form action={accion} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1 text-sm text-tinta">
        Nombre
        <input
          type="text"
          name="nombre"
          autoComplete="name"
          className="rounded-sm border border-linea bg-white px-3 py-2.5 text-sm text-tinta outline-none transition-colors focus:border-dorado"
          placeholder="Tu nombre"
        />
      </label>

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
          minLength={8}
          autoComplete="new-password"
          className="rounded-sm border border-linea bg-white px-3 py-2.5 text-sm text-tinta outline-none transition-colors focus:border-dorado"
          placeholder="Al menos 8 caracteres"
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
        {pendiente ? "Creando cuenta…" : "Crear cuenta"}
      </button>
    </form>
  );
}
