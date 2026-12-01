import Boton from "@/components/ui/Boton";
import { enlaceWhatsApp } from "@/lib/contacto";

/** Sin enlace vigente ni sesión de la dueña: nada del pedido, solo cómo recuperarlo. */
export function SinAcceso({ numero, whatsapp }: { numero: string; whatsapp: string | null }) {
  const wa = enlaceWhatsApp(whatsapp, `Hola, necesito el enlace de mi pedido ${numero}.`);
  return (
    <div className="mx-auto max-w-[520px] px-4 py-12 text-center sm:px-7">
      <h1 className="font-serif text-[26px] text-tinta">Tu pedido {numero}</h1>
      <p className="mt-3 text-gris">
        Para ver tu pedido, abre el enlace que te enviamos por correo o recupéralo con tu número de pedido y tu
        correo.
      </p>
      <Boton href={`/pedido/recuperar?numero=${encodeURIComponent(numero)}`} className="mt-7">
        Recuperar mi enlace
      </Boton>
      {wa ? (
        <p className="mt-5 text-[13.5px] text-gris">
          ¿No te llega el correo?{" "}
          <a href={wa} target="_blank" rel="noopener noreferrer" className="underline">
            Escríbenos por WhatsApp
          </a>
          .
        </p>
      ) : null}
    </div>
  );
}
