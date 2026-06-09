import { requiereRol } from "@/lib/auth/roles";
import { Proximamente } from "../_componentes/proximamente";

export default async function PaginaConfiguracion() {
  await requiereRol(["administradora"]);

  return (
    <Proximamente
      titulo="Configuración"
      emoji="⚙️"
      descripcion="Aquí podrás ajustar tarifas de envío, datos bancarios, umbrales y textos legales. Estamos trabajando en ello."
    />
  );
}
