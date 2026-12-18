# Historial de cambios de La Justa

**Período** · 23 de julio al 17 de diciembre de 2026.  
**Versión vigente al cierre** · 1.1, publicada en Vercel y probada en iPhone. [Abrir La Justa](https://la-justa-bice.vercel.app)

Los primeros hitos se identifican por fecha y commit. La numeración visible en la app comienza con la 1.02.

## 1.1 · Corrección del subtotal automático

- El reparto usa la suma de los consumos revisados y se actualiza al editarlos. Si el subtotal impreso falta o difiere, la app avisa y permite comparar la foto sin pedir que se escriba un monto.
- El lector reconoce «TOTAL COMANDA» y, antes de una propina explícita, «TOTAL A PAGAR». Mantiene separado el total con propina.
- Si los precios de la foto enderezada no cuadran, el lector vuelve a comprobarlos en la foto original.

## 1.1 · 17 de diciembre de 2026

- **Lectura de boletas inclinadas o curvadas.** La app endereza la foto por franjas antes de leerla, recorta el papel y blanquea el fondo. Las relecturas se aceptan cuando dos pasadas coinciden en los montos o cuando una lectura completa cuadra con el subtotal que repite la mayoría.
- **Visor de la boleta.** Al tocar la foto se abre a pantalla completa con los consumos leídos debajo. Un toque acerca la zona elegida para comparar cada cobro.
- **Subtotal automático.** El subtotal leído se usa directamente para cuadrar la cuenta. Solo hay que escribirlo si el lector no lo encuentra o si se quiere corregir.
- **Identificación de la versión.** El pie muestra «Versión 1.1».

## 1.03 · 19 de noviembre de 2026

- **Rediseño visual.** El inicio incorporó una portada con cócteles y papas fritas, una paleta ciruela con acentos fucsia y lima, y paneles de vidrio esmerilado. La distribución se adaptó a pantallas móviles y de escritorio.
- **Navegación.** Se incorporó un menú inferior flotante con una cápsula que se desplaza al paso activo. Las pantallas se deslizan en el sentido del avance o del retroceso. La app respeta la preferencia de movimiento reducido y lleva el foco al título de la pantalla activa.
- **Miniaturas de consumos.** La revisión y la asignación muestran imágenes de referencia según el nombre detectado o editado. Las categorías iniciales son cócteles, cerveza o schop, comida y bebidas sin alcohol.
- **Nuevo ícono.** La cabecera y la pestaña del navegador usan el ícono del cóctel fucsia y vidrio turquesa con fondo exterior transparente. Se prepararon variantes para la instalación en iPhone y para los recortes adaptativos de Android.
- **Identificación de la versión.** El pie pasó a mostrar «Desarrollado por Orvedevs · Versión 1.03». Se retiró la etiqueta «Piloto» de la cabecera y se actualizó el aviso del límite de participantes.
- **Validación.** Pasaron 27 pruebas de dominio, 2 de renderizado, ESLint, los builds de Vinext y Next.js y GitHub Actions. En Chrome se comprobó la navegación, la carga de íconos y la lectura de una boleta de 10 cargos que cuadró sin corregir los precios a mano.

[Commit 02a72c4](https://github.com/Antonioorellana/divide_cuenta/commit/02a72c4ec9e0761d0073d90be46bf4c6e8cfad90) · [Despliegue 1.03](https://vercel.com/neoevil05-3757s-projects/la-justa/BtybEh9eAit59dfgYW5s31YZTCXK)

## 1.02 · 19 de noviembre de 2026

- Se agregó «Versión 1.02» junto al crédito de Orvedevs al pie de la pantalla inicial. Esta publicación dejó identificada la versión que ya incluía las correcciones de OCR y conciliación desplegadas ese día.

[Commit fe9b38a](https://github.com/Antonioorellana/divide_cuenta/commit/fe9b38a80b276147d01be984b1e498668eb5055e) · [Despliegue 1.02](https://vercel.com/neoevil05-3757s-projects/la-justa/AXoS1zYTPY4rtGFmHZHwfDGYtgBD)

## Correcciones de lectura y reparto · 19 de noviembre de 2026

- Se eliminó el recorte que descartaba silenciosamente las filas después del consumo 60. La app pasó a conservar todas las filas detectadas.
- Se exigió ingresar el subtotal impreso antes de propina y hacerlo coincidir con la suma de los consumos. La validación se aplica tanto al botón de avance como a la navegación inferior y vuelve a evaluarse al editar o eliminar filas.
- Se mejoró la interpretación de variantes y complementos, espacios en montos y fragmentos de texto que el OCR podía añadir después del precio. El analizador distingue el subtotal con impuestos del total con propina y descarta las líneas de monto por comensal.
- Se acotó el rango de montos editables y se conservaron las asignaciones al cambiar el nombre o precio de un consumo. Al finalizar, se limpian también los formularios y los datos de lectura en memoria.
- Se incorporaron relecturas con contraste adaptativo y lectura por columna. La app puede corregir hasta dos precios cuando las alternativas de OCR dan una única combinación compatible con el subtotal impreso. La confirmación del subtotal sigue a cargo de la persona.

[Conciliación y analizador · e07e526](https://github.com/Antonioorellana/divide_cuenta/commit/e07e5260e6e0c57e5a1b7f7d7a036b2c7e2502be) · [Relectura de precios · b84b056](https://github.com/Antonioorellana/divide_cuenta/commit/b84b056104d6939f7310127d46883556ba4e3fc3)

## Identidad visual de la beta · 28 de julio de 2026

- Se incorporó el crédito «Desarrollado por Orvedevs» en el inicio.
- Se publicó el ícono diseñado con Stitch, con tamaños para navegador e instalación desde Safari, y luego se ajustó la profundidad del acabado Liquid Glass.

[Crédito · b1bc411](https://github.com/Antonioorellana/divide_cuenta/commit/b1bc411) · [Ícono · cd7c68a](https://github.com/Antonioorellana/divide_cuenta/commit/cd7c68a) · [Ajuste Liquid Glass · d5143c3](https://github.com/Antonioorellana/divide_cuenta/commit/d5143c39a4eff84cb0bbe6912ce381e1d2427eba) · [Despliegue del 28 de julio](https://vercel.com/neoevil05-3757s-projects/la-justa/4CERUPEdBc4GqpQ8XtzBcYzbX7JD)

## OCR local y fototeca · 27 de julio de 2026

- Se habilitó elegir una foto guardada y leer consumos, cantidades y precios con **Tesseract.js en español**, dentro del navegador. La lectura crea un borrador editable y el ingreso manual sigue disponible.
- Se mejoró la lectura con poca luz mediante ampliación controlada y normalización del contraste. El analizador empezó a recuperar precios en líneas separadas y a interpretar cantidades impresas como `1.00` o `1,00`.

[Escaneo en el dispositivo · fecff24](https://github.com/Antonioorellana/divide_cuenta/commit/fecff24) · [Mejoras para poca luz · fb67096](https://github.com/Antonioorellana/divide_cuenta/commit/fb67096)

## Primera beta instalable · 23 de julio de 2026

- El MVP incorporó el reparto por consumos y recibió el diseño móvil de Stitch. El cálculo de montos y propina se aisló en un módulo TypeScript con pruebas que comprueban que el reparto cierre en pesos chilenos.
- La primera beta instalable desde Safari en iPhone permitía fotografiar una comanda o precuenta y **transcribir los consumos manualmente**. Ya se podían agregar alias, marcar quién pagó, asignar unidades o platos compartidos y compartir el resumen.
- La sesión funcionaba sin cuentas ni base de datos central. La foto, los alias y las asignaciones se mantenían en memoria durante el uso de la app.
- Se mejoró la legibilidad en pantallas pequeñas y se agregaron comprobaciones en GitHub Actions, junto con un build específico de Next.js para Vercel.

[MVP · 2116069](https://github.com/Antonioorellana/divide_cuenta/commit/2116069) · [Diseño móvil · b8cc7b2](https://github.com/Antonioorellana/divide_cuenta/commit/b8cc7b2) · [Arquitectura y pruebas · 6d45e0e](https://github.com/Antonioorellana/divide_cuenta/commit/6d45e0e) · [Beta para iPhone · 3790fa2](https://github.com/Antonioorellana/divide_cuenta/commit/3790fa2) · [Legibilidad y CI · 95bd843](https://github.com/Antonioorellana/divide_cuenta/commit/95bd843)
