import Link from "next/link";
import { requiereRol } from "@/lib/auth/roles";
import { listarEtiquetasAdmin } from "@/lib/datos/etiquetas-admin";
import { validarPortada } from "@/lib/portada/marquesina";
import { createClient } from "@/lib/supabase/server";
import { EncabezadoPanel } from "../_componentes/etiquetas";
import { EditorMarquesina } from "./_componentes/editor-marquesina";
import { ElegirDestacado } from "./_componentes/elegir-destacado";

/**
 * «Portada» (spec panel-hoy §5): la marquesina de avisos, el producto destacado
 * del héroe y las series que salen en la portada (se eligen y ordenan en Series, 7a).
 */
export default async function PaginaPortada() {
  await requiereRol(["administradora"]);

  const supabase = await createClient();
  const [portada, productos, series] = await Promise.all([
    supabase.from("configuracion").select("valor").eq("clave", "portada").maybeSingle(),
    supabase
      .from("productos")
      .select("id, nombre, imagenes, destacado_portada")
      .eq("estado", "activo")
      .order("creado_en", { ascending: false }),
    listarEtiquetasAdmin("franquicias"),
  ]);

  const leida = validarPortada(portada.data?.valor ?? { marquesina: [] });
  const conFoto = (productos.data ?? []).filter((p) => p.imagenes.length > 0);
  const actual = conFoto.find((p) => p.destacado_portada)?.id ?? null;
  const enPortada = series.filter((s) => s.activo && s.enPortada);

  return (
    <div className="max-w-3xl">
      <EncabezadoPanel
        titulo="Portada"
        subtitulo="Lo primero que ven las clientas: avisos, producto destacado y series."
      />

      {portada.error || productos.error ? (
        <p role="alert" className="mb-4 rounded-[10px] border border-rojo/40 bg-[#fbedec] px-4 py-3 text-sm text-[#9a4a4a]">
          No se pudo leer todo lo de la portada. Recarga la página antes de guardar.
        </p>
      ) : null}

      <EditorMarquesina inicial={leida.ok ? leida.valor.marquesina : []} />
      <ElegirDestacado candidatos={conFoto.map(({ id, nombre }) => ({ id, nombre }))} actual={actual} />

      <section aria-labelledby="series-titulo" className="mb-6 rounded-md border border-linea bg-white p-6">
        <h2 id="series-titulo" className="font-serif text-lg text-tinta">
          Colecciones por serie
        </h2>
        <p className="mb-4 mt-1 text-xs text-gris">
          Salen en la portada en este orden. Se eligen y se ordenan en Series, con «Mostrar en la portada» y «Orden».
        </p>
        {enPortada.length > 0 ? (
          <ol className="mb-4 list-decimal space-y-1 pl-5 text-sm text-tinta">
            {enPortada.map((s) => (
              <li key={s.id}>{s.nombre}</li>
            ))}
          </ol>
        ) : (
          <p className="mb-4 text-sm text-gris">Ninguna serie está marcada para la portada.</p>
        )}
        <Link
          prefetch={false}
          href="/panel/series"
          className="inline-flex min-h-11 items-center rounded-full border border-dorado bg-white px-4 text-sm text-dorado-osc transition-colors hover:bg-[#fdf6ea]"
        >
          Elegir y ordenar en Series
        </Link>
      </section>
    </div>
  );
}
