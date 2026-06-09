import { obtenerUsuarioAdmin } from "@/lib/auth/roles";

/**
 * Dashboard del panel (placeholder). El layout ya garantiza que el usuario es
 * personal administrativo activo, así que `admin` no será null aquí.
 */
export default async function PaginaDashboard() {
  const admin = await obtenerUsuarioAdmin();

  return (
    <div>
      <h1 className="font-serif text-2xl text-tinta">
        Hola {admin?.nombre ?? ""} 🌸 · Rol: {admin?.rol ?? ""}
      </h1>
      <p className="mt-2 text-sm text-gris">
        Este es el inicio de tu panel. Usa el menú lateral para navegar.
      </p>
    </div>
  );
}
