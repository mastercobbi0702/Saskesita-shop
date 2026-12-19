"use client";

import Link from "next/link";
import Image from "next/image";
import { useCarrito } from "@/lib/carrito/contexto";
import { useRefrescoCarrito } from "@/lib/carrito/usar-refresco";
import { pesos } from "@/lib/formato";
import { anticipoMinimo } from "@/lib/checkout/resumen";
import { llegadaEstimada } from "@/lib/checkout/entrega";
import { avisoMixto } from "@/lib/legales/textos-checkout";
import MascotaTrasCarga from "@/components/tienda/MascotaTrasCarga";
import Boton from "@/components/ui/Boton";
import FotoEnCamino from "@/components/tienda/FotoEnCamino";
import Icono from "@/components/ui/Icono";

/**
 * Contenido interactivo del carrito: renglones con control de cantidad,
 * quitar, y resumen con anticipo de preventa. Lee el estado del contexto.
 *
 * El umbral de envío gratis llega como prop desde la página (Server Component)
 * para no duplicar la lectura de configuración en el cliente.
 */
export default function ContenidoCarrito({
  umbralEnvioGratis,
  pedidoConfiableActivo,
}: {
  umbralEnvioGratis: number;
  pedidoConfiableActivo: boolean;
}) {
  const {
    articulos,
    cargado,
    conteo,
    subtotal,
    anticipoHoy,
    saldoPosterior,
    cambiarCantidad,
    quitar,
    avisoTope,
  } = useCarrito();
  // B2 T7 (A/H1): el carrito guardado se pone al día con la BD al abrirlo.
  const { avisos } = useRefrescoCarrito();
  const mensajes = avisoTope ? [...avisos, avisoTope] : avisos;
  // Región viva (WCAG 4.1.3): precio, stock o tope cambian sin que la clienta lo pida.
  // El role va en un <div> que envuelve la lista: en el <ul> le quitaría su rol de lista (WCAG 1.3.1).
  const avisosCarrito = mensajes.length > 0 && (
    <div
      role="status"
      className="mb-5 rounded-[12px] border border-[#E6CDD4] bg-rosa-suave px-4 py-3 text-left text-[13.5px] text-[#5a4750]"
    >
      <ul className="space-y-1">
        {mensajes.map((m, i) => (
          <li key={i}>{m}</li>
        ))}
      </ul>
    </div>
  );

  // Mientras se lee localStorage, evita parpadeo de "carrito vacío".
  if (!cargado) {
    return (
      <div className="py-24 text-center text-gris">Cargando tu carrito…</div>
    );
  }

  if (articulos.length === 0) {
    return (
      <div className="mx-auto max-w-[520px] py-20 text-center">
        {avisosCarrito}
        <span className="relative mx-auto block h-[120px] w-[120px]">
          <MascotaTrasCarga momento="se_asoma" tamano={120} chispas={false} className="inset-0" />
        </span>
        <h2 className="mt-3 font-serif text-[22px]">Tu carrito está vacío</h2>
        {/* Sección 3 §5. Sin «directo de Japón»: el origen lo dice cada ficha (A.6). */}
        <p className="mt-2 text-[14px] text-gris">
          Tu carrito espera algo bonito: figuras, blind box, peluches y más.
        </p>
        <Boton href="/catalogo" className="mt-6">
          Ver catálogo
        </Boton>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 items-start gap-9 pb-20 pt-[30px] md:grid-cols-[1.6fr_0.9fr]">
      {/* Renglones */}
      <div>
        {avisosCarrito}
        <div className="overflow-hidden rounded-[16px] border border-linea bg-white">
          {articulos.map((a) => (
            <div
              key={a.varianteId}
              className="grid grid-cols-[80px_1fr] items-center gap-5 border-b border-linea p-5 last:border-b-0 sm:grid-cols-[96px_1fr_auto]"
            >
              {/* Foto real (Sección 3 §6) o «Foto en camino». */}
              <Link
                href={`/producto/${a.slug}`}
                aria-label={`Ver ${a.nombre}`}
                className="relative block h-[80px] w-[80px] overflow-hidden rounded-[12px] border border-linea bg-crema sm:h-[96px] sm:w-[96px]"
              >
                {a.imagen ? (
                  <Image src={a.imagen} alt="" fill sizes="96px" className="object-contain p-1" />
                ) : (
                  <FotoEnCamino compacta />
                )}
              </Link>

              <div>
                <div className="text-[11px] uppercase tracking-[0.18em] text-gris">
                  {a.categoria}
                </div>
                <h3 className="my-1 font-serif text-[18px]">
                  <Link
                    href={`/producto/${a.slug}`}
                    className="hover:text-rosa-vivo"
                  >
                    {a.nombre}
                  </Link>
                </h3>
                {a.varianteDesc && (
                  <div className="text-[13px] text-gris">{a.varianteDesc}</div>
                )}
                {a.detallesEmpaque && (
                  <div className="text-[12.5px] text-gris">Detalles del empaque: {a.detallesEmpaque}</div>
                )}
                {a.esPreventa && (
                  <span className="mt-2 inline-block rounded-full bg-rosa-vivo px-[10px] py-[3px] text-[11px] uppercase tracking-[0.08em] text-white">
                    Preventa · aparta con {pesos(anticipoMinimo(a))}
                  </span>
                )}
              </div>

              <div className="col-span-2 flex items-center justify-between sm:col-span-1 sm:block sm:text-right">
                <div className="font-serif text-[19px]">{pesos(a.precio)}</div>
                <div className="mt-2 inline-flex items-center rounded-full border border-linea bg-white">
                  <button
                    type="button"
                    onClick={() =>
                      cambiarCantidad(a.varianteId, a.cantidad - 1)
                    }
                    className="h-[44px] w-[44px] text-[16px] text-tinta disabled:opacity-40"
                    disabled={a.cantidad <= 1}
                    aria-label={`Quitar una unidad de ${a.nombre}`}
                  >
                    −
                  </button>
                  <span className="w-[34px] text-center text-sm">
                    {a.cantidad}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      cambiarCantidad(a.varianteId, a.cantidad + 1)
                    }
                    className="h-[44px] w-[44px] text-[16px] text-tinta disabled:opacity-40"
                    disabled={!a.esPreventa && a.cantidad >= a.stockMax}
                    aria-label={`Agregar una unidad de ${a.nombre}`}
                  >
                    +
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => quitar(a.varianteId)}
                  className="mt-2 block text-[12px] text-gris underline hover:text-rojo sm:ml-auto"
                  aria-label={`Quitar ${a.nombre} del carrito`}
                >
                  Quitar
                </button>
              </div>
            </div>
          ))}
        </div>

        <Link
          href="/catalogo"
          className="mt-6 inline-block border-b border-dorado pb-[2px] text-[13px] text-dorado-osc hover:text-tinta"
        >
          ← Seguir comprando
        </Link>
      </div>

      {/* Resumen */}
      <div className="rounded-[16px] border border-linea bg-white p-7">
        <h2 className="font-serif text-[22px]">Resumen</h2>
        <div className="my-[18px] h-px bg-linea" />

        <div className="mb-3 flex justify-between text-[14.5px] text-[#4a463f]">
          <span>
            Subtotal ({conteo} {conteo === 1 ? "artículo" : "artículos"})
          </span>
          <span>{pesos(subtotal)}</span>
        </div>
        <div className="mb-3 flex justify-between text-[13px] text-gris">
          <span>Envío</span>
          <span>Se calcula en el pago</span>
        </div>

        {/* Progreso hacia el envío gratis: el mensaje es texto real (no solo la
            barra de color) y la barra se anuncia como progressbar. */}
        {(() => {
          const falta = Math.max(0, umbralEnvioGratis - subtotal);
          const avance =
            umbralEnvioGratis > 0
              ? Math.min(100, Math.round((subtotal / umbralEnvioGratis) * 100))
              : 100;
          return (
            <div className="mb-1 rounded-[12px] border border-[#E6CDD4] bg-rosa-suave px-4 py-3">
              <p className="text-[13px] text-[#5a4750]">
                {falta > 0 ? (
                  <>
                    Te faltan <b className="text-rosa-osc">{pesos(falta)}</b>{" "}
                    para el envío gratis.
                  </>
                ) : (
                  <>
                    <b className="text-rosa-osc">¡Tu envío es gratis!</b>
                  </>
                )}
              </p>
              <div
                role="progressbar"
                aria-valuenow={avance}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Progreso hacia el envío gratis"
                className="mt-2 h-1.5 overflow-hidden rounded-full bg-white"
              >
                <div
                  className="h-full rounded-full bg-rosa-vivo transition-[width] duration-500"
                  style={{ width: `${avance}%` }}
                />
              </div>
            </div>
          );
        })()}

        <div className="my-[18px] h-px bg-linea" />

        <div className="flex justify-between text-[16px] text-tinta">
          <span>Total estimado</span>
          <b className="font-serif text-[20px]">{pesos(subtotal)}</b>
        </div>

        {saldoPosterior > 0 && (
          <div className="my-4 rounded-[12px] border border-[#E6CDD4] bg-rosa-suave p-[14px_16px] text-[13px] text-[#5a4750]">
            {pedidoConfiableActivo ? (
              // docs/legal §3.4; el envío aún no se conoce aquí (se calcula en el pago).
              <>
                Hoy pagas <b className="text-dorado-osc">{pesos(anticipoHoy)}</b> (anticipos y piezas en
                existencia; el envío se suma en el pago). Cuando llegue la preventa pagarás{" "}
                <b className="text-dorado-osc">{pesos(saldoPosterior)}</b>.
              </>
            ) : (
              <>
                Llevas productos en preventa.
                <br />
                Hoy pagas el anticipo:{" "}
                <b className="text-dorado-osc">{pesos(anticipoHoy)}</b>
                <br />
                Saldo a liquidar después:{" "}
                <b className="text-dorado-osc">{pesos(saldoPosterior)}</b>
              </>
            )}
          </div>
        )}
        {pedidoConfiableActivo &&
          articulos.some((a) => a.esPreventa) &&
          articulos.some((a) => !a.esPreventa) && (
            <p role="note" className="my-4 rounded-[12px] border border-linea bg-crema p-[14px_16px] text-[13px] text-[#4a463f]">
              {avisoMixto(llegadaEstimada(articulos) ?? "la fecha estimada de su ficha")}
            </p>
          )}

        <Boton
          href="/checkout"
          className="mt-2 block py-[15px] tracking-[0.1em]"
        >
          Ir a pagar →
        </Boton>

        {/* El cupón se aplica en el checkout (donde sí funciona): aquí solo
            avisamos, sin campos deshabilitados que confundan. */}
        <p className="mt-[18px] text-center text-[12px] text-gris">
          <Icono nombre="cupon" /> ¿Tienes un cupón? Podrás aplicarlo en el paso de pago.
        </p>
      </div>
    </div>
  );
}
