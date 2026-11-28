# StudyBuddy: página de configuración de ubicación

## Archivos y estado

El frontend está en `data/location-web/`:

- `index.html`: interfaz móvil en español y estilos integrados.
- `app.js`: geolocalización, Web Bluetooth, envío JSON y confirmaciones.
- `README.md`: esta guía.

No requiere instalación, compilación web, backend, claves de API ni base de datos.
**La página está preparada, pero no está publicada.** La URL del firmware sigue
vacía hasta que publiques y copies la dirección real que muestre GitHub.
Estos archivos web no se publican al pulsar Deploy en Schematik.

## Publicar gratis en GitHub Pages desde Windows

1. Inicia sesión en GitHub y crea un repositorio **público**. Puedes llamarlo
   `studybuddy-location`. GitHub Pages está disponible gratuitamente para
   repositorios públicos. No subas credenciales Wi-Fi ni otros archivos privados.
2. En la pestaña **Code**, usa **Add file > Upload files** y añade `index.html`
   y `app.js` de `data/location-web/` a la **raíz del repositorio**.
   Añade también este README. Si no tienes una copia local, crea cada archivo
   con **Add file > Create new file** y pega su contenido desde el proyecto.
3. Opcionalmente añade `.nojekyll` en esa misma raíz del repositorio de GitHub
   (no se incluye en Schematik, que no admite archivos ocultos). En Windows puedes crearlo directamente
   con **Add file > Create new file** en GitHub, poniendo `.nojekyll` como nombre
   y dejando su contenido vacío. Confirma cada cambio con **Commit changes**.
4. Ve a **Settings > Pages**. En **Build and deployment**, elige:
   - **Source:** Deploy from a branch.
   - **Branch:** main (o la rama donde guardaste los archivos).
   - **Folder:** / (root).
   Pulsa **Save**. No hace falta GitHub Actions personalizado ni un build web.
5. Espera a que termine la publicación. Revisa **Actions** si hay un fallo.
   En **Settings > Pages**, GitHub mostrará la dirección publicada y el botón
   **Visit site**. Copia **esa dirección HTTPS real**, incluyendo la ruta del sitio.
6. Ábrela en Chrome para Android. Debe aparecer «Configura tu ubicación» y no
   debe pedir permisos hasta pulsar un botón. Si aparece 404, comprueba que
   `index.html` esté en la raíz de la rama seleccionada y espera la publicación.

No publiques la carpeta completa `data/location-web` dentro de otra carpeta si
usas estas instrucciones: `index.html` y `app.js` deben quedar juntos en la raíz.
Los cambios posteriores en GitHub vuelven a publicar el sitio automáticamente.

## Configurar la dirección y el QR

La constante está en **`src/LocationWebConfig.h`**:

```cpp
#ifndef STUDYBUDDY_LOCATION_URL
#define STUDYBUDDY_LOCATION_URL ""
#endif
```

Reemplaza solamente el contenido entre comillas por la URL HTTPS real copiada
de GitHub Pages. No hay una dirección pública asignada por este proyecto.
También se admite definir la macro como opción de compilación; editar este
archivo es la opción más sencilla. Después compila y pulsa **Deploy** en Schematik.

La implementación existente está en `src/ScreenManager.h`, en la pantalla de
configuración: comprueba el prefijo `https://` y una longitud máxima de **106
bytes**, genera QR versión 5 con corrección L usando `qrcode_initText`, y dibuja
sus módulos con margen de cuatro módulos. El QR contiene exactamente la URL
configurada. No consulta Internet ni verifica que el sitio esté publicado.
La comprobación actual no es un validador completo de URLs: utiliza una URL
real, completa, sin espacios y probada en el navegador. Si supera 106 bytes,
usa un nombre de repositorio más corto. No uses un acortador que reciba datos GPS.
Con la constante vacía aparece «Página HTTPS no configurada»; no es un fallo BLE.
No se ha modificado la interfaz ni esta lógica del firmware en esta entrega.

## Protocolo verificado contra el firmware

Fuente de los UUID: `src/BLELocationService.h`, namespace `LocationGatt`.

| Elemento | UUID | Uso |
|---|---|---|
| Servicio | `8277f15e-7028-45e2-96ab-c1c28a5f4100` | Selección y descubrimiento GATT |
| LOCATION_WRITE | `8277f15e-7028-45e2-96ab-c1c28a5f4101` | WRITE con respuesta |
| STATUS | `8277f15e-7028-45e2-96ab-c1c28a5f4102` | READ/NOTIFY, estado y microSD |
| ACK | `8277f15e-7028-45e2-96ab-c1c28a5f4103` | READ/NOTIFY, resultado de operación |

