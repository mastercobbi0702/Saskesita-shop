import Link from "next/link";
import { requiereRol } from "@/lib/auth/roles";
import {
  cargarRondas,
  pedidosConExistenciaFuera,
  pedidosConPreventaCaida,
  reembolsosPorAnular,
} from "@/lib/datos/comprobantes-admin";
import { numerosConMismoArchivo } from "@/lib/datos/revision-rapida";
import { crearClienteAdmin } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { AvisoTrasRecarga } from "../../_componentes/aviso-tras-recarga";
import { AccionesRonda } from "../_componentes/acciones-ronda";
import { TarjetaRonda } from "../_componentes/tarjeta-ronda";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ENLACE = "inline-flex min-h-11 items-center text-sm text-gris hover:text-tinta";

/**
 * Revisión rápida (spec panel-hoy §3): una ronda por pantalla, la más vieja
 * primero. Al aprobar o rechazar, la recarga dura (bug de Next #86055) trae la
 * siguiente; el foco va al h1 y un role="status" dice lo que se hizo.
 */
export default async function RevisionRapida({
  searchParams,
}: {
  searchParams: Promise<{ pedido?: string; i?: string }>;
}) {
  const admin = await requiereRol(["administradora", "auxiliar"]);
  const sp = await searchParams;
  const pedidoId = sp.pedido && UUID.test(sp.pedido) ? sp.pedido : undefined;
  const sb = await createClient();
  const carga = await cargarRondas(sb, "por-revisar", 0, pedidoId);

  const encabezado = (
    <nav aria-label="Revisión rápida" className="mb-3 flex items-center justify-between">
      <Link href="/panel" prefetch={false} className={ENLACE}>
        ← Hoy
      </Link>
      <Link href="/panel/validacion-pagos" prefetch={false} className={ENLACE}>
        Ver la lista
      </Link>
    </nav>
  );

  if (!carga.ok) {
    return (
      <div>
        {encabezado}
        <h1 tabIndex={-1} className="font-serif text-xl text-tinta">
          Revisión rápida
        </h1>
        <p role="alert" className="mt-3 text-sm text-rojo">
          No se pudieron cargar los comprobantes. Recarga la página.
        </p>
      </div>
    );
  }

  const i = Math.min(Math.max(0, Number(sp.i ?? 0) || 0), Math.max(0, carga.filas.length - 1));
  const fila = carga.filas[i];
  if (!fila) {
    return (
      <div>
        {encabezado}
        <h1 tabIndex={-1} className="font-serif text-xl text-tinta">
          Revisión rápida
        </h1>
        <AvisoTrasRecarga sufijo="no queda ninguno" />
        <p className="mt-3 text-sm text-gris">Todo al día ✦ No hay comprobantes por revisar.</p>
      </div>
    );
  }

  const numeros = fila.mismo_sha_otro_pedido ? await numerosConMismoArchivo(sb, fila) : [];
  // B4-bis T15: el reembolso «por transferir» que aprobar anularía (cliente de servicio: ya pasó requiereRol).
  const porAnular = await reembolsosPorAnular(crearClienteAdmin(), [fila.pago_id]);
  // B4-bis T18b: con lo de existencia fuera, «registrar y compensar» no aplica.
  const conExistenciaFuera = await pedidosConExistenciaFuera(crearClienteAdmin(), [fila.pedido_id]);
  // B7-ter T1 (D-d): el saldo de una preventa que venció, con el pedido vivo con lo de existencia.
  const conPreventaCaida = await pedidosConPreventaCaida(crearClienteAdmin(), [fila.pedido_id]);
  const siguiente = i + 1 < carga.filas.length ? `?${pedidoId ? `pedido=${pedidoId}&` : ""}i=${i + 1}` : null;

  return (
    <div>
      {encabezado}
      <h1 tabIndex={-1} className="font-serif text-xl text-tinta">
        Comprobante {i + 1} de {carga.total} · {fila.numero}
      </h1>
      <AvisoTrasRecarga sufijo={`quedan ${carga.total}`} />
      <ul className="mt-3">
        {/* key por pago: «Siguiente →» y la relectura al volver a la pestaña son navegaciones suaves
            dentro de esta misma página; sin key, React conservaría el estado de AccionesRonda (abierto,
            «¿el monto coincide?», monto recibido, motivo) y lo aplicaría a OTRA ronda: «Confirmar
            aprobación» aprobaría ese pago con el monto capturado para el anterior. */}
        <TarjetaRonda key={fila.pago_id} fila={fila} numerosMismoArchivo={numeros}>
          <AccionesRonda
            fila={fila}
            tardio={false}
            esAdministradora={admin.rol === "administradora"}
            motivoNoReactivable={null}
            avisoTrasRecarga
            reembolsoPorAnular={porAnular.get(fila.pago_id)}
            existenciaFuera={conExistenciaFuera.has(fila.pedido_id)}
            saldoCaido={fila.concepto === "saldo" && conPreventaCaida.has(fila.pedido_id)}
            adelantadoEnSaldo={conPreventaCaida.get(fila.pedido_id) === true}
          />
        </TarjetaRonda>
      </ul>
      {siguiente ? (
        <p className="mt-3 text-right">
          <Link href={siguiente} prefetch={false} className={ENLACE}>
            Siguiente →
          </Link>
        </p>
      ) : null}
    </div>
  );
}
