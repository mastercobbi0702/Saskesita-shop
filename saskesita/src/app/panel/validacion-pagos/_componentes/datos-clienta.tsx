import Link from "next/link";
import { whatsappDe } from "@/lib/comprobantes/revision";
import type { ContactoFila } from "@/lib/datos/comprobantes-admin";
import { BadgeEstado } from "../../_componentes/etiquetas";

/** Encabezado de cada tarjeta: pedido, nombre, correo, teléfono con WhatsApp y estado real. */
export function DatosClienta({ fila }: { fila: ContactoFila }) {
  const wa = whatsappDe(fila.telefono);
  return (
    <div className="mb-3 flex items-start justify-between gap-4">
      <div>
        <p className="font-serif text-lg text-tinta">
          <Link href={`/panel/pedidos/${fila.pedido_id}`} className="hover:underline">
            Pedido #{fila.numero.replace(/^#+/, "")}
          </Link>
        </p>
        <p className="text-sm text-tinta">{fila.destinatario ?? "Sin nombre"}</p>
        <p className="text-xs text-gris">
          {fila.es_invitado ? "Invitada" : "Con cuenta"} · {fila.email}
        </p>
        {fila.telefono ? (
          <p className="text-xs text-gris">
            Tel. {fila.telefono}
            {wa ? (
              <>
                {" · "}
                <a href={wa} target="_blank" rel="noopener noreferrer" className="text-dorado-osc hover:underline">
                  WhatsApp
                </a>
              </>
            ) : null}
          </p>
        ) : null}
      </div>
      <BadgeEstado estado={fila.pedido_estado} />
    </div>
  );
}
