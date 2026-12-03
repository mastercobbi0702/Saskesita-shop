import { requiereRol } from "@/lib/auth/roles";
import { leerTareasHoy } from "@/lib/datos/hoy";
import { armarTarjetas, fechaDeHoy } from "@/lib/hoy/tareas";
import { createClient } from "@/lib/supabase/server";
import { TarjetaHoy } from "./_componentes/tarjeta-hoy";
import { TodoAlDia } from "./_componentes/todo-al-dia";

/**
 * «Hoy» (spec panel-hoy §1): reemplaza al Dashboard de números. Una bandeja de
 * tareas por urgencia y por rol con una sola RPC; las métricas viven en Reportes.
 */
export default async function PaginaHoy() {
  const admin = await requiereRol(["administradora", "auxiliar", "almacen"]);
  const lectura = await leerTareasHoy(await createClient());
  const tarjetas = lectura.ok ? armarTarjetas(lectura.tareas.colas, admin.rol) : [];

  return (
    <div>
      <header className="mb-6">
        <h1 tabIndex={-1} className="font-serif text-2xl text-tinta">
          Hoy
        </h1>
        <p className="mt-1 text-sm text-gris">
          Hola, {admin.nombre} · {fechaDeHoy()}
        </p>
      </header>

      {!lectura.ok ? (
        <p role="alert" className="rounded-md border border-rojo bg-[#fbedec] px-4 py-3 text-sm text-[#9a4a4a]">
          No se pudieron cargar las tareas de hoy. Recarga la página.
        </p>
      ) : tarjetas.length === 0 ? (
        <TodoAlDia resumen={lectura.tareas.resumen} />
      ) : (
        <ul aria-label="Tareas de hoy" className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {tarjetas.map((t) => (
            <TarjetaHoy key={t.clave} tarjeta={t} />
          ))}
        </ul>
      )}
    </div>
  );
}
