"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Script from "next/script";

/**
 * Envoltura del widget CAPTCHA de Cloudflare Turnstile, integrada con
 * Supabase Auth (la verificación del token ocurre del lado de Supabase con el
 * secreto configurado en su panel; la app solo necesita la *site key* pública).
 *
 * APAGADO POR DEFECTO: si `NEXT_PUBLIC_TURNSTILE_SITE_KEY` está vacía o ausente,
 * el componente es un no-op (no renderiza nada ni carga script) y los
 * formularios se comportan exactamente igual que hoy. Esto mantiene verdes las
 * pruebas E2E, que corren sin esa variable.
 *
 * El token resuelto se publica de dos formas, para encajar con cualquier patrón
 * de envío de los formularios:
 *  - como `<input type="hidden" name="captchaToken">`, útil cuando el formulario
 *    usa `<form action={...}>` (Server Action) y lee `FormData`;
 *  - mediante el callback `onToken`, útil para deshabilitar el botón o guardarlo
 *    en estado del cliente.
 */

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";

/**
 * Indica si el captcha está activo (hay site key configurada). Los formularios
 * lo usan para decidir si exigir token antes de permitir el envío.
 */
export function captchaActivo(): boolean {
  return !!process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
}

// Tipado mínimo de la API global que inyecta el script de Turnstile.
interface TurnstileAPI {
  render: (
    contenedor: HTMLElement,
    opciones: {
      sitekey: string;
      callback: (token: string) => void;
      "expired-callback"?: () => void;
      "error-callback"?: () => void;
      "timeout-callback"?: () => void;
    },
  ) => string;
  remove: (widgetId: string) => void;
  reset: (widgetId?: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileAPI;
  }
}

interface CaptchaProps {
  /** Se invoca con el token al resolverse y con "" al expirar/fallar/limpiarse. */
  onToken?: (token: string) => void;
  /** Nombre del input oculto que recibe el token (por defecto "captchaToken"). */
  name?: string;
}

export function Captcha({ onToken, name = "captchaToken" }: CaptchaProps) {
  const contenedorRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const [cargado, setCargado] = useState(false);
  const [token, setToken] = useState("");

  // Mantenemos `onToken` en una ref para no recrear el widget cuando cambie la
  // identidad del callback entre renders del formulario padre.
  const onTokenRef = useRef(onToken);
  useEffect(() => {
    onTokenRef.current = onToken;
  }, [onToken]);

  const publicar = useCallback((valor: string) => {
    setToken(valor);
    onTokenRef.current?.(valor);
  }, []);

  // Renderiza el widget una vez que el script está disponible y hay contenedor.
  useEffect(() => {
    if (!SITE_KEY) return; // no-op sin site key
    if (!cargado) return;
    const contenedor = contenedorRef.current;
    if (!contenedor) return;
    if (!window.turnstile) return;
    if (widgetIdRef.current) return; // ya renderizado

    widgetIdRef.current = window.turnstile.render(contenedor, {
      sitekey: SITE_KEY,
      callback: (t) => publicar(t),
      "expired-callback": () => publicar(""),
      "error-callback": () => publicar(""),
      "timeout-callback": () => publicar(""),
    });

    return () => {
      // Limpieza al desmontar para no dejar widgets huérfanos en navegaciones.
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
      }
      widgetIdRef.current = null;
    };
  }, [cargado, publicar]);

  // Sin site key: no-op total (ni script, ni widget, ni input oculto).
  if (!SITE_KEY) return null;

  return (
    <div className="flex flex-col gap-1">
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js"
        strategy="afterInteractive"
        onLoad={() => setCargado(true)}
        onReady={() => setCargado(true)}
      />
      {/* El widget de Cloudflare se monta dentro de este contenedor. */}
      <div ref={contenedorRef} />
      {/* Token disponible para formularios con `<form action>` (Server Action). */}
      <input type="hidden" name={name} value={token} />
    </div>
  );
}

export default Captcha;
