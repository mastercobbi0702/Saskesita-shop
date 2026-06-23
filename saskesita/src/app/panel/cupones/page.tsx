import { requiereRol } from "@/lib/auth/roles";
import { listarCupones } from "@/lib/datos/cupones-admin";
import { EncabezadoPanel } from "../_componentes/etiquetas";
import { GestorCupones } from "./_componentes/gestor-cupones";

/**
 * Gestión de cupones de descuento. Solo administradora: crear/editar/activar/
 * borrar códigos canjeables en el checkout (solo en pedidos de contado).
 */
export default async function PaginaCupones() {
  await requiereRol(["administradora"]);

  const cupones = await listarCupones();

  return (
    <div>
      <EncabezadoPanel
        titulo="Cupones"
        subtitulo="Códigos de descuento para el checkout (no aplican a preventas)"
      />
      <GestorCupones cupones={cupones} />
    </div>
  );
}
