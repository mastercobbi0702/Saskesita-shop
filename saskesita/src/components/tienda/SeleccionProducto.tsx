"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import Avisame from "@/components/tienda/Avisame";
import EtiquetaEstado from "@/components/tienda/EtiquetaEstado";
import Mascota from "@/components/tienda/Mascota";
import MascotaTrasCarga from "@/components/tienda/MascotaTrasCarga";
import { useCarrito } from "@/lib/carrito/contexto";
import { AVISO_TOPE_PIEZAS } from "@/lib/carrito/tope";
import { pesos } from "@/lib/formato";
import { anticipoMinimo } from "@/lib/checkout/resumen";
import { TOPE_CANTIDAD_PREVENTA, UMBRAL_STOCK_BAJO } from "@/lib/constantes";
import type { VarianteDetalle } from "@/lib/datos/catalogo";
import { estadoTarjeta } from "@/lib/tienda/estado-tarjeta";
import { TEXTO_ESTADO } from "@/lib/preventas/texto-estado";

/**
 * Bloque interactivo de la ficha de producto: elegir variante (talla/color),
 * cantidad, y agregar al carrito. El precio mostrado se actualiza según la
 * variante elegida. Es un Client Component (estado de selección + carrito).
 */

/** La variante ya está en el carrito con todas las piezas en existencia: no entró ninguna más. */
const AVISO_SIN_MAS_PIEZAS = "Ya tienes en tu carrito todas las piezas disponibles.";

function distintos(valores: (string | null)[]): string[] {
  return [...new Set(valores.filter((v): v is string => !!v))];
}

interface Props {
  slug: string;
  nombre: string;
  /** Foto principal: viaja al carrito (Sección 3 §6). */
  imagen: string | null;
  categoria: string;
  esPreventa: boolean;
  /** Fase 5 (spec preventas §7): «Cupo lleno» o «Preventa cerrada»; null = se puede apartar. */
  bloqueoPreventa?: "cupo_lleno" | "cerrada" | null;
  /** Para «Avísame» de la preventa (el objetivo es el producto, no la variante). */
  productoId: string;
  anticipoPct: number | null;
  anticipoMinimoMonto: number | null;
  fechaEstimada: string | null;
  precioBase: number;
  variantes: VarianteDetalle[];
  /** Bandera pedidoConfiableActivo de la tienda: con ella existe el aviso de privacidad de «Avísame» y, por eso, el formulario (S21). */
  avisoPrivacidadActivo: boolean;
}

