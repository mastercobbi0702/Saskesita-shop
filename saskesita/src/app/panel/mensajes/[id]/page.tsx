import Link from "next/link";
import { notFound } from "next/navigation";
import { Conversacion } from "@/components/chat/Conversacion";
import { requiereRol } from "@/lib/auth/roles";
import { textoResuelta } from "@/lib/chat/bandeja";
import { leerConversacionPanel } from "@/lib/chat/leer";
import { vistaDePanel } from "@/lib/chat/vista";
import { obtenerConfigCheckout } from "@/lib/datos/config-publica";
import { EncabezadoPanel } from "../../_componentes/etiquetas";
import { Resolver } from "./_componentes/resolver";

/**
 * Una conversación del panel (diseño 5.4). El servidor lee los 50 mensajes más nuevos sin marcarlos leídos:
 * los marca `Conversacion` cuando ya está a la vista (así el prefetch de un enlace no los marca). Con la tienda
 * apagada la caja no sale (`apagada`), pero «Marcar como resuelta» sí. La clienta, sus pedidos y «Ver ficha»
 * (solo la administradora) van al lado; abajo en el celular.
 */
function Dato({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-gris">{etiqueta}</dt>
      <dd className="break-all text-tinta">{children}</dd>
    </div>
  );
}

export default async function PaginaConversacion({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ pedido?: string | string[] }>;
}) {
  const personal = await requiereRol(["administradora", "auxiliar"]);
  const { id } = await params;
  const { pedido } = await searchParams;

  const [c, config] = await Promise.all([leerConversacionPanel(id), obtenerConfigCheckout()]);
  if (!c) notFound();

  const { conversacion, clienta } = c;
  const nombre = clienta.nombre ?? (clienta.invitada ? "Invitada" : "Clienta");
  const tipo = clienta.invitada ? "Invitada" : "Con cuenta";
  const pedidos = c.pedidos.map((p) => ({ valor: p.id, etiqueta: p.numero }));
  // Solo uno de sus pedidos: la página nunca toma de la URL algo que no sea de esta conversación.
  const pedidoInicial = typeof pedido === "string" && pedidos.some((p) => p.valor === pedido) ? pedido : null;

  return (
    <div>
      {/* Navegación dura a propósito: el layout vuelve a contar «Mensajes, N sin leer» (diseño 7; con <Link> se
          quedaba la N de antes, porque una navegación suave no vuelve a pintar el layout compartido). */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- la navegación dura es el arreglo (A2) */}
      <a href="/panel/mensajes" className="mb-4 inline-block text-sm text-dorado-osc hover:underline">
        ← Volver a Mensajes
      </a>
      <EncabezadoPanel titulo={nombre} subtitulo={tipo} />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        <section aria-labelledby="titulo-conversacion" className="min-w-0 rounded-md border border-linea bg-white p-4 md:p-6">
          <h2 id="titulo-conversacion" className="sr-only">
            Conversación
          </h2>
          <div className="mb-4">
            {conversacion.estado === "resuelta" ? (
              <p className="text-sm text-gris">{textoResuelta(conversacion)}</p>
            ) : (
              <Resolver conversacionId={conversacion.id} />
            )}
          </div>
          <Conversacion
            clave={{ lado: "panel", conversacionId: conversacion.id }}
            inicial={vistaDePanel(c)}
            pedidos={pedidos}
            pedidoInicial={pedidoInicial}
            apagada={!config.pedidoConfiableActivo}
          />
        </section>

        <aside className="space-y-4">
          <section aria-labelledby="titulo-clienta" className="rounded-md border border-linea bg-white p-5">
            <h2 id="titulo-clienta" className="mb-3 font-serif text-lg text-tinta">
              Clienta
            </h2>
            <dl className="space-y-2 text-sm">
              <Dato etiqueta="Nombre">{nombre}</Dato>
              <Dato etiqueta="Correo">{clienta.email ?? "—"}</Dato>
              <Dato etiqueta="Teléfono">{clienta.telefono ?? "—"}</Dato>
              <Dato etiqueta="Tipo">{tipo}</Dato>
            </dl>
            {personal.rol === "administradora" && clienta.cliente_id ? (
              <Link
                href={`/panel/clientes/${clienta.cliente_id}`}
                className="mt-3 inline-block text-sm text-dorado-osc hover:underline"
              >
                Ver ficha
              </Link>
            ) : null}
          </section>

          <section aria-labelledby="titulo-sus-pedidos" className="rounded-md border border-linea bg-white p-5">
            <h2 id="titulo-sus-pedidos" className="mb-3 font-serif text-lg text-tinta">
              Sus pedidos
            </h2>
            {c.pedidos.length === 0 ? (
              <p className="text-sm text-gris">No tiene pedidos.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {c.pedidos.map((p) => (
                  <li key={p.id}>
                    <Link href={`/panel/pedidos/${p.id}`} className="font-mono text-dorado-osc hover:underline">
                      {p.numero}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
