import Link from "next/link";
import { notFound } from "next/navigation";
import { requiereRol } from "@/lib/auth/roles";
import { obtenerFichaClienta, pedidosDeClientaPanel } from "@/lib/datos/clientas-admin";
import { obtenerConfigCheckout } from "@/lib/datos/config-publica";
import { formatearInstante } from "@/lib/fechas";
import { pesos } from "@/lib/formato";
import { comoSeRegistro } from "@/lib/panel/busqueda";
import { fechaDia } from "@/lib/plazos/formato";
import { EscribirleClienta } from "../../_componentes/escribirle-clienta";
import { EncabezadoPanel } from "../../_componentes/etiquetas";
import { TablaPedidosPanel } from "../../_componentes/tabla-pedidos-panel";

/**
 * Parte 1 (0051) · La ficha de una clienta: sus datos, su saldo a favor vigente y sus puntos (las mismas
 * lecturas que «Mi cuenta»), sus direcciones guardadas y todos sus pedidos: los de su cuenta y los que hizo
 * como invitada con su mismo correo o teléfono (no se juntan en la base: solo se muestran juntos).
 * Solo la administradora (la base también lo revisa: RLS de la 0045 y pedidos_de_clienta_panel).
 */

function fechaLarga(iso: string): string {
  return formatearInstante(iso, { day: "numeric", month: "long", year: "numeric" });
}

function Dato({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-gris">{etiqueta}</dt>
      <dd className="text-tinta">{children}</dd>
    </div>
  );
}

export default async function PaginaFichaClienta({ params }: { params: Promise<{ id: string }> }) {
  await requiereRol(["administradora"]);
  const { id } = await params;

  // Primero la ficha: un id que no existe (o mal escrito) da 404 antes de pedir los pedidos.
  const ficha = await obtenerFichaClienta(id);
  if (!ficha) notFound();
  // La configuración, también después de la ficha: un id que no existe no pide nada más.
  const [pedidos, config] = await Promise.all([pedidosDeClientaPanel(id), obtenerConfigCheckout()]);
  const hayDeInvitada = pedidos.some((p) => p.comoInvitada);

  return (
    <div>
      <Link href="/panel/clientes" className="mb-4 inline-block text-sm text-dorado-osc hover:underline">
        ← Volver a Clientes
      </Link>
      <EncabezadoPanel titulo={ficha.nombre ?? "Sin nombre"} subtitulo={`Clienta desde el ${fechaLarga(ficha.creadoEn)}`} />

      <div className="mb-8 grid gap-4 md:grid-cols-3">
        <section aria-labelledby="ficha-datos" className="rounded-md border border-linea bg-white p-5">
          <h2 id="ficha-datos" className="mb-3 font-serif text-lg text-tinta">
            Datos
          </h2>
          <dl className="space-y-2 text-sm">
            <Dato etiqueta="Correo">{ficha.email ?? "—"}</Dato>
            <Dato etiqueta="Teléfono">{ficha.telefono ?? "Sin teléfono"}</Dato>
            <Dato etiqueta="Cómo se registró">{comoSeRegistro(ficha.proveedorLogin)}</Dato>
            <Dato etiqueta="Alta">{fechaLarga(ficha.creadoEn)}</Dato>
          </dl>
          {/* Chat (diseño 5.5): con la tienda apagada no sale. */}
          {config.pedidoConfiableActivo ? (
            <div className="mt-4">
              <EscribirleClienta clienteId={ficha.id} pedidoId={null} />
            </div>
          ) : null}
        </section>

        <section aria-labelledby="ficha-saldo" className="rounded-md border border-linea bg-white p-5">
          <h2 id="ficha-saldo" className="mb-3 font-serif text-lg text-tinta">
            Saldo a favor y puntos
          </h2>
          <dl className="space-y-2 text-sm">
            <Dato etiqueta="Saldo a favor vigente">{pesos(ficha.saldoVigente)}</Dato>
            <Dato etiqueta="Puntos">{ficha.puntos}</Dato>
          </dl>
          {ficha.saldos.length === 0 ? (
            <p className="mt-3 text-xs text-gris">Sin saldo a favor vigente.</p>
          ) : (
            <ul className="mt-3 space-y-1 text-xs text-gris">
              {ficha.saldos.map((s, i) => (
                <li key={`${s.expiraEn ?? "sin"}-${i}`}>
                  {`${pesos(s.monto)} · ${s.expiraEn ? `Vence el ${fechaDia(s.expiraEn)}` : "No caduca"}`}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="ficha-direcciones" className="rounded-md border border-linea bg-white p-5">
          <h2 id="ficha-direcciones" className="mb-3 font-serif text-lg text-tinta">
            Direcciones guardadas
          </h2>
          {ficha.direcciones.length === 0 ? (
            <p className="text-sm text-gris">No tiene direcciones guardadas.</p>
          ) : (
            <ul className="space-y-3 text-sm">
              {ficha.direcciones.map((d) => (
                <li key={d.id}>
                  <div className="text-tinta">
                    {d.nombre_destinatario}
                    {d.es_principal ? (
                      <span className="ml-2 rounded-full border border-linea bg-crema px-2 py-0.5 text-xs text-gris">
                        Principal
                      </span>
                    ) : null}
                  </div>
                  <div className="text-gris">{d.calle}</div>
                  <div className="text-gris">{`${d.ciudad}, ${d.estado}, CP ${d.cp}`}</div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section aria-labelledby="ficha-pedidos">
        <h2 id="ficha-pedidos" className="mb-3 font-serif text-lg text-tinta">
          Pedidos ({pedidos.length})
        </h2>
        {hayDeInvitada ? (
          <p className="mb-3 text-xs text-gris">
            Los marcados «como invitada» los hizo sin entrar a su cuenta, con su mismo correo o teléfono.
          </p>
        ) : null}
        {pedidos.length === 0 ? (
          <p className="text-sm text-gris">Todavía no tiene pedidos.</p>
        ) : (
          <TablaPedidosPanel pedidos={pedidos} />
        )}
      </section>
    </div>
  );
}