export default function SeleccionProducto({
  slug,
  nombre,
  imagen,
  categoria,
  esPreventa,
  bloqueoPreventa = null,
  productoId,
  anticipoPct,
  anticipoMinimoMonto,
  fechaEstimada,
  precioBase,
  variantes,
  avisoPrivacidadActivo,
}: Props) {
  const { agregar } = useCarrito();

  const tallas = useMemo(
    () => distintos(variantes.map((v) => v.talla)),
    [variantes],
  );
  const colores = useMemo(
    () => distintos(variantes.map((v) => v.color)),
    [variantes],
  );

  const [talla, setTalla] = useState<string | null>(
    tallas.length === 1 ? tallas[0] : null,
  );
  const [color, setColor] = useState<string | null>(
    colores.length === 1 ? colores[0] : null,
  );
  const [cantidad, setCantidad] = useState(1);
  const [agregado, setAgregado] = useState(false);
  // B2 T7: no entró todo. El pedido ya llegó a 20 piezas (T&C 3.7) o el
  // carrito ya tiene todas las piezas en existencia de esta variante.
  const [avisoTope, setAvisoTope] = useState<string | null>(null);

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
  const faltaElegir =
    (tallas.length > 0 && !talla) || (colores.length > 0 && !color);
  const agotado = !esPreventa && variante != null && stock <= 0;
  const puedeAgregar =
    !bloqueoPreventa &&
    variante != null && !faltaElegir && (esPreventa || stock > 0);

  // Mismo mínimo que crear_pedido: porcentaje o monto por pieza (§9.1).
  const anticipoMonto = esPreventa
    ? anticipoMinimo({ precio, cantidad, anticipoPct, anticipoMinimoMonto })
    : 0;

  function onAgregar() {
    if (!variante || !puedeAgregar) return;
    const r = agregar(
      {
        varianteId: variante.id,
        slug,
        nombre,
        categoria,
        imagen,
        varianteDesc:
          [variante.talla, variante.color].filter(Boolean).join(" · ") || null,
        precio,
        esPreventa,
        anticipoPct,
        anticipoMinimoMonto,
        fechaEstimada,
        detallesEmpaque: variante.detallesEmpaque,
        stockMax: esPreventa ? TOPE_CANTIDAD_PREVENTA : stock,
      },
      cantidad,
    );
    setAvisoTope(r.topado ? AVISO_TOPE_PIEZAS : r.agregadas === 0 ? AVISO_SIN_MAS_PIEZAS : null);
    // No entró ninguna pieza: solo el aviso, sin «¡Agregado!».
    if (r.agregadas === 0) {
      setAgregado(false);
      return;
    }
    setAgregado(true);
    window.setTimeout(() => setAgregado(false), 3000);
  }

  // Estilo del "chip" de talla/color. El estado activo y el foco se derivan del
  // <input type="radio"> nativo (peer) hermano, no de un booleano de JS:
  // peer-checked: para el seleccionado y peer-focus-visible: para el foco de teclado.
  const chip =
    "min-w-[46px] cursor-pointer rounded-full border border-linea bg-white px-4 py-[9px] text-center text-sm capitalize text-tinta transition-colors hover:border-rosa-palo peer-checked:border-rosa-vivo peer-checked:bg-rosa-suave peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-rosa-vivo";

  return (
    <div>
      {/* Precio */}
      <div className="mb-[6px] mt-[22px] flex items-center gap-3">
        <span className="font-serif text-[32px]">{pesos(precio)}</span>
        {/* Etiqueta con punto (Sección 3 §8): palpita en preventa; fija y verde en existencia. */}
        {esPreventa ? (
          <EtiquetaEstado estado={estadoTarjeta({ preventa: true, fechaEstimada })} />
        ) : !faltaElegir && !agotado ? (
          <EtiquetaEstado estado={{ tipo: "existencia" }} largo />
        ) : null}
      </div>

      <div className="my-[22px] h-px bg-linea" />

      {/* Talla · radios accesibles (WCAG 2.2 AA · SC 2.1.1/4.1.2): <input type="radio">
          nativo oculto (peer sr-only) dentro de un <label>. Da navegación con
          flechas, roving focus y semántica de grupo (fieldset/legend). */}
      {tallas.length > 0 && (
        <fieldset className="mb-[22px] border-0 p-0">
          <legend className="mb-[10px] text-[12.5px] uppercase tracking-[0.14em] text-gris">
            Talla
          </legend>
          <div className="flex flex-wrap gap-[10px]">
            {tallas.map((t) => (
              <label key={t}>
                <input
                  type="radio"
                  name="talla"
                  value={t}
                  checked={talla === t}
                  onChange={() => setTalla(t)}
                  className="peer sr-only"
                />
                <span className={chip}>{t}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {/* Color · radios accesibles, mismo patrón que Talla. */}
      {colores.length > 0 && (
        <fieldset className="mb-[22px] border-0 p-0">
          <legend className="mb-[10px] text-[12.5px] uppercase tracking-[0.14em] text-gris">
            Color
          </legend>
          <div className="flex flex-wrap gap-[10px]">
            {colores.map((c) => (
              <label key={c}>
                <input
                  type="radio"
                  name="color"
                  value={c}
                  checked={color === c}
                  onChange={() => setColor(c)}
                  className="peer sr-only"
                />
                <span className={chip}>{c}</span>
              </label>
            ))}
          </div>
        </fieldset>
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
        ) : stock > 0 && stock <= UMBRAL_STOCK_BAJO ? (
          // Urgencia real: con poco stock lo decimos con texto (no solo color)
          // en el rosa de marca, sin alarmismo. Con stock holgado, tono neutro.
          <b className="text-rosa-osc">
            {stock === 1 ? "¡Última pieza!" : `¡Últimas ${stock} piezas!`}
          </b>
        ) : (
          // verde-osc: AA sobre el fondo rosa de la página (C-040/SC 1.4.3).
          <b className="text-verde-osc">{stock} piezas</b>
        )}
      </div>

      {esPreventa && anticipoMonto > 0 && (
        <div className="my-[6px] text-[13px] text-gris">
          Hoy pagas el anticipo{" "}
          <b className="text-dorado-osc">
            {anticipoPct ? `${anticipoPct}% = ` : "mínimo de "}
            {pesos(anticipoMonto)}
          </b>
          ; el saldo lo liquidas cuando te avisemos su llegada.
        </div>
      )}

      {/* A.5 (RL-13): la deficiencia de la caja consta antes de comprar. */}
      {variante?.detallesEmpaque && (
        <p className="my-[6px] rounded-[10px] border border-linea bg-crema px-3 py-2 text-[13px] text-[#4a463f]">
          <b>Detalles del empaque:</b> {variante.detallesEmpaque}
        </p>
      )}

      {/* Sin piezas (Sección 3 §7): con la tienda encendida el CTA es «Avísame»; apagada, el «Agotado» de
          siempre (S21: no se recogen correos sin aviso de privacidad). Si no, cantidad + agregar. */}
      {bloqueoPreventa && avisoPrivacidadActivo ? (
        <Avisame
          motivo={bloqueoPreventa === "cerrada" ? "preventa_cerrada" : "cupo_lleno"}
          objetivoId={productoId}
          nombre={nombre}
          avisoActivo={avisoPrivacidadActivo}
        />
      ) : agotado && variante ? (
        <div className="mb-[14px] mt-5 flex items-start gap-3">
          {/* «Triste» (Sección 3 §5: agotado): decorativa; reserva su lugar y llega después de cargar (S20). */}
          <span className="relative block h-[72px] w-[72px] shrink-0">
            <MascotaTrasCarga momento="triste" tamano={72} chispas={false} className="inset-0" />
          </span>
          <div className="min-w-0 flex-1">
            {avisoPrivacidadActivo ? (
              <Avisame
                key={variante.id} // cada variante agotada es otro aviso: sin key arrastraría el «¡Listo!» de la anterior
                motivo="agotado"
                objetivoId={variante.id}
                nombre={nombre}
                avisoActivo={avisoPrivacidadActivo}
              />
            ) : (
              <button
                type="button"
                disabled
                className="w-full cursor-not-allowed rounded-full border border-linea bg-white px-6 py-[14px] text-center text-[13.5px] font-semibold uppercase tracking-[0.08em] text-gris opacity-70"
              >
                Agotado
              </button>
            )}
          </div>
        </div>
      ) : (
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
                setCantidad((q) =>
                  esPreventa ? q + 1 : Math.min(stock || 1, q + 1),
                )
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
            className="sk-late flex-1 cursor-pointer rounded-full border border-rosa-vivo bg-rosa-vivo px-6 py-[14px] text-center text-[13.5px] font-semibold uppercase tracking-[0.08em] text-white transition-all duration-200 hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {bloqueoPreventa
              ? TEXTO_ESTADO[bloqueoPreventa]
              : agregado
              ? "✓ ¡Agregado!"
              : faltaElegir
                ? "Elige una opción"
                : esPreventa
                  ? `Apartar con ${pesos(anticipoMonto)}`
                  : "Agregar al carrito"}
          </button>
        </div>
      )}

      {avisoTope && (
        <p role="status" className="mb-2 rounded-[12px] border border-[#E6CDD4] bg-rosa-suave px-4 py-[10px] text-[13.5px] text-tinta">
          {avisoTope}
        </p>
      )}

      {/* Confirmación de agregado. role=status + aria-live para que los
          lectores de pantalla anuncien el éxito de la acción (WCAG 4.1.3). */}
      {agregado && (
        <div
          role="status"
          aria-live="polite"
          className="sk-aviso mb-2 flex items-center justify-between gap-3 rounded-[12px] border border-[#E6CDD4] bg-rosa-suave px-4 py-[10px] text-[13.5px] text-tinta"
        >
          {/* Pieza 9: la mascota emocionada acompaña el aviso; el mensaje va en texto. */}
          <Mascota momento="emocionada" tamano={40} className="h-10 w-10 shrink-0" />
          <span className="flex-1">
            ¡Agregado al carrito! <b className="font-semibold">¡Excelente elección!</b>
          </span>
          <Link
            href="/carrito"
            className="font-semibold text-rosa-vivo underline"
          >
            Ver carrito →
          </Link>
        </div>
      )}
    </div>
  );
}
