"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useCarrito } from "@/lib/carrito/contexto";
import { pesos } from "@/lib/formato";
import type { VarianteDetalle } from "@/lib/datos/catalogo";

/**
 * Bloque interactivo de la ficha de producto: elegir variante (talla/color),
 * cantidad, y agregar al carrito. El precio mostrado se actualiza según la
 * variante elegida. Es un Client Component (estado de selección + carrito).
 */

function distintos(valores: (string | null)[]): string[] {
  return [...new Set(valores.filter((v): v is string => !!v))];
}

interface Props {
  slug: string;
  nombre: string;
  emoji: string;
  categoria: string;
  esPreventa: boolean;
  anticipoPct: number | null;
  precioBase: number;
  variantes: VarianteDetalle[];
}

export default function SeleccionProducto({
  slug,
  nombre,
  emoji,
  categoria,
  esPreventa,
  anticipoPct,
  precioBase,
  variantes,
}: Props) {
  const { agregar } = useCarrito();

  const tallas = useMemo(() => distintos(variantes.map((v) => v.talla)), [variantes]);
  const colores = useMemo(() => distintos(variantes.map((v) => v.color)), [variantes]);

  const [talla, setTalla] = useState<string | null>(tallas.length === 1 ? tallas[0] : null);
  const [color, setColor] = useState<string | null>(colores.length === 1 ? colores[0] : null);
  const [cantidad, setCantidad] = useState(1);
  const [agregado, setAgregado] = useState(false);

  const variante = useMemo(
    () =>
      variantes.find(
        (v) =>
          (tallas.length === 0 || v.talla === talla) &&
          (colores.length === 0 || v.color === color),
      ) ?? null,
    [variantes, tallas.length, colores.length, talla, color],
  );

  const precioMin = variantes.length
    ? Math.min(...variantes.map((v) => v.precio))
    : precioBase;
  const precio = variante?.precio ?? precioMin;
  const stock = variante?.stock ?? 0;
  const faltaElegir = (tallas.length > 0 && !talla) || (colores.length > 0 && !color);
  const agotado = !esPreventa && variante != null && stock <= 0;
  const puedeAgregar = variante != null && !faltaElegir && (esPreventa || stock > 0);

  const anticipoMonto =
    esPreventa && anticipoPct ? (precio * anticipoPct) / 100 : 0;

  function onAgregar() {
    if (!variante || !puedeAgregar) return;
    agregar(
      {
        varianteId: variante.id,
        slug,
        nombre,
        categoria,
        emoji,
        varianteDesc:
          [variante.talla, variante.color].filter(Boolean).join(" · ") || null,
        precio,
        esPreventa,
        anticipoPct,
        stockMax: esPreventa ? 99 : stock,
      },
      cantidad,
    );
    setAgregado(true);
    window.setTimeout(() => setAgregado(false), 3000);
  }

  const chip = (activo: boolean) =>
    `min-w-[46px] rounded-full border px-4 py-[9px] text-center text-sm capitalize transition-colors ${
      activo
        ? "border-rosa-vivo bg-rosa-suave text-tinta"
        : "border-linea bg-white text-tinta hover:border-rosa-palo"
    }`;

  return (
    <div>
      {/* Precio */}
      <div className="mb-[6px] mt-[22px] flex items-center gap-3">
        <span className="font-serif text-[32px]">{pesos(precio)}</span>
        {esPreventa && (
          <span className="rounded-full bg-rosa-vivo px-3 py-1 text-[11px] uppercase tracking-[0.1em] text-white">
            Preventa
          </span>
        )}
      </div>

      <div className="my-[22px] h-px bg-linea" />

      {/* Talla */}
      {tallas.length > 0 && (
        <div className="mb-[22px]">
          <div className="mb-[10px] text-[12.5px] uppercase tracking-[0.14em] text-gris">
            Talla
          </div>
          <div role="radiogroup" aria-label="Talla" className="flex flex-wrap gap-[10px]">
            {tallas.map((t) => (
              <button
                key={t}
                type="button"
                role="radio"
                aria-checked={talla === t}
                onClick={() => setTalla(t)}
                className={chip(talla === t)}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Color */}
      {colores.length > 0 && (
        <div className="mb-[22px]">
          <div className="mb-[10px] text-[12.5px] uppercase tracking-[0.14em] text-gris">
            Color
          </div>
          <div role="radiogroup" aria-label="Color" className="flex flex-wrap gap-[10px]">
            {colores.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={color === c}
                onClick={() => setColor(c)}
                className={chip(color === c)}
              >
                {c}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Disponibilidad */}
      <div className="mb-[6px] text-[13.5px] text-gris">
        Disponibilidad:{" "}
        {faltaElegir ? (
          <b className="text-gris">Elige una opción</b>
        ) : agotado ? (
          <b className="text-rojo">Agotado</b>
        ) : esPreventa ? (
          <b className="text-dorado-osc">En preventa</b>
        ) : (
          <b className="text-verde">{stock} piezas</b>
        )}
      </div>

      {esPreventa && anticipoPct && (
        <div className="my-[6px] text-[13px] text-gris">
          Hoy pagas el anticipo{" "}
          <b className="text-dorado-osc">
            {anticipoPct}% = {pesos(anticipoMonto)}
          </b>
          ; el saldo lo liquidas cuando te avisemos su llegada.
        </div>
      )}

      {/* Cantidad + Agregar */}
      <div className="mb-[14px] mt-5 flex flex-wrap items-center gap-[14px]">
        <div className="inline-flex items-center rounded-full border border-linea bg-white">
          <button
            type="button"
            onClick={() => setCantidad((q) => Math.max(1, q - 1))}
            className="h-[44px] w-[42px] text-[18px] text-tinta disabled:opacity-40"
            disabled={cantidad <= 1}
            aria-label="Quitar una unidad"
          >
            −
          </button>
          <span className="w-[34px] text-center text-sm">{cantidad}</span>
          <button
            type="button"
            onClick={() =>
              setCantidad((q) => (esPreventa ? q + 1 : Math.min(stock || 1, q + 1)))
            }
            className="h-[44px] w-[42px] text-[18px] text-tinta disabled:opacity-40"
            disabled={!esPreventa && cantidad >= (stock || 1)}
            aria-label="Agregar una unidad"
          >
            +
          </button>
        </div>

        <button
          type="button"
          onClick={onAgregar}
          disabled={!puedeAgregar}
          className="flex-1 cursor-pointer rounded-full border border-rosa-vivo bg-rosa-vivo px-6 py-[14px] text-center text-[13.5px] font-semibold uppercase tracking-[0.08em] text-white transition-all duration-200 hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {agotado
            ? "Agotado"
            : faltaElegir
              ? "Elige una opción"
              : esPreventa
                ? "Reservar con anticipo"
                : "Agregar al carrito"}
        </button>
      </div>

      {/* Confirmación de agregado */}
      {agregado && (
        <div className="mb-2 flex items-center justify-between gap-3 rounded-[12px] border border-[#E6CDD4] bg-rosa-suave px-4 py-[10px] text-[13.5px] text-tinta">
          <span>¡Agregado al carrito! 🎀</span>
          <Link href="/carrito" className="font-semibold text-rosa-vivo underline">
            Ver carrito →
          </Link>
        </div>
      )}
    </div>
  );
}
