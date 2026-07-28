/**
 * Layout del grupo de rutas de autenticación: centra la tarjeta sobre el
 * fondo crema y aplica las fuentes de la marca.
 */
export default function LayoutAuth({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <main id="contenido" tabIndex={-1} className="flex min-h-screen flex-1 items-center justify-center bg-crema px-4 py-12">
      <div className="w-full max-w-sm">{children}</div>
    </main>
  );
}
