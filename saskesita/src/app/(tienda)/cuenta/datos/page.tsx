import type { Metadata } from "next";
import { listarMisDirecciones, obtenerMiCliente } from "@/lib/datos/cuenta";
import { obtenerUsuario } from "@/lib/auth/session";
import { FormDatos } from "../_componentes/form-datos";
import { BotonQuitarDireccion } from "../_componentes/boton-quitar-direccion";

export const metadata: Metadata = {
  title: "Mis datos · Saskesita",
};

/** Capitaliza el nombre del proveedor de login (google → Google). */
function proveedorLegible(p: string | null): string | null {
  if (!p) return null;
  return p.charAt(0).toUpperCase() + p.slice(1);
}

export default async function DatosPage() {
  const [cliente, direcciones, usuario] = await Promise.all([
    obtenerMiCliente(),
    listarMisDirecciones(),
    obtenerUsuario(),
  ]);

  const correo = cliente?.email ?? usuario?.email ?? "";
  const proveedor = proveedorLegible(cliente?.proveedor_login ?? null);

  // Las direcciones principales se muestran primero.
  const ordenadas = [...direcciones].sort(
    (a, b) => Number(b.es_principal) - Number(a.es_principal),
  );

  return (
    <>
      <h1 className="font-serif text-[38px] font-medium italic text-tinta">
        Mis datos
      </h1>
      <p className="mb-6 mt-1 text-sm text-gris">
        Mantén tu información al día para que tus envíos y avisos lleguen sin
        problema.
      </p>

      {/* DATOS PERSONALES */}
      <section className="mb-[26px] rounded-[16px] border border-linea bg-white px-8 py-[30px]">
        <div className="mb-[6px] flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-serif text-[21px] font-medium italic text-tinta">
            Datos personales
          </h2>
          {proveedor ? (
            <span className="inline-flex items-center gap-[10px] rounded-full border border-linea bg-crema px-4 py-2 text-[13px] text-[#4a463f]">
              <span className="h-2 w-2 rounded-full bg-verde" aria-hidden />
              Conectado con <span className="font-semibold">{proveedor}</span>
            </span>
          ) : null}
        </div>
        <p className="mb-[22px] text-[13px] text-gris">
          Edita tu nombre y teléfono. Tu correo está vinculado a tu inicio de
          sesión y no puede modificarse aquí.
        </p>
        <FormDatos
          nombreInicial={cliente?.nombre ?? ""}
          telefonoInicial={cliente?.telefono ?? ""}
          correo={correo}
          proveedor={proveedor}
        />
      </section>

      {/* DIRECCIONES */}
      <section className="mb-[26px] rounded-[16px] border border-linea bg-white px-8 py-[30px]">
        <h2 className="mb-[6px] font-serif text-[21px] font-medium italic text-tinta">
          Mis direcciones
        </h2>
        <p className="mb-[22px] text-[13px] text-gris">
          {ordenadas.length > 0
            ? "Estas son las direcciones que has usado en tus envíos (guardamos hasta 10)."
            : "Aún no tienes direcciones guardadas. Cuando compres con tu cuenta, guardamos la dirección de envío (hasta 10)."}
        </p>

        {ordenadas.length > 0 ? (
          <div className="grid gap-5 md:grid-cols-2">
            {ordenadas.map((dir) => (
              <div
                key={dir.id}
                className={`relative rounded-[12px] border bg-white px-6 py-[22px] ${
                  dir.es_principal
                    ? "border-dorado shadow-[inset_0_0_0_1px_rgba(201,168,106,.25)]"
                    : "border-linea"
                }`}
              >
                {dir.es_principal ? (
                  <span className="absolute right-5 top-[18px] rounded-full bg-dorado px-[11px] py-1 text-[10px] uppercase tracking-[0.16em] text-tinta">
                    Principal
                  </span>
                ) : null}
                <div className="mb-[6px] font-serif text-[17px] text-tinta">
                  {dir.nombre_destinatario}
                </div>
                <p className="mb-[2px] text-[13.5px] text-[#4a463f]">
                  {dir.calle}
                </p>
                <p className="mb-[2px] text-[13.5px] text-[#4a463f]">
                  C.P. {dir.cp}
                </p>
                <p className="mb-[2px] text-[13.5px] text-[#4a463f]">
                  {dir.ciudad}, {dir.estado}
                </p>
                {dir.telefono ? (
                  <p className="text-[13.5px] text-gris">Tel. {dir.telefono}</p>
                ) : null}
                <BotonQuitarDireccion id={dir.id} calle={dir.calle} />
              </div>
            ))}
          </div>
        ) : null}
      </section>

      {/* CUENTA */}
      <section className="rounded-[16px] border border-linea bg-white px-8 py-[30px]">
        <h2 className="mb-[6px] font-serif text-[21px] font-medium italic text-tinta">
          Cuenta
        </h2>
        <p className="text-[13px] text-gris">
          Puedes cerrar tu sesión desde el menú lateral. Para solicitar la
          eliminación de tu cuenta y tus datos conforme a nuestro Aviso de
          Privacidad, escríbenos.
        </p>
      </section>
    </>
  );
}
