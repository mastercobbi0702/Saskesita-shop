import Image from "next/image";
import Link from "next/link";
import { requiereRol } from "@/lib/auth/roles";
import { mesAnio } from "@/lib/checkout/entrega";
import { listarPreventasPanel } from "@/lib/datos/preventas-panel";
import { faltaPara, TEXTO_ESTADO, textoCierre } from "@/lib/preventas/estado";
import { EncabezadoPanel } from "../_componentes/etiquetas";

/**
 * «Preventas» (spec preventas §6): cada producto en preventa con su estado, cierre,
 * cupo, fecha estimada y conteos en piezas. El detalle tiene la fila y las acciones.
 */
export default async function PaginaPreventas() {
  await requiereRol(["administradora", "auxiliar"]);
  const preventas = await listarPreventasPanel();
  const ahora = new Date();

  return (
    <div>
      <EncabezadoPanel titulo="Preventas" subtitulo="Cierre, cupo, llegadas y la fila de cada producto en preventa." />

      {preventas === null ? (
        <p role="alert" className="rounded-md border border-rojo/40 bg-white px-5 py-4 text-sm text-rojo">
          No se pudieron leer las preventas. Recarga la página.
        </p>
      ) : preventas.length === 0 ? (
        <p className="rounded-md border border-linea bg-white px-6 py-10 text-center text-sm text-gris">
          Aún no hay productos en preventa.
        </p>
      ) : (
        <ul className="space-y-3">
          {preventas.map((p) => {
            const falta = p.cierre_en ? faltaPara(p.cierre_en, ahora) : null;
            return (
              <li key={p.producto_id} className="rounded-md border border-linea bg-white p-4">
                <div className="flex flex-wrap items-start gap-4">
                  {p.foto ? (
                    <Image src={p.foto} alt="" width={56} height={56} className="h-14 w-14 rounded object-cover" />
                  ) : (
                    <div className="h-14 w-14 rounded bg-crema" aria-hidden="true" />
                  )}
                  <div className="min-w-0 flex-1 space-y-1 text-sm">
                    <Link
                      href={`/panel/preventas/${p.producto_id}`}
                      className="inline-flex min-h-[44px] items-center font-medium text-tinta underline-offset-2 hover:underline"
                    >
                      {p.nombre}
                    </Link>
                    <p className="text-xs text-gris">
                      {TEXTO_ESTADO[p.estado]} · Llega en {p.fecha_estimada ? mesAnio(p.fecha_estimada) : "fecha por definir"}
                    </p>
                    {p.cierre_en ? (
                      <p className="text-xs text-gris">
                        {textoCierre(p.cierre_en)}
                        {falta ? ` · faltan ${falta}` : ""}
                      </p>
                    ) : null}
                    {p.cupo ? (
                      <p className="flex items-center gap-2 text-xs text-gris">
                        <progress
                          value={Math.min(p.apartadas, p.cupo)}
                          max={p.cupo}
                          aria-label={`Cupo: ${p.apartadas} de ${p.cupo} lugares apartados`}
                          className="h-2 w-32 accent-rosa-vivo"
                        />
                        {p.apartadas} de {p.cupo}
                      </p>
                    ) : null}
                    <p className="text-xs text-tinta">
                      Apartadas {p.apartadas} · Pagadas al 100 % {p.pagadas} · Por liquidar {p.por_liquidar} · En gracia{" "}
                      {p.en_gracia} · Llegadas {p.llegadas} · Canceladas {p.canceladas}
                    </p>
                    {p.disponible > 0 && p.esperando > 0 ? (
                      <p className="text-xs text-dorado-osc">{p.disponible} pieza(s) por repartir: entra y pulsa «Repartir».</p>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
