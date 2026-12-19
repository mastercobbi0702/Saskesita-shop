"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { cerrarSesion } from "@/lib/auth/actions";
import { mensajeErrorMfa } from "@/lib/auth/mensajes";
import { createClient } from "@/lib/supabase/client";

/**
 * Formulario del reto de segundo factor (TOTP).
 *
 * Usa el cliente de navegador de Supabase:
 *  1. Obtiene el factor TOTP verificado con `mfa.listFactors()`.
 *  2. Crea un reto con `mfa.challenge({ factorId })`.
 *  3. Verifica el código de 6 dígitos con `mfa.verify(...)`.
 *
 * Los errores de Supabase llegan en inglés: se muestran con `mensajeErrorMfa`.
 * En éxito reemplaza la dirección por el `destino` (ya revisado en el servidor
 * con `rutaInternaSegura`) y llama a `router.refresh()` para que el proxy
 * vuelva a leer las cookies, que ya reflejan el nivel `aal2`.
 *
 * «Cerrar sesión» sirve a quien no tiene el código a la mano.
 */
export function FormularioVerificar2FA({ destino }: { destino: string }) {
  const router = useRouter();
  const [codigo, setCodigo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, setPendiente] = useState(false);

  async function manejarEnvio(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setError(null);
    setPendiente(true);

    const supabase = createClient();

    try {
      // 1. Tomamos el primer factor TOTP verificado.
      const { data: factores, error: errorFactores } =
        await supabase.auth.mfa.listFactors();

      if (errorFactores) {
        setError(mensajeErrorMfa(errorFactores));
        setPendiente(false);
        return;
      }

      const factorTotp = factores?.totp?.[0];
      if (!factorTotp) {
        setError(
          "No encontramos la verificación en dos pasos en tu cuenta. Cierra la sesión y vuelve a entrar.",
        );
        setPendiente(false);
        return;
      }

      // 2. Creamos el reto para ese factor.
      const { data: reto, error: errorReto } =
        await supabase.auth.mfa.challenge({ factorId: factorTotp.id });

      if (errorReto || !reto) {
        setError(mensajeErrorMfa(errorReto));
        setPendiente(false);
        return;
      }

      // 3. Verificamos el código introducido por la persona usuaria.
      const { error: errorVerify } = await supabase.auth.mfa.verify({
        factorId: factorTotp.id,
        challengeId: reto.id,
        code: codigo,
      });

      if (errorVerify) {
        setError(mensajeErrorMfa(errorVerify));
        setPendiente(false);
        return;
      }

      // Éxito: reemplazamos la dirección por el destino y refrescamos para que
      // el proxy vea las cookies con el nivel aal2 ya alcanzado.
      router.replace(destino);
      router.refresh();
    } catch {
      // Falla de red u otra excepción: mensaje genérico en español.
      setError(mensajeErrorMfa(null));
      setPendiente(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={manejarEnvio} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1 text-sm text-tinta">
          Código de verificación
          <input
            type="text"
            name="codigo"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]*"
            maxLength={6}
            required
            value={codigo}
            onChange={(evento) =>
              setCodigo(evento.target.value.replace(/\D/g, ""))
            }
            className="rounded-sm border border-linea bg-white px-3 py-2.5 text-sm text-tinta outline-none transition-colors focus:border-dorado"
            placeholder="123456"
            autoFocus
          />
        </label>

        {error ? (
          <p className="text-sm text-rojo" role="alert">
            {error}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={pendiente || codigo.length < 6}
          className="rounded-sm bg-tinta px-4 py-2.5 text-sm font-medium text-crema transition-colors hover:bg-dorado-osc disabled:opacity-60"
        >
          {pendiente ? "Verificando…" : "Verificar"}
        </button>
      </form>

      <form action={cerrarSesion} className="text-center">
        <p className="mb-2 text-sm text-gris">
          ¿No tienes el código a la mano?
        </p>
        <button
          type="submit"
          className="rounded-sm border border-linea bg-white px-4 py-2 text-sm text-tinta transition-colors hover:border-dorado"
        >
          Cerrar sesión
        </button>
      </form>
    </div>
  );
}
