import { EncabezadoPanel } from "./etiquetas";

/**
 * Bloque "Próximamente" reutilizable para las secciones del panel que aún no
 * tienen funcionalidad pero están enlazadas en el menú lateral.
 */
export function Proximamente({
  titulo,
  descripcion,
  emoji = "🌸",
}: {
  titulo: string;
  descripcion: string;
  emoji?: string;
}) {
  return (
    <div>
      <EncabezadoPanel titulo={titulo} />
      <div className="rounded-md border border-dashed border-rosa-palo bg-white px-6 py-16 text-center">
        <p className="text-4xl">{emoji}</p>
        <p className="mt-4 font-serif text-lg text-tinta">Próximamente</p>
        <p className="mx-auto mt-2 max-w-md text-sm text-gris">{descripcion}</p>
      </div>
    </div>
  );
}
