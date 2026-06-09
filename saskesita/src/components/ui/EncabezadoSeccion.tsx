interface PropsEncabezadoSeccion {
  /** Texto superior en mayúsculas con tracking amplio (ej. "Recién llegado"). */
  kicker: string;
  /** Título principal en serif itálico (ej. "Novedades"). */
  titulo: string;
}

/**
 * Encabezado de sección centrado, replicando `.sec-head` de las maquetas:
 * kicker en mayúsculas (dorado-osc) + título serif itálico + raya dorada.
 */
export default function EncabezadoSeccion({
  kicker,
  titulo,
}: PropsEncabezadoSeccion) {
  return (
    <div className="mb-[42px] text-center">
      <div className="font-sans text-xs uppercase tracking-[0.3em] text-dorado-osc">
        {kicker}
      </div>
      <h2 className="mt-2 font-serif text-[34px] font-medium italic">
        {titulo}
      </h2>
      <div className="mx-auto mt-4 h-px w-[54px] bg-dorado" />
    </div>
  );
}
