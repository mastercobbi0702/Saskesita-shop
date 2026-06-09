import { requiereRol } from "@/lib/auth/roles";
import { Proximamente } from "../_componentes/proximamente";

export default async function PaginaEnvios() {
  await requiereRol(["administradora", "auxiliar"]);

  return (
    <Proximamente
      titulo="Envíos"
      emoji="🚚"
      descripcion="Aquí podrás preparar envíos, asignar paquetería y registrar guías de seguimiento. Estamos trabajando en ello."
    />
  );
}
