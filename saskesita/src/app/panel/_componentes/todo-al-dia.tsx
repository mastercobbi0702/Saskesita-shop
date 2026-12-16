import Image from "next/image";
import { textoResumen, type ResumenHoy } from "@/lib/hoy/tareas";

/** Estado vacío de «Hoy» (spec panel-hoy §1): la mascota celebrando (pose 05) y el resumen del día. */
export function TodoAlDia({ resumen }: { resumen: ResumenHoy | null }) {
  return (
    <section
      aria-labelledby="todo-al-dia"
      className="flex flex-col items-center rounded-[10px] border border-linea bg-white p-8 text-center"
    >
      <Image src="/stickers/saskesita-05.png" alt="" width={120} height={120} />
      <h2 id="todo-al-dia" className="mt-3 font-serif text-xl text-tinta">
        Todo al día ✦
      </h2>
      <p className="mt-1 text-sm text-gris">{textoResumen(resumen)}</p>
    </section>
  );
}
