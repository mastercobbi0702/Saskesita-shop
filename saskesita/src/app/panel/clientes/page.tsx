import { requiereRol } from "@/lib/auth/roles";
import { Proximamente } from "../_componentes/proximamente";

export default async function PaginaClientes() {
  await requiereRol(["administradora"]);

  return (
    <Proximamente
      titulo="Clientes"
      emoji="👥"
      descripcion="Aquí verás la base de clientes, su historial de pedidos y sus saldos a favor. Estamos trabajando en ello."
    />
  );
}
