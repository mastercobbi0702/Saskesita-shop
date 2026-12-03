import type { Filtros } from "@/lib/catalogo/filtros";
import type { ResultadoCatalogo } from "@/lib/catalogo/resultado";

/** Estado vacío del catálogo (Sección 6 §2.3). La Tarea 10 suma mascota y sugerencias. */
export default function EstadoVacio({
  f,
}: {
  f: Filtros;
  resultado: ResultadoCatalogo;
  enTodo: number;
}) {
  return (
    <p className="py-20 text-center text-gris">
      {f.q
        ? `No encontramos productos para «${f.exacto ? `"${f.q}"` : f.q}».`
        : "No hay productos que coincidan con estos filtros."}
    </p>
  );
}
