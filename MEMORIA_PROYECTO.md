# Memoria del proyecto La Justa

Actualizada el 19 de noviembre de 2026.

## Propósito y alcance

La Justa es una aplicación web progresiva para leer comandas o boletas detalladas y repartir gastos entre personas. Permite capturar una foto o elegirla desde la fototeca, revisar los consumos detectados, agregar participantes mediante alias, identificar quién pagó, asignar consumos individuales o compartidos y calcular transferencias con propina proporcional en pesos chilenos. Desde un navegador compatible se puede compartir el resumen junto con la foto.

La imagen se procesa en el dispositivo con Tesseract.js en español. La foto y las asignaciones permanecen en memoria durante la sesión. El flujo del piloto funciona sin cuentas ni base de datos central de usuarios.

## Ubicación y estado verificados

- Carpeta del proyecto: `/Volumes/Disco01/proyectos/La Justa`.
- Carpeta anterior: `/Volumes/Disco01/documentos mac/Codex/2026-07-22/nec`.
- [Repositorio GitHub](https://github.com/Antonioorellana/divide_cuenta). La copia de Disco01 tiene la rama `agent/iphone-pilot-v1` en `d5143c3`. Su referencia local de `origin/main` apunta a `443d7a6`. Comprueba las referencias remotas antes de elegir la rama desde la que continuar.
- [Producción](https://la-justa-bice.vercel.app). [Vercel](https://vercel.com/neoevil05-3757s-projects/la-justa/4CERUPEdBc4GqpQ8XtzBcYzbX7JD) confirma el despliegue del 28 de julio de 2026 en estado `READY`, con el commit `d5143c3` y el dominio asignado.
- [Chat original de Codex](codex://threads/019f8cff-f57d-71b0-9e7c-5ff18f330444), titulado «Proponer ideas de proyecto».

## Evolución

1. Se implementó el flujo de reparto y se integró el diseño móvil «Minimalist Pastel Innovation» de Stitch.
2. Se entregó un piloto instalable en iPhone desde Safari. La primera versión requería transcripción manual.
3. Se agregaron selección desde fototeca y OCR local. El ajuste posterior de baja luz quedó en `fb67096`. El historial registra una prueba con una foto real que recuperó 8 consumos por $67.500, más $6.750 de propina, para un total de $74.250.
4. Se agregó la atribución a Orvedevs y se publicó el icono Liquid Glass. Capacitor se evaluó como vía para iOS y Android. La distribución mediante tiendas quedó pendiente.

## Orientación técnica

- Stack del piloto: TypeScript, React, Next.js, Vinext, Tesseract.js y Node.js >=22.13.0.
- `app/CuentaApp.tsx` controla la captura, revisión, asignación y envío. `app/receipt-ocr.ts` procesa la foto. `domain/receipt-parser.ts` interpreta el texto y `domain/billing.ts` calcula la distribución.
- `README.md`, `docs/architecture.md`, `docs/development-workflow.md` y `.claude/napkin.md` describen cómo trabajar y validar el proyecto.
- El 19 de noviembre de 2026 pasaron las 12 pruebas de `npm run test:domain` con Node 24.14.1. Esta revisión no repitió el OCR con la foto original en un iPhone ni comprobó todo el flujo publicado.

## Pendientes para retomar

1. Revisar el límite de 60 consumos. El OCR usa `slice(0, MAX_ITEMS)` y puede descartar filas sin indicarlo. Mostrar el recorte y exigir reconciliación del subtotal antes de finalizar una cuenta incompleta.
2. Comprobar el estado remoto de las ramas y usar como referencia el commit publicado antes de desarrollar.
3. Probar el recorrido completo desde un iPhone con fotos de formatos e iluminación variados. Comprobar cámara, fototeca, edición, reparto y compartir.
4. Si se autoriza preparar una versión nueva, comprobar dependencias y ejecutar las pruebas, lint y ambas compilaciones documentadas. Consultar al usuario antes de publicar o iniciar el empaquetado nativo.
