"use client";

import Link from "next/link";
import type { ReactNode } from "react";

/** Errores por casilla (docs/legal §4.4: el mensaje va junto al campo). */
export type ErroresCasillas = Partial<Record<"terminos" | "pena" | "privacidad", string>>;

function Casilla({
  id,
  marcada,
  onCambio,
  error,
  children,
}: {
  id: string;
  marcada: boolean;
  onCambio: (v: boolean) => void;
  error?: string;
  children: ReactNode;
}) {
  const idError = `${id}-error`;
  return (
    <div className="mt-3">
      <label htmlFor={id} className="flex cursor-pointer items-start gap-2 text-[12.5px] leading-relaxed text-[#4a463f]">
        <input
          id={id}
          type="checkbox"
          checked={marcada}
          onChange={(e) => onCambio(e.target.checked)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? idError : undefined}
          className="mt-[3px] h-4 w-4 flex-shrink-0 accent-rosa-vivo"
        />
        <span>{children}</span>
      </label>
      {error && (
        <p id={idError} className="ml-6 mt-1 text-[12px] text-rojo">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * Casillas de aceptación (A.3 «Aceptación expresa» y COH-24; docs/legal §4.4):
 * nacen sin marcar; Términos y privacidad van separadas; la de la pena solo
 * aparece si queda saldo por pagar en una preventa.
 */
export function CasillasLegales({
  aceptaTerminos,
  onTerminos,
  aceptaPena,
  onPena,
  aceptaPrivacidad,
  onPrivacidad,
  pidePena,
  textoPena,
  errores,
  avisoPrivacidad,
}: {
  aceptaTerminos: boolean;
  onTerminos: (v: boolean) => void;
  aceptaPena: boolean;
  onPena: (v: boolean) => void;
  aceptaPrivacidad: boolean;
  onPrivacidad: (v: boolean) => void;
  pidePena: boolean;
  textoPena: string;
  errores: ErroresCasillas;
  avisoPrivacidad: ReactNode;
}) {
  const enlace = "text-rosa-osc underline hover:text-tinta";
  return (
    <fieldset className="mt-4 border-0 p-0">
      <legend className="sr-only">Aceptación de las condiciones de compra</legend>
      <Casilla id="acepta-terminos" marcada={aceptaTerminos} onCambio={onTerminos} error={errores.terminos}>
        Leí y acepto los{" "}
        <Link href="/legal/terminos" target="_blank" className={enlace}>
          Términos y condiciones
        </Link>{" "}
        y la{" "}
        <Link href="/legal/devoluciones" target="_blank" className={enlace}>
          Política de cancelaciones, devoluciones y reembolsos
        </Link>
        .
      </Casilla>
      {pidePena && (
        <Casilla id="acepta-pena" marcada={aceptaPena} onCambio={onPena} error={errores.pena}>
          {textoPena}
        </Casilla>
      )}
      <Casilla id="acepta-privacidad" marcada={aceptaPrivacidad} onCambio={onPrivacidad} error={errores.privacidad}>
        Leí el{" "}
        <Link href="/legal/aviso-privacidad" target="_blank" className={enlace}>
          Aviso de privacidad
        </Link>
        .
      </Casilla>
      <div className="mt-3 text-[12px] text-gris">{avisoPrivacidad}</div>
      <p className="mt-2 text-[12px] text-gris">Conexión cifrada. Tus comprobantes solo los ve la tienda.</p>
    </fieldset>
  );
}
