"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Items de navegación del área de cuenta. */
const ITEMS: { href: string; icono: string; texto: string }[] = [
  { href: "/cuenta", icono: "📦", texto: "Mis pedidos" },
  { href: "/cuenta/preventas", icono: "⏳", texto: "Mis preventas y saldo" },
  { href: "/cuenta/puntos", icono: "⭐", texto: "Mis puntos" },
  { href: "/cuenta/datos", icono: "👤", texto: "Mis datos" },
];

/**
 * Navegación del sidebar de la cuenta, con resaltado del item activo
 * según la ruta actual (`usePathname`).
 */
export function NavLateral() {
  const pathname = usePathname();

  return (
    <nav className="py-3">
      {ITEMS.map((item) => {
        // El item de "Mis pedidos" (/cuenta) solo se activa en la ruta exacta.
        const activo =
          item.href === "/cuenta"
            ? pathname === "/cuenta"
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={activo ? "page" : undefined}
            className={`flex items-center gap-[11px] border-l-[3px] px-6 py-[13px] text-sm transition-colors ${
              activo
                ? "border-dorado bg-rosa-suave font-medium text-tinta"
                : "border-transparent text-[#4a463f] hover:bg-crema"
            }`}
          >
            <span className="text-base" aria-hidden>
              {item.icono}
            </span>
            {item.texto}
          </Link>
        );
      })}
    </nav>
  );
}
