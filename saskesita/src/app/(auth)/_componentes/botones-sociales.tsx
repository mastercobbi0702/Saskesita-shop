"use client";

import { useTransition } from "react";
import { iniciarSesionSocial } from "@/lib/auth/actions";

/**
 * Botón "Continuar con Google" con el logo oficial de marca. Dispara
 * `iniciarSesionSocial`, que redirige al proveedor (OAuth) y vuelve por
 * `/auth/callback`. Requiere el proveedor Google habilitado en Supabase →
 * Authentication → Providers.
 *
 * Por decisión de producto el login social es SOLO con Google (Facebook se
 * descartó); si algún día se suma otro proveedor, este componente vuelve a
 * ser una fila de botones.
 *
 * Estilo Dirección C, inspirado en la maqueta `checkout.html` (sección
 * "Tus datos"): fondo blanco, borde fino color línea, esquinas casi rectas y
 * borde dorado al pasar el cursor.
 */
export function BotonesSociales({ destino }: { destino?: string }) {
  const [pendiente, startTransition] = useTransition();

  const continuar = () => {
    startTransition(async () => {
      // La Server Action redirige al proveedor; si falla, devuelve un error.
      await iniciarSesionSocial("google", destino);
    });
  };

  return (
    <button
      type="button"
      disabled={pendiente}
      onClick={continuar}
      className="flex w-full items-center justify-center gap-2 rounded-sm border border-linea bg-white px-3 py-2.5 text-center text-sm text-tinta transition-colors hover:border-dorado disabled:opacity-60"
      aria-label="Continuar con Google"
    >
      <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" aria-hidden>
        <path
          fill="#4285F4"
          d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
        />
        <path
          fill="#34A853"
          d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
        />
        <path
          fill="#FBBC05"
          d="M5.84 14.1c-.22-.66-.35-1.36-.35-2.1s.13-1.44.35-2.1V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l3.66-2.84z"
        />
        <path
          fill="#EA4335"
          d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38z"
        />
      </svg>
      Continuar con Google
    </button>
  );
}
