import type { Metadata } from "next";
import { Fragment } from "react";
import Link from "next/link";
import Image from "next/image";
import { listarMisPedidosResumen, POR_PAGINA_CUENTA } from "@/lib/datos/cuenta";
import Paginacion from "@/components/ui/Paginacion";
import { pesos } from "@/lib/formato";
import { stickerPorClave } from "@/lib/stickers";
import { presentacionEstado } from "@/lib/mi-pedido/estado-pedido";
import { fechaCorta } from "@/lib/fecha-corta";

export const metadata: Metadata = {
  title: "Mis pedidos · Saskesita",
};

/** Emoji ilustrativo según el nombre del producto (decorativo, sin imágenes). */
function emojiProducto(nombre: string): string {
  const n = nombre.toLowerCase();
  if (n.includes("peluche") || n.includes("plush")) return "🧸";
  if (n.includes("blind") || n.includes("box") || n.includes("sonny"))
    return "🎁";
  if (n.includes("manga") || n.includes("libro")) return "📚";
  if (n.includes("figura") || n.includes("goku") || n.includes("dragon"))
    return "🎎";
  return "🌸";
}

export default async function MisPedidosPage({
  searchParams,
}: {
  searchParams: Promise<{ pagina?: string }>;
}) {
  const sp = await searchParams;
  const pagina = Math.max(0, Number(sp.pagina ?? 0));
  const { filas: pedidos, total } = await listarMisPedidosResumen(pagina);

  return (
    <>
      <h1 className="font-serif text-[38px] font-medium italic text-tinta">
        Mis pedidos
      </h1>
      <p className="mb-6 mt-1 text-sm text-gris">
        Revisa el estado de tus compras y vuelve a ver tus detalles.
      </p>

      {pedidos.length === 0 ? (
        <div className="rounded-[16px] border border-linea bg-white px-7 py-12 text-center">
          {/* Estado vacío con la mascota: momento de "respiro" más cálido. */}
          <Image
            src={stickerPorClave("sin-pedidos")}
            alt=""
            aria-hidden
            width={96}
            height={96}
            className="mx-auto mb-3 h-24 w-24 object-contain drop-shadow-[0_3px_8px_rgba(228,132,168,0.25)]"
          />
          <h2 className="font-serif text-[20px] text-tinta">
            Aún no tienes pedidos
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-gris">
            Cuando hagas tu primera compra, aparecerá aquí su estado y detalle.
          </p>
          <Link
            href="/catalogo"
            className="mt-6 inline-block rounded-full border border-rosa-vivo bg-rosa-vivo px-6 py-3 text-[13.5px] font-semibold uppercase tracking-[0.08em] text-white transition-opacity hover:opacity-90"
          >
            Explorar la tienda
          </Link>
        </div>
      ) : (
        [
          ...pedidos.filter((p) => p.estado !== "cancelado"),
          ...pedidos.filter((p) => p.estado === "cancelado"),
        ].map((pedido, i, lista) => {
          // Los cancelados van en una sección aparte, al final (spec §4).
          const primerCancelado =
            pedido.estado === "cancelado" && lista[i - 1]?.estado !== "cancelado";
          const estado = presentacionEstado(pedido.estado);
          const items = pedido.pedido_items ?? [];
          const totalArticulos = items.reduce(
            (acc, it) => acc + it.cantidad,
            0,
          );
          const thumbs = items.slice(0, 3);

          return (
            <Fragment key={pedido.id}>
            {primerCancelado ? (
              <h2 className="mb-4 mt-8 font-serif text-[20px] font-medium italic text-tinta">
                Cancelados
              </h2>
            ) : null}
            <article
              className="mb-[22px] overflow-hidden rounded-[16px] border border-linea bg-white"
            >
              {/* Cabecera del pedido */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-linea bg-crema px-6 py-5">
                <span className="flex items-center gap-3">
                  <span className="h-[52px] w-[52px] shrink-0">
                    <Image
                      src={stickerPorClave(pedido.numero)}
                      alt=""
                      width={52}
                      height={52}
                      className="h-full w-full object-contain drop-shadow-[0_3px_6px_rgba(228,132,168,0.30)]"
                    />
                  </span>
                  <span className="font-serif text-[19px] text-tinta">
                    Pedido #{pedido.numero}
                  </span>
                </span>
                <div className="flex flex-wrap gap-[30px]">
                  <div>
                    <div className="text-[10.5px] uppercase tracking-[0.16em] text-gris">
                      Fecha
                    </div>
                    <div className="font-serif text-[15px] text-tinta">
                      {fechaCorta(pedido.creado_en)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10.5px] uppercase tracking-[0.16em] text-gris">
                      Total
                    </div>
                    <div className="font-serif text-[15px] text-tinta">
                      {pesos(pedido.total)}
                    </div>
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-[6px] rounded-full border px-[13px] py-[6px] text-[11.5px] uppercase tracking-[0.08em] ${estado.clases}`}
                >
                  <span
                    className="h-[7px] w-[7px] rounded-full bg-current"
                    aria-hidden
                  />
                  {estado.etiqueta}
                </span>
              </div>

              {/* Cuerpo: miniaturas + acciones */}
              <div className="flex flex-wrap items-center justify-between gap-[18px] px-6 py-[22px]">
                <div className="flex items-center gap-3">
                  {thumbs.map((it) => (
                    <div
                      key={it.id}
                      title={it.producto_nombre}
                      className="flex h-[62px] w-[62px] items-center justify-center border border-linea bg-gradient-to-b from-crema to-beige text-[30px]"
                    >
                      {emojiProducto(it.producto_nombre)}
                    </div>
                  ))}
                  <span className="text-[13px] text-gris">
                    {totalArticulos === 1
                      ? "1 artículo"
                      : `${totalArticulos} artículos`}
                  </span>
                </div>
                <div className="flex flex-wrap gap-3">
                  <Link
                    href={`/cuenta/pedidos/${pedido.numero}`}
                    className="inline-block rounded-[2px] border border-linea bg-white px-[22px] py-[11px] text-[12.5px] uppercase tracking-[0.1em] text-[#4a463f] transition-colors hover:border-dorado hover:text-dorado-osc"
                  >
                    Ver detalle
                  </Link>
                  {(pedido.estado === "enviado" ||
                    pedido.estado === "en_reparto") &&
                  pedido.guia_tracking ? (
                    <span className="inline-block rounded-full border border-rosa-vivo bg-rosa-vivo px-[22px] py-[11px] text-[12.5px] uppercase tracking-[0.1em] text-white">
                      Guía {pedido.guia_tracking}
                    </span>
                  ) : null}
                  {pedido.estado === "preventa_anticipo" ? (
                    <Link
                      href="/cuenta/preventas"
                      className="inline-block rounded-[2px] border border-linea bg-white px-[22px] py-[11px] text-[12.5px] uppercase tracking-[0.1em] text-[#4a463f] transition-colors hover:border-dorado hover:text-dorado-osc"
                    >
                      Ver preventa
                    </Link>
                  ) : null}
                </div>
              </div>
            </article>
            </Fragment>
          );
        })
      )}

      <Paginacion
        pagina={pagina}
        total={total}
        porPagina={POR_PAGINA_CUENTA}
        basePath="/cuenta"
      />
    </>
  );
}
