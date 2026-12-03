"use client";

import Link, { useLinkStatus } from "next/link";

/**
 * Punto que indica que la navegación del enlace sigue en curso. Su palpitar
 * (2 ciclos, 4 s) vive en globals.css y se detiene solo: un bucle infinito
 * pasaría de 5 s con un arranque en frío (decisión 14).
 */
function Pendiente() {
  const { pending } = useLinkStatus();
  return pending ? (
    <span
      data-pendiente
      aria-hidden
      className="ml-2 inline-block h-2 w-2 rounded-full bg-rosa-vivo align-middle"
    />
  ) : null;
}

/**
 * Enlace de pestaña, filtro, chip, orden o paginación del catálogo (Sección 6
 * §2.2):
 * - sin prefetch, por los cupos de Hobby (§3.8);
 * - sin saltar al inicio (FocoTrasNavegar mueve el foco);
 * - con un punto mientras navega. La regla `[data-lista-filtros]:has([data-pendiente])`
 *   de globals.css bloquea la lista para que un doble toque no pierda la selección.
 */
export default function EnlaceFiltro({
  href,
  className,
  actual,
  etiqueta,
  rel,
  children,
}: {
  href: string;
  className?: string;
  actual?: "page" | "true";
  etiqueta?: string;
  rel?: "prev" | "next";
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      prefetch={false}
      scroll={false}
      className={className}
      aria-current={actual}
      aria-label={etiqueta}
      rel={rel}
    >
      {children}
      <Pendiente />
    </Link>
  );
}
