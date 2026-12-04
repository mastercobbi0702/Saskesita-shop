import { formatearInstante } from "@/lib/fechas";
import { requiereRol } from "@/lib/auth/roles";
import { listarSuscriptores } from "@/lib/datos/boletin-admin";
import { EncabezadoPanel } from "../_componentes/etiquetas";

/**
 * Suscriptores del boletín. Solo administradora: lista de correos captados
 * desde el pie del sitio, con su fecha y estado. Lectura simple (sin edición).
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

      <section className="rounded-md border border-linea bg-white p-6">
        {suscriptores.length === 0 ? (
          <p className="text-sm text-gris">
            Aún no hay suscriptores. El formulario de suscripción está en el pie
            de la tienda.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-sm">
              <thead>
                <tr className="border-b border-linea text-left text-xs uppercase tracking-wider text-gris">
                  <th className="px-2 py-2 font-semibold">Correo</th>
                  <th className="px-2 py-2 font-semibold">Estado</th>
                  <th className="px-2 py-2 font-semibold">Fecha</th>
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
