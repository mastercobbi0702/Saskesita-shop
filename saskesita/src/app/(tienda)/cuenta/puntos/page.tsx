import type { Metadata } from "next";
import {
  listarMovimientosPuntos,
  obtenerMisPuntos,
  POR_PAGINA_CUENTA,
} from "@/lib/datos/cuenta";
import Paginacion from "@/components/ui/Paginacion";
import { pesos } from "@/lib/formato";
import { CanjePuntos } from "../_componentes/canje-puntos";
import { fechaCorta } from "@/lib/fecha-corta";
import Icono from "@/components/ui/Icono";

export const metadata: Metadata = {
  title: "Mis puntos · Saskesita",
};

export default async function PuntosPage({
  searchParams,
}: {
  searchParams: Promise<{ pagina?: string }>;
}) {
  const sp = await searchParams;
  const pagina = Math.max(0, Number(sp.pagina ?? 0));
  const [puntos, movimientosPagina] = await Promise.all([
    obtenerMisPuntos(),
    listarMovimientosPuntos(pagina),
  ]);
  const { filas: movimientos, total } = movimientosPagina;

  return (
    <>
      <h1 className="font-serif text-[38px] font-medium italic text-tinta">
        Mis puntos
      </h1>
      <p className="mb-6 mt-1 text-sm text-gris">
        Acumula puntos en cada compra y canjéalos por saldo a favor.
      </p>

      {/* Saldo de puntos */}
      <div className="flex flex-wrap items-center justify-between gap-5 rounded-[20px] bg-gradient-to-br from-rosa-vivo to-[#d06a92] px-8 py-[30px] text-white shadow-[0_14px_34px_rgba(228,132,168,.30)]">
        <div>
          <div className="text-[13px] uppercase tracking-[0.14em] opacity-90">
            Tienes
          </div>
          <div className="mt-1 font-serif text-[48px] font-bold leading-[1.1]">
            {puntos} puntos
          </div>
          <div className="mt-[2px] text-[15px] opacity-95">
            ≈ {pesos(puntos)} para tu próxima compra
          </div>
        </div>
        <Icono nombre="estrella" className="h-14 w-14 opacity-90" />
      </div>

      {/* Cómo funcionan */}
      <div className="my-[30px] grid gap-[18px] md:grid-cols-3">
        {[
          {
            n: "1",
            t: "Compra",
            d: "Ganas el 1% en puntos de cada compra, en cuanto se confirma tu pago. Ej.: $1,000 = 10 puntos.",
          },
          {
            n: "2",
            t: "Acumula",
            d: "Tus puntos se suman solos a tu cuenta. 1 punto = $1 de saldo.",
          },
          {
            n: "3",
            t: "Canjea",
            d: "Conviértelos en saldo a favor para usar en tu próxima compra.",
          },
        ].map((paso) => (
          <div
            key={paso.n}
            className="rounded-[16px] border border-linea bg-white px-[22px] py-6 text-center"
          >
            <div className="mx-auto mb-3 flex h-[34px] w-[34px] items-center justify-center rounded-full bg-rosa-suave font-serif font-bold text-rosa-vivo">
              {paso.n}
            </div>
            <h3 className="mb-[6px] font-serif text-base text-tinta">
              {paso.t}
            </h3>
            <p className="text-[13.5px] text-gris">{paso.d}</p>
          </div>
        ))}
      </div>

      {/* Canjes disponibles */}
      <h2 className="mb-[14px] mt-[34px] font-serif text-[20px] text-tinta">
        Canjea tus puntos
      </h2>
      <CanjePuntos puntosDisponibles={puntos} />

      {/* Historial */}
      <h2 className="mb-[14px] mt-[34px] font-serif text-[20px] text-tinta">
        Historial de puntos
      </h2>
      {movimientos.length === 0 ? (
        <div className="rounded-[16px] border border-linea bg-white px-7 py-10 text-center text-sm text-gris">
          Todavía no tienes movimientos de puntos. ¡Tu primera compra te dará
          tus primeros puntos!
        </div>
      ) : (
        <div className="overflow-hidden rounded-[16px] border border-linea bg-white">
          {movimientos.map((mov) => {
            const positivo = mov.delta >= 0;
            return (
              <div
                key={mov.id}
                className="flex items-center justify-between border-b border-linea px-[22px] py-[15px] text-sm last:border-b-0"
              >
                <div>
                  <div className="text-tinta">
                    {mov.motivo ?? (positivo ? "Puntos ganados" : "Canje")}
                  </div>
                  <div className="text-[12px] text-gris">
                    {fechaCorta(mov.creado_en)}
                  </div>
                </div>
                <div
                  className={`font-serif text-base font-bold ${
                    positivo ? "text-verde" : "text-rosa-vivo"
                  }`}
                >
                  {positivo ? "+" : "−"}
                  {Math.abs(mov.delta)}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Paginacion
        pagina={pagina}
        total={total}
        porPagina={POR_PAGINA_CUENTA}
        basePath="/cuenta/puntos"
      />
    </>
  );
}
