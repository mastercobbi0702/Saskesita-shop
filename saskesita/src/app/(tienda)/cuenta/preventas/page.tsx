import type { Metadata } from "next";
import Link from "next/link";
import Paginacion from "@/components/ui/Paginacion";
import {
  listarMisPedidosResumen,
  listarMisSaldos,
  POR_PAGINA_CUENTA,
} from "@/lib/datos/cuenta";
import { fechaCorta } from "@/lib/fecha-corta";
import { ZONA_TIENDA } from "@/lib/fechas";
import { pesos } from "@/lib/formato";
import { presentacionEstado } from "@/lib/mi-pedido/estado-pedido";
import { fechaDia } from "@/lib/plazos/formato";

export const metadata: Metadata = {
  title: "Mis preventas y saldo · Saskesita",
};

/** Hoy en hora del Centro como AAAA-MM-DD, para compararlo con `expira_en` (date). */
const hoyCentro = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: ZONA_TIENDA }).format(new Date());

/**
 * Saldo a favor vigente y preventas activas (spec §4 y A.5). El saldo vence al
 * año (decisión 5): cada uno dice «Vence el {fecha}», o «No caduca» si no tiene
 * fecha (el emitido antes del cambio y el de la regla de A.3). Ya no hay
 * «Liquidar»: el saldo de una preventa se paga desde su «Mi pedido».
 */
export default async function PreventasPage({
  searchParams,
}: {
  searchParams: Promise<{ pagina?: string }>;
}) {
  const sp = await searchParams;
  const pagina = Math.max(0, Number(sp.pagina ?? 0));
  const [{ filas: pedidos, total: totalPedidos }, saldos] = await Promise.all([
    listarMisPedidosResumen(pagina),
    listarMisSaldos(),
  ]);

  const hoy = hoyCentro();
  const vigentes = saldos.filter(
    (s) => s.estado === "disponible" && s.monto > 0 && (!s.expira_en || s.expira_en >= hoy),
  );
  const saldoTotal = vigentes.reduce((acc, s) => acc + s.monto, 0);
  const renglones = pedidos
    .filter((p) => p.estado !== "cancelado")
    .flatMap((pedido) =>
      (pedido.pedido_items ?? []).filter((it) => it.es_preventa && !it.cancelado_en).map((item) => ({ pedido, item })),
    );

  return (
    <>
      <h1 className="font-serif text-[38px] font-medium italic text-tinta">Mis preventas y saldo</h1>
      <p className="mb-6 mt-1 text-sm text-gris">
        Aquí ves tu saldo disponible y el avance de cada preventa que apartaste.
      </p>

      <div className="mb-[14px] rounded-[16px] border border-dorado bg-gradient-to-br from-rosa-suave via-crema to-beige px-8 py-[30px]">
        <div className="text-[11px] uppercase tracking-[0.24em] text-rosa-vivo">Saldo a favor disponible</div>
        <div className="my-1 font-serif text-[44px] font-semibold text-tinta">{pesos(saldoTotal)}</div>
        <div className="text-[13.5px] text-[#5a4750]">Se descuenta de lo que pagas hoy en el checkout.</div>
      </div>
      {vigentes.length > 0 ? (
        <ul className="mb-[34px] ml-[2px] flex flex-col gap-1 text-[13px] text-tinta">
          {vigentes.map((s) => (
            <li key={s.id}>
              {pesos(s.monto)} · {s.expira_en ? `Vence el ${fechaDia(s.expira_en)}` : "No caduca"}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mb-[34px] ml-[2px] text-[12px] text-gris">
          Tu saldo a favor aparecerá aquí cuando lo generes (por ejemplo, al canjear puntos).
        </p>
      )}

      <div className="mb-5 mt-[6px] flex items-center gap-[14px]">
        <h2 className="font-serif text-[20px] font-medium italic text-tinta">Preventas activas</h2>
        <div className="h-px flex-1 bg-linea" />
      </div>

      {renglones.length === 0 ? (
        <div className="rounded-[16px] border border-linea bg-white px-7 py-12 text-center">
          <h3 className="font-serif text-[20px] text-tinta">No tienes preventas activas</h3>
          <p className="mx-auto mt-2 max-w-md text-sm text-gris">
            Cuando apartes una preventa, verás aquí su avance y el saldo pendiente.
          </p>
        </div>
      ) : (
        renglones.map(({ pedido, item }) => (
          <article key={item.id} className="mb-[22px] overflow-hidden rounded-[16px] border border-linea bg-white">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-linea bg-crema px-6 py-5">
              <div>
                <div className="text-[10.5px] uppercase tracking-[0.18em] text-gris">Pedido #{pedido.numero}</div>
                <h3 className="mt-[2px] font-serif text-[18px] text-tinta">{item.producto_nombre}</h3>
                {item.variante_desc ? <div className="text-[12.5px] text-gris">{item.variante_desc}</div> : null}
              </div>
              <span className={`inline-flex items-center rounded-full border px-[13px] py-[6px] text-[11.5px] uppercase tracking-[0.08em] ${presentacionEstado(pedido.estado).clases}`}>
                {presentacionEstado(pedido.estado).etiqueta}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-y-4 px-6 py-5 md:grid-cols-3">
              <div>
                <div className="text-[10.5px] uppercase tracking-[0.14em] text-gris">Anticipo</div>
                <div className="mt-[3px] font-serif text-[18px] text-tinta">{pesos(item.anticipo_monto)}</div>
              </div>
              <div>
                <div className="text-[10.5px] uppercase tracking-[0.14em] text-gris">Saldo</div>
                <div className="mt-[3px] font-serif text-[18px] text-tinta">{pesos(item.saldo_monto)}</div>
              </div>
              <div>
                <div className="text-[10.5px] uppercase tracking-[0.14em] text-gris">Apartado el</div>
                <div className="mt-[3px] font-serif text-[18px] text-tinta">{fechaCorta(pedido.creado_en)}</div>
              </div>
            </div>
            <div className="border-t border-linea px-6 py-4">
              <Link href={`/cuenta/pedidos/${pedido.numero}`} className="text-[13px] text-tinta underline">
                Ver mi pedido
              </Link>
            </div>
          </article>
        ))
      )}

      <Paginacion pagina={pagina} total={totalPedidos} porPagina={POR_PAGINA_CUENTA} basePath="/cuenta/preventas" />
    </>
  );
}
