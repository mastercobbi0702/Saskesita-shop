"use client";

import { useEffect, useState } from "react";
import Icono from "@/components/ui/Icono";

/**
 * Botón "Compartir" de la ficha de producto. Si el navegador soporta la Web
 * Share API (`navigator.share`, típico en móvil) abre el diálogo nativo con
 * título + URL; si no, el botón copia el enlace al portapapeles (con
 * confirmación accesible) y se muestra además un enlace directo a WhatsApp.
 */
export default function CompartirProducto({
  titulo,
  url,
}: {
  /** Nombre del producto (título del share). */
  titulo: string;
  /** URL absoluta de la ficha (la misma que el canonical). */
  url: string;
}) {
  // `null` = aún no sabemos (SSR y primer render coinciden; decidimos al
  // hidratar para no provocar un desajuste de hidratación).
  const [soportaShare, setSoportaShare] = useState<boolean | null>(null);
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    setSoportaShare(typeof navigator.share === "function");
  }, []);

  // La confirmación "¡Enlace copiado!" desaparece sola tras unos segundos.
  useEffect(() => {
    if (!copiado) return;
    const temporizador = setTimeout(() => setCopiado(false), 2500);
    return () => clearTimeout(temporizador);
  }, [copiado]);

  async function compartir() {
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: titulo, url });
      } catch {
        // El usuario cerró el diálogo nativo: no es un error.
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopiado(true);
    } catch {
      // Sin permiso de portapapeles: queda el enlace de WhatsApp como vía.
    }
  }

  // Mismo lenguaje visual que los botones de la ficha: pastilla con borde
  // `linea` que se dora al pasar el cursor.
  const estiloBoton =
    "inline-flex items-center gap-[6px] rounded-full border border-linea bg-white px-4 py-[9px] text-[12.5px] tracking-[0.06em] text-tinta transition-colors hover:border-dorado hover:text-dorado-osc";

  return (
    <div className="flex flex-wrap items-center gap-[10px]">
      <button
        type="button"
        onClick={compartir}
        className={estiloBoton}
        title={
          soportaShare === false
            ? "Copiar enlace del producto"
            : "Compartir este producto"
        }
      >
        <Icono nombre="enlace" /> Compartir
      </button>

      {/* Sin Web Share API ofrecemos WhatsApp como canal directo. */}
      {soportaShare === false && (
        <a
          href={`https://wa.me/?text=${encodeURIComponent(`${titulo} ${url}`)}`}
          target="_blank"
          rel="noopener noreferrer"
          className={estiloBoton}
        >
          <Icono nombre="mensaje" /> WhatsApp
        </a>
      )}

      {/* Región viva SIEMPRE presente en el DOM: así los lectores de pantalla
          anuncian el mensaje cuando aparece. */}
      <span role="status" aria-live="polite" className="text-[12.5px] text-verde">
        {copiado ? "¡Enlace copiado!" : ""}
      </span>
    </div>
  );
}
