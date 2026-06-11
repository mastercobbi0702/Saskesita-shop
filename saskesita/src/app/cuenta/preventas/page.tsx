import type { Metadata } from "next";
import Link from "next/link";
import { listarMisPedidos, listarMisSaldos } from "@/lib/datos/cuenta";
import { pesos } from "@/lib/formato";
import { fechaCorta } from "../_componentes/fecha";

export const metadata: Metadata = {
  title: "Mis preventas y saldo · Saskesita",
};

/** Origen del saldo a favor en texto legible. */
const TEXTO_ORIGEN: Record<string, string> = {
  anticipo_no_liquidado: "Ajuste de un anticipo no liquidado",
  otro: "Crédito a tu favor",
};

export default async function PreventasPage() {
  const [pedidos, saldos] = await Promise.all([
    listarMisPedidos(),
    listarMisSaldos(),
  ]);

  // Saldo disponible total (sumamos los saldos en estado "disponible").
  const saldosDisponibles = saldos.filter((s) => s.estado === "disponible");
  const saldoTotal = saldosDisponibles.reduce((acc, s) => acc + s.monto, 0);

  // Renglones en preventa, aplanados con su número de pedido.
  const renglonesPreventa = pedidos.flatMap((pedido) =>
    (pedido.pedido_items ?? [])
      .filter((it) => it.es_preventa)
      .map((it) => ({ pedido, item: it })),
  );

  return (
    <>
      <h1 className="font-serif text-[38px] font-medium italic text-tinta">
        Mis preventas y saldo
      </h1>
      <p className="mb-6 mt-1 text-sm text-gris">
        Aquí ves tu saldo disponible y el avance de cada preventa que apartaste.
      </p>

      {/* SALDO A FAVOR */}
      <div className="relative mb-[14px] flex flex-wrap items-center justify-between gap-5 overflow-hidden rounded-[16px] border border-dorado bg-gradient-to-br from-rosa-suave via-crema to-beige px-8 py-[30px]">
        <div>
          <div className="text-[11px] uppercase tracking-[0.24em] text-rosa-vivo">
            Saldo a favor disponible
          </div>
          <div className="my-1 font-serif text-[44px] font-semibold text-tinta">
            {pesos(saldoTotal)}
          </div>
          <div className="text-[13.5px] text-[#5a4750]">
            Ya puedes aplicarlo al pagar · se descuenta de lo que pagas hoy en el
            checkout.
          </div>
        </div>
      </div>
      <p className="mb-[34px] ml-[2px] text-[12px] text-gris">
        {saldoTotal > 0
          ? `${TEXTO_ORIGEN[saldosDisponibles[0]?.origen] ?? "Crédito a tu favor"}. No caduca.`
          : "Tu saldo a favor aparecerá aquí cuando lo generes (p. ej. al canjear puntos)."}
      </p>

      {/* PREVENTAS */}
      <div className="mb-5 mt-[6px] flex items-center gap-[14px]">
        <h2 className="font-serif text-[20px] font-medium italic text-tinta">
          Preventas activas
        </h2>
        <div className="h-px flex-1 bg-linea" />
      </div>

      {renglonesPreventa.length === 0 ? (
        <div className="rounded-[16px] border border-linea bg-white px-7 py-12 text-center">
          <div className="mb-3 text-[40px]" aria-hidden>
            ⏳
          </div>
          <h3 className="font-serif text-[20px] text-tinta">
            No tienes preventas activas
          </h3>
          <p className="mx-auto mt-2 max-w-md text-sm text-gris">
            Cuando apartes una preventa con anticipo, verás aquí su avance y el
            saldo pendiente.
          </p>
        </div>
      ) : (
        renglonesPreventa.map(({ pedido, item }) => {
          const anticipo = item.anticipo_monto;
          const saldoPend = item.saldo_monto;
          const liquidado = saldoPend <= 0;
          return (
            <article
              key={item.id}
              className="mb-[22px] overflow-hidden rounded-[16px] border border-linea bg-white"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-linea bg-crema px-6 py-5">
                <div className="flex items-center gap-4">
                  <div className="flex h-[62px] w-[62px] items-center justify-center border border-linea bg-gradient-to-b from-crema to-beige text-[30px]">
                    🐉
                  </div>
                  <div>
                    <div className="text-[10.5px] uppercase tracking-[0.18em] text-gris">
                      Pedido #{pedido.numero}
                    </div>
                    <h4 className="mt-[2px] font-serif text-[18px] text-tinta">
                      {item.producto_nombre}
                    </h4>
                    {item.variante_desc ? (
                      <div className="text-[12.5px] text-gris">
                        {item.variante_desc}
                      </div>
                    ) : null}
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-[6px] rounded-full border px-[13px] py-[6px] text-[11.5px] uppercase tracking-[0.08em] ${
                    liquidado
                      ? "border-[#BFDCC4] bg-[#E6F1E8] text-verde"
                      : "border-[#E2C9DC] bg-[#F3E6EF] text-[#9a5a8a]"
                  }`}
                >
                  <span
                    className="h-[7px] w-[7px] rounded-full bg-current"
                    aria-hidden
                  />
                  {liquidado ? "Liquidada" : "Esperando llegada"}
                </span>
              </div>

              {/* Datos en columnas */}
              <div className="grid grid-cols-2 gap-y-4 px-6 py-5 md:grid-cols-3 md:gap-y-0">
                <div className="md:border-r md:border-linea md:pr-[18px]">
                  <div className="text-[10.5px] uppercase tracking-[0.14em] text-gris">
                    Anticipo pagado
                  </div>
                  <div className="mt-[3px] font-serif text-[18px] text-verde">
                    {pesos(anticipo)}
                  </div>
                </div>
                <div className="md:border-r md:border-linea md:px-[18px]">
                  <div className="text-[10.5px] uppercase tracking-[0.14em] text-gris">
                    Saldo pendiente
                  </div>
                  <div
                    className={`mt-[3px] font-serif text-[18px] ${
                      liquidado ? "text-verde" : "text-rojo"
                    }`}
                  >
                    {pesos(saldoPend)}
                  </div>
                </div>
                <div className="md:pl-[18px]">
                  <div className="text-[10.5px] uppercase tracking-[0.14em] text-gris">
                    Apartado el
                  </div>
                  <div className="mt-[3px] font-serif text-[18px] text-tinta">
                    {fechaCorta(pedido.creado_en)}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-[14px] border-t border-linea px-6 py-4">
                <span className="text-[12.5px] text-gris">
                  {liquidado
                    ? "Ya liquidaste esta pieza. Te avisaremos cuando se prepare y envíe."
                    : "Te avisaremos por correo y WhatsApp cuando llegue. Tendrás 7 días para liquidar."}
                </span>
                <span className="inline-block cursor-default rounded-[2px] border border-linea bg-transparent px-[26px] py-[13px] text-[13px] uppercase tracking-[0.12em] text-gris">
                  {liquidado ? "Liquidada" : "Aún no disponible"}
                </span>
              </div>
            </article>
          );
        })
      )}

      <p className="mt-2 text-[12px] text-gris">
        ¿Tienes dudas con una preventa?{" "}
        <Link href="/cuenta" className="text-dorado-osc underline">
          Revisa tus pedidos
        </Link>
        .
      </p>
    </>
  );
}
