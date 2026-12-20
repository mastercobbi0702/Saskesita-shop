import { formatearInstante } from "@/lib/fechas";
import { requiereRol } from "@/lib/auth/roles";
import { listarSuscriptores } from "@/lib/datos/boletin-admin";
import { AvisoTrasRecarga } from "../_componentes/aviso-tras-recarga";
import { EncabezadoPanel } from "../_componentes/etiquetas";
import { BotonBaja } from "./_componentes/boton-baja";

/**
 * Suscriptores del boletín. Solo administradora: lista de correos captados
 * desde el pie del sitio, con su fecha y estado.
 *
 * B6 T4 (E/P-07): el sitio no envía boletines. La administradora descarga la
 * lista (cada correo con su enlace «Darme de baja») para su herramienta de
 * envío, y da de baja aquí a quien se lo pida por correo o WhatsApp (la vía «o
 * escribiéndonos» del Aviso de privacidad §6).
 */
export default async function PaginaBoletin() {
  await requiereRol(["administradora"]);

  const suscriptores = await listarSuscriptores();
  const activos = suscriptores.filter((s) => s.activo).length;

  return (
    <div>
      <EncabezadoPanel
        titulo="Boletín"
        subtitulo={`${activos} suscriptor(es) activo(s) de ${suscriptores.length}`}
      />
      {/* B7 T0, 9: «Diste de baja a {correo}.» tras la recarga dura de «Dar de baja». */}
      <AvisoTrasRecarga />

      <section
        aria-labelledby="como-enviar"
        className="mb-6 rounded-md border border-linea bg-white p-6"
      >
        <h2 id="como-enviar" className="font-serif text-lg text-tinta">
          Cómo enviar un boletín
        </h2>
        <p className="mt-2 text-sm text-gris">
          Antes de cada envío, descarga la lista y súbela completa a tu
          herramienta de envío, reemplazando la anterior. Al pie de cada boletín
          pon el enlace de baja de cada persona (columna enlace_baja): “¿Ya no
          quieres recibir el boletín? Date de baja aquí: {"{enlace_baja}"}”. Si
          alguien te pide la baja por correo o WhatsApp, búscala aquí y pulsa
          «Dar de baja».
        </p>
        <p className="mt-4">
          {/* <a> y no <Link>: es un archivo, no una página del panel. */}
          <a
            href="/panel/boletin/lista"
            download
            className="inline-flex min-h-11 items-center rounded-full border border-dorado bg-white px-4 text-sm text-dorado-osc transition-colors hover:bg-[#fdf6ea]"
          >
            Descargar la lista
          </a>
        </p>
      </section>

      <section className="rounded-md border border-linea bg-white p-6">
        {suscriptores.length === 0 ? (
          <p className="text-sm text-gris">
            Aún no hay suscriptores. El formulario de suscripción está en el pie
            de la tienda.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="border-b border-linea text-left text-xs uppercase tracking-wider text-gris">
                  <th className="px-2 py-2 font-semibold">Correo</th>
                  <th className="px-2 py-2 font-semibold">Estado</th>
                  <th className="px-2 py-2 font-semibold">Fecha</th>
                  <th className="px-2 py-2 font-semibold">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {suscriptores.map((s) => (
                  <tr key={s.id} className="border-b border-linea last:border-0">
                    <td className="px-2 py-2 text-tinta">{s.email}</td>
                    <td className="px-2 py-2">
                      {s.activo ? (
                        <span className="rounded-full bg-[#e8f3ea] px-2.5 py-0.5 text-xs text-verde">
                          Activo
                        </span>
                      ) : (
                        <span className="rounded-full bg-[#f0eef0] px-2.5 py-0.5 text-xs text-gris">
                          Baja
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-2 text-gris">
                      {formatearInstante(s.creado_en, {
                        day: "numeric",
                        month: "long",
                        year: "numeric",
                      })}
                    </td>
                    <td className="px-2 py-2">
                      <BotonBaja id={s.id} correo={s.email} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
