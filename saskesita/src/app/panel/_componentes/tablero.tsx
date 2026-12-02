import Link from "next/link";
import type { Semaforo } from "@/lib/comprobantes/revision";
import type { SeccionTablero } from "@/lib/datos/tablero-admin";

const PUNTO: Record<Semaforo, string> = {
  normal: "bg-linea",
  ambar: "bg-dorado",
  rojo: "bg-rojo",
};

// Etiqueta visible: el color del punto solo no basta (WCAG 1.4.1 y 1.4.11; bg-dorado da ~2.3:1).
const LEIDO: Record<Semaforo, string> = {
  normal: "",
  ambar: " (atención)",
  rojo: " (urgente)",
};

const TONO: Record<Semaforo, string> = {
  normal: "",
  ambar: "text-dorado-osc",
  rojo: "text-[#9a4a4a]",
};

const MAXIMO = 8;

/** «Tareas de hoy» (spec §8.3): una tarjeta por tarea, los rojos primero. */
export function Tablero({ secciones }: { secciones: SeccionTablero[] }) {
  return (
    <section aria-labelledby="tablero-titulo" className="mt-8">
      <h2 id="tablero-titulo" className="font-serif text-xl text-tinta">
        Tareas de hoy
      </h2>
      <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-2">
        {secciones.map((s) => (
          <section
            key={s.clave}
            aria-labelledby={`tarea-${s.clave}`}
            data-tarea={s.clave}
            className="rounded-md border border-linea bg-white p-5"
          >
            <header className="mb-3 flex items-baseline justify-between gap-2">
              <h3 id={`tarea-${s.clave}`} className="font-serif text-lg text-tinta">
                {s.titulo}
              </h3>
              <Link href={s.href} className="text-xs text-rosa-osc underline">
                Ver todo<span className="sr-only">: {s.titulo}</span>
              </Link>
            </header>
            {!s.carga.ok ? (
              <p role="alert" className="text-sm text-[#9a4a4a]">
                No se pudo cargar esta tarea. Recarga la página.
              </p>
            ) : s.carga.elementos.length === 0 ? (
              <p className="text-sm text-gris">Nada pendiente.</p>
            ) : (
              <ul className="space-y-2">
                {s.carga.elementos.slice(0, MAXIMO).map((e, i) => (
                  <li key={`${e.numero}-${i}`} data-semaforo={e.semaforo} className="flex items-start gap-2 text-sm">
                    <span aria-hidden="true" className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${PUNTO[e.semaforo]}`} />
                    <span>
                      {e.pedidoId ? (
                        <Link href={`/panel/pedidos/${e.pedidoId}`} className="text-tinta hover:text-rosa-vivo">
                          Pedido #{e.numero}
                        </Link>
                      ) : null}{" "}
                      <span className="text-gris">{e.detalle}</span>
                      {LEIDO[e.semaforo] ? <span className={TONO[e.semaforo]}>{LEIDO[e.semaforo]}</span> : null}
                    </span>
                  </li>
                ))}
                {s.carga.elementos.length > MAXIMO ? (
                  <li className="text-xs text-gris">y {s.carga.elementos.length - MAXIMO} más…</li>
                ) : null}
              </ul>
            )}
          </section>
        ))}
      </div>
    </section>
  );
}
