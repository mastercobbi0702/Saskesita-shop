import type { Metadata } from "next";
import Link from "next/link";
import {
  estadoLiquidacionPreventa,
  listarMisPedidos,
  listarMisSaldos,
  POR_PAGINA_CUENTA,
} from "@/lib/datos/cuenta";
import { obtenerConfigCheckout } from "@/lib/datos/pedidos";
import { obtenerUsuario } from "@/lib/auth/session";
import Paginacion from "@/components/ui/Paginacion";
import { pesos } from "@/lib/formato";
import { fechaCorta } from "../_componentes/fecha";
import { LiquidarPreventa } from "./_componentes/liquidar-preventa";

export const metadata: Metadata = {
  title: "Mis preventas y saldo · Saskesita",
};

/** Origen del saldo a favor en texto legible. */
const TEXTO_ORIGEN: Record<string, string> = {
  anticipo_no_liquidado: "Ajuste de un anticipo no liquidado",
  otro: "Crédito a tu favor",
};

export default async function PreventasPage({
  searchParams,
}: {
  searchParams: Promise<{ pagina?: string }>;
}) {
  const sp = await searchParams;
  const pagina = Math.max(0, Number(sp.pagina ?? 0));
  // El layout de /cuenta ya garantiza sesión; aquí obtenemos el user.id para
  // pasarlo al control de subida (es el primer segmento de la ruta de Storage).
  // Paginamos los pedidos (el listado que crece); el saldo a favor se muestra
  // como un bloque agregado, por eso `listarMisSaldos` no se pagina.
  const [pedidosPagina, saldos, config, usuario] = await Promise.all([
    listarMisPedidos(pagina),
    listarMisSaldos(),
    obtenerConfigCheckout(),
    obtenerUsuario(),
  ]);
  const { filas: pedidos, total: totalPedidos } = pedidosPagina;
  const userId = usuario?.id ?? "";
  const datosBancarios = config.datosBancarios;

  // Saldo disponible total (sumamos los saldos en estado "disponible").
  const saldosDisponibles = saldos.filter((s) => s.estado === "disponible");
  const saldoTotal = saldosDisponibles.reduce((acc, s) => acc + s.monto, 0);

  // Renglones en preventa, aplanados con su número de pedido. El estado de
  // liquidación es por PEDIDO, así que lo derivamos una vez por pedido y solo
  // mostramos el control de liquidación en el primer renglón de cada pedido.
  const estadoPorPedido = new Map(
    pedidos.map((p) => [p.id, estadoLiquidacionPreventa(p)] as const),
  );
  const pedidosConControlMostrado = new Set<string>();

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
            Ya puedes aplicarlo al pagar · se descuenta de lo que pagas hoy en
            el checkout.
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
          const estado = estadoPorPedido.get(pedido.id)!;
          // El control de liquidación es por pedido: lo mostramos una sola vez,
          // en el primer renglón de preventa de ese pedido.
          const mostrarControl = !pedidosConControlMostrado.has(pedido.id);
          if (mostrarControl) pedidosConControlMostrado.add(pedido.id);

          // ¿El pedido como conjunto ya quedó liquidado? (saldo aprobado o $0).
          const pedidoLiquidado =
            estado.saldoPagoAprobado || estado.saldoPendiente <= 0;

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
                      : estado.listaParaLiquidar
                        ? "border-[#E0CFA0] bg-[#FAF3E0] text-dorado-osc"
                        : "border-[#E2C9DC] bg-[#F3E6EF] text-[#9a5a8a]"
                  }`}
                >
                  <span
                    className="h-[7px] w-[7px] rounded-full bg-current"
                    aria-hidden
                  />
                  {liquidado
                    ? "Liquidada"
                    : estado.listaParaLiquidar
                      ? "¡Llegó! Liquida tu saldo"
                      : "Esperando llegada"}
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
                  {pedidoLiquidado
                    ? "Ya liquidaste esta pieza. Te avisaremos cuando se prepare y envíe."
                    : estado.listaParaLiquidar
                      ? "Tu pieza llegó. Liquida el saldo para que la preparemos y enviemos."
                      : "Te avisaremos por correo y WhatsApp cuando llegue. Tendrás 7 días para liquidar."}
                </span>
                {/* El control de liquidación va una vez por pedido. En los demás
                    renglones del mismo pedido no repetimos el botón. */}
                {mostrarControl ? (
                  <LiquidarPreventa
                    pedidoId={pedido.id}
                    saldoPendiente={estado.saldoPendiente}
                    estado={estado}
                    userId={userId}
                    datosBancarios={datosBancarios}
                  />
                ) : null}
              </div>
            </article>
          );
        })
      )}

      <Paginacion
        pagina={pagina}
        total={totalPedidos}
        porPagina={POR_PAGINA_CUENTA}
        basePath="/cuenta/preventas"
      />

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
