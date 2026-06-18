# Política de seguridad

Gracias por ayudar a mantener seguro a Saskesita y a sus usuarios. Tomamos en
serio las vulnerabilidades de seguridad y agradecemos la divulgación
responsable.

## Cómo reportar una vulnerabilidad

Por favor **NO abras un issue público** ni la comentes en un PR para reportar
una vulnerabilidad de seguridad. Repórtala de forma privada por uno de estos
canales:

1. **GitHub Security Advisories** (preferido): en la pestaña
   _Security → Report a vulnerability_ del repositorio.
2. **Correo electrónico**: cobbichesse@gmail.com.

Incluye, en la medida de lo posible:

- Una descripción del problema y su impacto potencial.
- Pasos para reproducirlo (prueba de concepto, peticiones, capturas).
- Versión, rama o commit afectado.
- Cualquier mitigación temporal que conozcas.

## Alcance

Entra en alcance todo lo que viva en este repositorio y la aplicación que de él
se despliega, en particular:

- La aplicación Next.js en `saskesita/` (rutas, Server Actions, API).
- La configuración de Supabase y las políticas RLS.
- La gestión de sesiones, autenticación y autorización.
- La conciliación de pagos y los flujos de dinero.

Quedan **fuera de alcance**: ataques de ingeniería social, denegación de
servicio por fuerza bruta, vulnerabilidades en dependencias de terceros sin un
exploit demostrable en Saskesita, y hallazgos en servicios alojados por
terceros (Supabase, Vercel, etc.), que deben reportarse a esos proveedores.

## Tiempos de respuesta

- **Acuse de recibo:** dentro de las **72 horas** siguientes al reporte.
- **Evaluación inicial:** dentro de los **7 días** naturales.
- **Resolución:** según severidad. Priorizamos las vulnerabilidades críticas y
  te mantendremos al tanto del avance hasta el cierre.

## Divulgación responsable

Te pedimos que nos des un plazo razonable para corregir el problema antes de
hacerlo público. No realices pruebas que degraden el servicio, accedas a datos
de otros usuarios ni modifiques información que no sea de prueba. Actuando de
buena fe, no emprenderemos acciones legales por la investigación reportada.

Gracias por tu colaboración.
