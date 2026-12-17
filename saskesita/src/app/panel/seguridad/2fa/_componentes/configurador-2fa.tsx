"use client";

import { useState } from "react";
import { mensajeErrorMfa } from "@/lib/auth/mensajes";
import { createClient } from "@/lib/supabase/client";

/*
 * NOTA: Para que este flujo funcione, MFA (TOTP) debe estar HABILITADO en el
 * panel de Supabase → Authentication → Multi-Factor Authentication.
 * Sin eso, `mfa.enroll` devolverá un error.
 */

type Paso = "inicio" | "enrolando" | "verificando";

interface DatosEnrolamiento {
  factorId: string;
  qrCode: string; // SVG en data URI
  secret: string;
  uri: string;
}

/**
 * Configurador de verificación en dos pasos (TOTP) para el personal.
 *
 * Flujo de Supabase MFA:
 *  1. Quita los factores sin verificar de intentos anteriores
 *     (`mfa.listFactors()` → `all` con `status === "unverified"` →
 *     `mfa.unenroll`): si no, cada «Activar» deja uno colgado (F13/1).
 *  2. `mfa.enroll({ factorType: 'totp' })` → devuelve `qr_code`, `secret` y `uri`.
 *  3. La usuaria escanea el QR (o escribe el secreto) en su aplicación de
 *     autenticación.
 *  4. `mfa.challenge({ factorId })` + `mfa.verify({ factorId, challengeId, code })`
 *     para confirmar que el código de 6 dígitos es válido.
 *
 * Con `activa` (ya hay un factor verificado) muestra el estado y no el botón.
 * Los errores pasan por `mensajeErrorMfa`, en español.
 */
export function Configurador2FA({ activa }: { activa: boolean }) {
  const supabase = createClient();

  const [paso, setPaso] = useState<Paso>("inicio");
  const [datos, setDatos] = useState<DatosEnrolamiento | null>(null);
  const [codigo, setCodigo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [exito, setExito] = useState(false);
  const [cargando, setCargando] = useState(false);

  /** Pasos 1 y 2: limpia los intentos sin verificar y da de alta el TOTP. */
  async function iniciarEnrolamiento() {
    setError(null);
    setCargando(true);

    // `data.totp` solo trae los verificados; los pendientes están en `all`.
    const { data: factores, error: errorLista } =
      await supabase.auth.mfa.listFactors();
    if (errorLista || !factores) {
      setCargando(false);
      setError(mensajeErrorMfa(errorLista));
      return;
    }
    for (const f of factores.all.filter((f) => f.status === "unverified")) {
      const { error: errorBaja } = await supabase.auth.mfa.unenroll({
        factorId: f.id,
      });
      if (errorBaja) {
        setCargando(false);
        setError(mensajeErrorMfa(errorBaja));
        return;
      }
    }

    const { data, error } = await supabase.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: `Saskesita TOTP ${Date.now()}`,
    });

    setCargando(false);

    if (error || !data) {
      setError(mensajeErrorMfa(error));
      return;
    }

    setDatos({
      factorId: data.id,
      qrCode: data.totp.qr_code,
      secret: data.totp.secret,
      uri: data.totp.uri,
    });
    setPaso("enrolando");
  }

  /** Paso 4: reta y verifica el código de 6 dígitos. */
  async function verificarCodigo(e: React.FormEvent) {
    e.preventDefault();
    if (!datos) return;

    setError(null);
    setCargando(true);

    const { data: reto, error: errorReto } = await supabase.auth.mfa.challenge({
      factorId: datos.factorId,
    });

    if (errorReto || !reto) {
      setCargando(false);
      setError(mensajeErrorMfa(errorReto));
      return;
    }

    const { error: errorVerify } = await supabase.auth.mfa.verify({
      factorId: datos.factorId,
      challengeId: reto.id,
      code: codigo.trim(),
    });

    setCargando(false);

    if (errorVerify) {
      setError(mensajeErrorMfa(errorVerify));
      return;
    }

    setExito(true);
    setPaso("verificando");
  }

  if (exito) {
    return (
      <div className="rounded-md border border-linea bg-white p-6">
        <p className="text-sm text-tinta">
          ✅ La verificación en dos pasos quedó activada para tu cuenta.
        </p>
      </div>
    );
  }

  if (activa) {
    return (
      <div className="rounded-md border border-linea bg-white p-6">
        <p className="text-sm text-tinta">
          Tu verificación en dos pasos está activa.
        </p>
        <p className="mt-2 text-sm text-gris">
          Cada vez que entres al panel te pediremos el código de tu aplicación
          de autenticación.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-md border border-linea bg-white p-6">
      {paso === "inicio" ? (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-gris">
            Añade una capa extra de seguridad con una aplicación de
            autenticación (Google Authenticator, Authy, 1Password, etc.).
          </p>
          <button
            type="button"
            onClick={iniciarEnrolamiento}
            disabled={cargando}
            className="self-start rounded-sm bg-tinta px-4 py-2.5 text-sm font-medium text-crema transition-colors hover:bg-dorado-osc disabled:opacity-60"
          >
            {cargando ? "Generando…" : "Activar verificación en dos pasos"}
          </button>
        </div>
      ) : null}

      {paso === "enrolando" && datos ? (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-tinta">
            1. Escanea este código QR con tu aplicación de autenticación:
          </p>

          {/* `qr_code` viene como SVG en data URI desde Supabase. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={datos.qrCode}
            alt="Código QR para la verificación en dos pasos"
            className="h-44 w-44 rounded-sm border border-linea bg-white p-2"
          />

          <p className="text-sm text-gris">
            ¿No puedes escanear? Escribe este código en tu aplicación:
          </p>
          <code className="break-all rounded-sm border border-linea bg-crema px-3 py-2 text-xs text-tinta">
            {datos.secret}
          </code>

          <form onSubmit={verificarCodigo} className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-sm text-tinta">
              2. Escribe el código de 6 dígitos que muestra tu aplicación:
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                value={codigo}
                onChange={(e) => setCodigo(e.target.value)}
                required
                className="w-40 rounded-sm border border-linea bg-white px-3 py-2.5 text-center text-lg tracking-widest text-tinta outline-none focus:border-dorado"
                placeholder="000000"
              />
            </label>

            {error ? (
              <p className="text-sm text-rojo" role="alert">
                {error}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={cargando}
              className="self-start rounded-sm bg-tinta px-4 py-2.5 text-sm font-medium text-crema transition-colors hover:bg-dorado-osc disabled:opacity-60"
            >
              {cargando ? "Verificando…" : "Verificar y activar"}
            </button>
          </form>
        </div>
      ) : null}

      {paso === "inicio" && error ? (
        <p className="mt-4 text-sm text-rojo" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
