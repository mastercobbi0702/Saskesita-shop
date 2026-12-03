"use client";

import Link from "next/link";
import { useState } from "react";
import Icono from "@/components/ui/Icono";
import { useCarrito } from "@/lib/carrito/contexto";

/**
 * Bolsa del encabezado con globo de conteo. El globo solo aparece tras leer
 * localStorage (`cargado`), para que el render del servidor y el del cliente
 * coincidan. Brinca cuando el conteo SUBE (Sección 3 §3, pieza 9), no al cargar.
 */
export default function IconoCarrito() {
  const { conteo, cargado } = useCarrito();
  // Estado derivado del render anterior (patrón de React), sin efectos.
  const [visto, setVisto] = useState<number | null>(null);
  const [brinco, setBrinco] = useState(0);
  if (cargado && visto !== conteo) {
    if (visto !== null && conteo > visto) setBrinco(brinco + 1);
    setVisto(conteo);
  }

  return (
    <Link
      href="/carrito"
      title="Carrito"
      aria-label={conteo > 0 ? `Carrito (${conteo})` : "Carrito"}
      className="relative inline-flex min-h-6 min-w-6 items-center justify-center transition-colors hover:text-dorado"
    >
      <Icono nombre="bolsa" />
      {cargado && conteo > 0 && (
        <span
          key={brinco}
          className={`${brinco > 0 ? "sk-brinca " : ""}absolute -right-2 -top-2 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-rosa-vivo px-1 text-[10px] font-bold leading-none text-white`}
        >
          {conteo}
        </span>
      )}
    </Link>
  );
}