`app.js` utiliza estos mismos cuatro UUID. ACK y STATUS son características
separadas: las confirmaciones de guardado llegan por **ACK**, no por STATUS.

La página obtiene coordenadas y precisión reales con
`navigator.geolocation.getCurrentPosition()`. Envía un único JSON UTF-8 con
`version: 1`, `type: "location"`, `name`, `latitude`, `longitude` y `accuracy`.
El nombre se introduce localmente o se usa «Mi ubicación». No hay geocodificación
externa. El timestamp es opcional en el firmware y la página no lo envía.
Valida rangos, precisión positiva, nombre de hasta 63 bytes y mensaje de hasta
512 bytes. No divide el JSON en escrituras independientes.

El clic inicia GPS y `navigator.bluetooth.requestDevice()` antes de esperar
respuestas: Chrome exige una acción de usuario reciente para el selector BLE.
Por ello los permisos pueden aparecer juntos; pedir BLE después de esperar
un GPS lento podría perder la activación. No se pide nada al cargar la página.
Se conecta al servicio, habilita notificaciones STATUS y ACK antes de escribir
con `writeValueWithResponse()` y espera las respuestas JSON de ACK:

- `RECEIVED`: datos recibidos, no guardados todavía.
- `VALIDATED`: datos válidos, no guardados todavía.
- `SAVED`: guardado y lectura verificados por el firmware.
- `ERROR`: fallo, con detalle en `reason`.

**Solo SAVED produce «Ubicación guardada correctamente».** Si se desconecta,
falla la escritura o pasan 30 segundos sin SAVED, se ofrece reintentar y no
se afirma que el guardado haya tenido éxito. No se lee un ACK antiguo para
confirmar la operación actual.

La arquitectura existente se conserva:
`BLELocationService → LocationManager → LocationStorage → WeatherManager`.
El worker verifica el archivo temporal, sustituye el destino y verifica su
lectura antes de emitir SAVED. Destino: `/studybuddy/location.json`, con respaldo
`/studybuddy/location.bak` cuando procede. No usa NVS como sustituto.

## Prueba real en Android con Chrome

1. Enciende StudyBuddy con microSD y activa Bluetooth y ubicación en el teléfono.
2. Abre la página HTTPS publicada, directamente o escaneando el QR ya configurado.
3. Pulsa **Compartir mi ubicación**, permite ubicación y selecciona StudyBuddy.
   El servicio BLE actual es abierto: no requiere clave ni una aplicación extra.
4. Observa los estados: RECEIVED, VALIDATED y finalmente SAVED. Las fases pueden
   durar muy poco; el mensaje final solo aparece tras SAVED.
5. Si falla, conserva el mensaje de error. Comprueba permisos del sitio en Chrome,
   Bluetooth, proximidad y microSD; pulsa **Volver a intentar**.
6. Verifica que el clima utilice la ubicación enviada. Reinicia StudyBuddy y
   comprueba que recupera la ubicación sin pedir el teléfono otra vez.
7. Prueba pérdida de conexión y ausencia de microSD: no debe mostrar éxito sin
   SAVED. Verifica también escaneo QR, coexistencia Wi-Fi/BLE y rechazo de datos
   inválidos sin perder la ubicación anterior.

## Privacidad, compatibilidad y límites

- Android con Chrome es el objetivo. No se promete compatibilidad con iPhone.
- Requiere contexto seguro HTTPS; un portal HTTP local no sustituye este sitio.
- No usa analíticas, mapas, almacenamiento del navegador ni servicios GPS externos.
  El alojamiento recibe solicitudes normales de archivos web (por ejemplo IP),
  pero este frontend no le envía coordenadas.
- BLE abierto permite intentos de escritura desde otros teléfonos cercanos:
  usa un entorno de confianza. No hay autenticación criptográfica del remitente.
- El protocolo no tiene ID de transacción: configura con un solo teléfono a la vez.
- El tamaño de escritura depende de Chrome/Android y el enlace BLE. Si no se
  admite el mensaje completo, se muestra error; no fragmentes JSON manualmente.
- SAVED verifica escritura/lectura, no garantiza resistencia a todo corte eléctrico.

## Evidencia y pendientes

Se verificaron por inspección los archivos, UUID, formato JSON, suscripciones,
condición de éxito SAVED, ruta SD y generación condicional del QR.
No se ha publicado el sitio ni probado aquí el navegador, permisos Android,
transferencia BLE, escaneo QR, persistencia tras reinicio o clima real.
La compilación de firmware no valida JavaScript ni demuestra estas pruebas físicas.
