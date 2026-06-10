"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";

/**
 * Formulario del reto de segundo factor (TOTP).
 *
 * Usa el cliente de navegador de Supabase:
 *  1. Obtiene el factor TOTP verificado con `mfa.listFactors()`.
 *  2. Crea un reto con `mfa.challenge({ factorId })`.
 *  3. Verifica el código de 6 dígitos con `mfa.verify(...)`.
 *
 * En éxito navega al `destino` (por defecto `/panel`) y llama a
 * `router.refresh()` para que el middleware vuelva a leer las cookies, que ya
 * reflejan el nivel `aal2`.
 */
export function FormularioVerificar2FA({ destino }: { destino?: string }) {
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
        throw new Error(errorFactores.message);
      }

      const factorTotp = factores?.totp?.[0];
      if (!factorTotp) {
        throw new Error(
          "No encontramos un segundo factor configurado en tu cuenta.",
        );
      }

      // 2. Creamos el reto para ese factor.
      const { data: reto, error: errorReto } =
        await supabase.auth.mfa.challenge({ factorId: factorTotp.id });

      if (errorReto || !reto) {
        throw new Error(
          errorReto?.message ?? "No pudimos iniciar la verificación.",
        );
      }

      // 3. Verificamos el código introducido por la persona usuaria.
      const { error: errorVerify } = await supabase.auth.mfa.verify({
        factorId: factorTotp.id,
        challengeId: reto.id,
        code: codigo,
      });

      if (errorVerify) {
        throw new Error(errorVerify.message);
      }

      // Éxito: navegamos al destino y refrescamos para que el middleware vea
      // las cookies con el nivel aal2 ya alcanzado.
      router.push(destino || "/panel");
      router.refresh();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "No pudimos verificar el código. Inténtalo de nuevo.",
      );
      setPendiente(false);
    }
  }

  return (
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
  );
}
