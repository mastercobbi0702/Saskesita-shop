import { requiereRol } from "@/lib/auth/roles";
import { Proximamente } from "../_componentes/proximamente";

export default async function PaginaReportes() {
  await requiereRol(["administradora"]);

  return (
    <Proximamente
      titulo="Reportes"
      emoji="📊"
      descripcion="Aquí encontrarás reportes de ventas, inventario, pedidos y clientes. Estamos trabajando en ello."
    />
  );
}
