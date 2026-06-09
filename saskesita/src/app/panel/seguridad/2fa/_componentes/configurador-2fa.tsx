"use client";

import { useState } from "react";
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
 * Configurador de verificación en dos pasos (TOTP) para la administradora.
 *
 * Flujo de Supabase MFA:
 *  1. `mfa.enroll({ factorType: 'totp' })` → devuelve `qr_code`, `secret` y `uri`.
 *  2. La usuaria escanea el QR (o teclea el secreto) en su app autenticadora.
 *  3. `mfa.challenge({ factorId })` + `mfa.verify({ factorId, challengeId, code })`
 *     para confirmar que el código de 6 dígitos es válido.
 */
export function Configurador2FA() {
  const supabase = createClient();

  const [paso, setPaso] = useState<Paso>("inicio");
  const [datos, setDatos] = useState<DatosEnrolamiento | null>(null);
  const [codigo, setCodigo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [exito, setExito] = useState(false);
  const [cargando, setCargando] = useState(false);

  /** Paso 1: inicia el enrolamiento TOTP y muestra el QR/secreto. */
  async function iniciarEnrolamiento() {
    setError(null);
    setCargando(true);

    const { data, error } = await supabase.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: `Saskesita TOTP ${Date.now()}`,
    });

    setCargando(false);

    if (error || !data) {
      setError(
        "No se pudo iniciar la verificación en dos pasos. Asegúrate de que MFA esté habilitado en Supabase.",
      );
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

  /** Paso 3: reta y verifica el código de 6 dígitos. */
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
      setError("No se pudo generar el reto. Intenta de nuevo.");
      return;
    }

    const { error: errorVerify } = await supabase.auth.mfa.verify({
      factorId: datos.factorId,
      challengeId: reto.id,
      code: codigo.trim(),
    });

    setCargando(false);

    if (errorVerify) {
      setError("El código no es válido o expiró. Inténtalo otra vez.");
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

  return (
    <div className="rounded-md border border-linea bg-white p-6">
      {paso === "inicio" ? (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-gris">
            Añade una capa extra de seguridad con una app autenticadora (Google
            Authenticator, Authy, 1Password, etc.).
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
            1. Escanea este código QR con tu app autenticadora:
          </p>

          {/* `qr_code` viene como SVG en data URI desde Supabase. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={datos.qrCode}
            alt="Código QR para la verificación en dos pasos"
            className="h-44 w-44 rounded-sm border border-linea bg-white p-2"
          />

          <p className="text-sm text-gris">
            ¿No puedes escanear? Teclea este código en tu app:
          </p>
          <code className="break-all rounded-sm border border-linea bg-crema px-3 py-2 text-xs text-tinta">
            {datos.secret}
          </code>

          <form onSubmit={verificarCodigo} className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-sm text-tinta">
              2. Escribe el código de 6 dígitos que muestra tu app:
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
