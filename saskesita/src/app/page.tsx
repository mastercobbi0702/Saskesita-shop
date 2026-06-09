import Link from "next/link";
import Header from "@/components/tienda/Header";
import Footer from "@/components/tienda/Footer";
import TarjetaProducto, { type Producto } from "@/components/tienda/TarjetaProducto";
import EncabezadoSeccion from "@/components/ui/EncabezadoSeccion";
import Boton from "@/components/ui/Boton";

/** Productos de la sección "Novedades" (datos de ejemplo, como en la maqueta). */
const NOVEDADES: Producto[] = [
  { id: "naruto", emoji: "🎎", categoria: "Figura", nombre: "Naruto Uzumaki", precio: "499.00" },
  { id: "totoro", emoji: "🧸", categoria: "Peluche", nombre: "Totoro Suave", precio: "350.00" },
  {
    id: "sonny-angel",
    emoji: "🎁",
    categoria: "Blind box",
    nombre: "Sonny Angel · Serie",
    precio: "280.00",
    preventa: true,
    anticipo: "anticipo 50%",
  },
  { id: "chainsaw", emoji: "📚", categoria: "Manga", nombre: "Chainsaw Man · Vol. 1", precio: "199.00" },
];

/** Productos de la sección "En preventa" (datos de ejemplo, como en la maqueta). */
const PREVENTAS: Producto[] = [
  {
    id: "goku",
    emoji: "🐉",
    categoria: "Figura",
    nombre: "Goku Ultra",
    precio: "890.00",
    preventa: true,
    anticipo: "anticipo 30%",
  },
  {
    id: "sakura",
    emoji: "🌸",
    categoria: "Ternurín",
    nombre: "Sakura Edición",
    precio: "240.00",
    preventa: true,
    anticipo: "anticipo 50%",
  },
  {
    id: "hoodie",
    emoji: "👘",
    categoria: "Ropa",
    nombre: "Hoodie Kawaii",
    precio: "520.00",
    preventa: true,
    anticipo: "anticipo 50%",
  },
  {
    id: "caja-japonesa",
    emoji: "🍙",
    categoria: "Snack",
    nombre: "Caja Japonesa",
    precio: "310.00",
    preventa: true,
    anticipo: "anticipo 100%",
  },
];

/** Categorías destacadas de la franja "Por categoría". */
const CATEGORIAS_DESTACADAS: { emoji: string; nombre: string; href: string }[] = [
  { emoji: "🎎", nombre: "Figuras", href: "#" },
  { emoji: "🧸", nombre: "Peluches", href: "#" },
  { emoji: "🎁", nombre: "Blind box", href: "#" },
  { emoji: "🍡", nombre: "Snacks", href: "#" },
];

/** Bloques de la franja de confianza. */
const CONFIANZA: { titulo: string; texto: string }[] = [
  {
    titulo: "Envío a todo México",
    texto: "Estafeta, FedEx y Correos · gratis desde $5,000",
  },
  {
    titulo: "Pagos seguros",
    texto: "Tarjeta, MSI, OXXO, SPEI y transferencia",
  },
  {
    titulo: "Atención cercana",
    texto: "Te acompañamos por WhatsApp en cada pedido",
  },
];

export default function Home() {
  return (
    <>
      <Header />

      <main className="flex-1">
        {/* HERO */}
        <section className="overflow-hidden border-b border-linea bg-[linear-gradient(135deg,var(--rosa-suave)_0%,var(--crema)_55%,var(--beige)_130%)]">
          <div className="mx-auto flex min-h-[430px] max-w-[1180px] flex-col items-center gap-10 px-7 py-[30px] text-center md:flex-row md:text-left">
            <div className="md:flex-[1.05]">
              {/* Guiño tierno de marca (Camino A) — sin fuentes nuevas, en cursiva */}
              <span className="mb-3 inline-block italic text-rosa-vivo">
                hecho con cariño ♥
              </span>
              <div className="mb-4 font-sans text-xs uppercase tracking-[0.3em] text-dorado-osc">
                Coleccionables japoneses · Acapulco
              </div>
              <h1 className="mb-[18px] font-serif text-[38px] font-semibold leading-[1.12] md:text-[52px]">
                Piezas que se <em className="italic text-rosa-palo">atesoran</em>,
                <br />
                elegidas con cariño.
              </h1>
              <p className="mx-auto mb-7 max-w-[430px] text-base text-gris md:mx-0">
                Figuras, blind box, peluches y más, directo de Japón a tu
                colección. Preventas, envíos a todo México y atención de verdad.
              </p>
              <Boton href="#" variante="solido">
                Ver catálogo
              </Boton>
            </div>

            {/* Marco destacado */}
            <div className="flex justify-center md:flex-[0.95]">
              <div className="relative flex h-[360px] w-[330px] items-center justify-center border border-dorado bg-white/45 before:absolute before:inset-[10px] before:border before:border-[rgba(201,168,106,0.4)] before:content-['']">
                <span className="text-[120px] [filter:saturate(.9)]">🎎</span>
                <span className="absolute -bottom-px -left-px -right-px bg-tinta px-2 py-[7px] text-center text-[11px] uppercase tracking-[0.2em] text-[#F4ECE0]">
                  Colección destacada
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* NOVEDADES */}
        <section className="py-16">
          <div className="mx-auto max-w-[1180px] px-7">
            <EncabezadoSeccion kicker="Recién llegado" titulo="Novedades" />
            <div className="grid grid-cols-2 gap-[26px] md:grid-cols-4">
              {NOVEDADES.map((producto) => (
                <TarjetaProducto key={producto.id} producto={producto} />
              ))}
            </div>
          </div>
        </section>

        {/* POR CATEGORÍA */}
        <section className="bg-rosa-suave py-16">
          <div className="mx-auto max-w-[1180px] px-7">
            <EncabezadoSeccion kicker="Explora" titulo="Por categoría" />
            <div className="grid grid-cols-2 gap-[18px] md:grid-cols-4">
              {CATEGORIAS_DESTACADAS.map((categoria) => (
                <Link
                  key={categoria.nombre}
                  href={categoria.href}
                  className="border border-linea bg-crema px-[18px] py-[34px] text-center transition-colors duration-200 hover:bg-white"
                >
                  <div className="text-[40px]">{categoria.emoji}</div>
                  <div className="mt-3 font-serif text-[18px]">{categoria.nombre}</div>
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* EN PREVENTA */}
        <section className="py-16">
          <div className="mx-auto max-w-[1180px] px-7">
            <EncabezadoSeccion kicker="Aparta la tuya" titulo="En preventa" />
            <div className="grid grid-cols-2 gap-[26px] md:grid-cols-4">
              {PREVENTAS.map((producto) => (
                <TarjetaProducto key={producto.id} producto={producto} />
              ))}
            </div>
          </div>
        </section>

        {/* FRANJA DE CONFIANZA */}
        <div className="mx-auto max-w-[1180px] px-7">
          <div className="grid grid-cols-1 gap-[30px] border-y border-linea py-[50px] text-center md:grid-cols-3">
            {CONFIANZA.map((bloque) => (
              <div key={bloque.titulo}>
                <div className="text-[26px] text-rosa-vivo">♥</div>
                <h4 className="mb-1 mt-2 font-serif text-[17px]">{bloque.titulo}</h4>
                <p className="text-[13px] text-gris">{bloque.texto}</p>
              </div>
            ))}
          </div>
        </div>
      </main>

      <Footer />
    </>
  );
}
