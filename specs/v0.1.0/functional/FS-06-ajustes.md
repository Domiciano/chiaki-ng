# FS-06 · Ajustes

| ID | Versión | Estado | TS relacionadas |
|---|---|---|---|
| FS-06 | v0.1.0 | Borrador | [TS-02](../technical/TS-02-puente-cpp.md), [TS-04](../technical/TS-04-frontend-react.md) |

## Objetivo

Elegir la calidad del stream y las preferencias de entrada antes de conectar.

## Actores

Jugador.

## Historias de usuario

- Como jugador, quiero elegir la resolución, los FPS y el bitrate, para ajustar la calidad a mi red.
- Como jugador, quiero ajustar la zona muerta de los sticks.
- Como jugador, quiero que cada consola tenga su propia calidad (por ejemplo, mi PS5 siempre a 1080p), sin tocar la de las demás.

## Flujo principal

1. El jugador abre Ajustes.
2. Cambia los valores y pulsa "Guardar". La UI confirma "Ajustes guardados".
3. La siguiente sesión usa esos valores.

## Flujo por consola

1. En Consolas, el jugador pulsa "Ajustes" en la tarjeta de una consola registrada.
2. Elige "Usar los ajustes por defecto" (la página muestra cuáles son) o "Ajustes propios para esta consola" con resolución, FPS y bitrate.
3. Pulsa "Guardar". Las sesiones con esa consola usan sus ajustes propios; las demás siguen con los de Ajustes, que pasan a ser los valores por defecto.

## Ajustes de v0.1.0

| Ajuste | Opciones | Por defecto |
|---|---|---|
| Resolución | 360p, 540p, 720p, 1080p (`ChiakiVideoResolutionPreset`) | 720p |
| FPS | 30, 60 | 60 |
| Bitrate | Automático según la resolución (`chiaki_connect_video_profile_preset`) o manual, 2.000–50.000 kbps | Automático |
| Zona muerta de los sticks | 0,00–0,30 | 0,08 |
| Mostrar estadísticas al iniciar | Sí, No | No |

## Reglas

- **R1:** los ajustes de stream se guardan en el puente (`settings.json`). La zona muerta y la preferencia del overlay son del navegador y van en `localStorage`.
- **R2:** cambiar un ajuste durante una sesión no la afecta: aplica en la siguiente. El PS5 fija la resolución, los FPS y el bitrate al iniciar la sesión ([TS-03](../technical/TS-03-webrtc-y-senalizacion.md)).
- **R4:** el puente registra cada sesión por consola (fecha, duración y datos estimados: payload de video, audio y mando más las cabeceras de red de cada paquete, en MB decimales). Al terminar la sesión (Desconectar, Suspender o corte), la app pregunta "¿Esta sesión fue con Wi-Fi o con datos móviles?" con solo esas dos opciones. La página de la consola muestra el consumo del mes y el total separados por red, el historial (con la red editable y las sesiones sin responder marcadas "sin indicar") y "Borrar historial" con confirmación.
- **R5:** "Olvidar consola" está en la página de la consola, no en la tarjeta, y pide confirmación. Borra el registro, los ajustes propios y el consumo.
- **R3:** los ajustes de stream (resolución, FPS, bitrate) pueden ser **por consola**. Una consola sin ajustes propios usa los valores por defecto. Volver a "Usar los ajustes por defecto" borra los propios, y olvidar la consola también. La zona muerta y el overlay siguen siendo del navegador, comunes a todas las consolas.

## Criterios de aceptación

- **CA-06.1** Dado que el jugador guarda 1080p/60, cuando inicia una sesión, entonces el overlay muestra una resolución de 1920×1080.
- **CA-06.2** Dados unos ajustes guardados, cuando se reinicia el contenedor del puente, entonces se conservan.
- **CA-06.3** Dado un bitrate manual fuera de rango, entonces el formulario lo rechaza.
- **CA-06.4** Dada una zona muerta de 0,20, entonces los movimientos del stick menores que ese radio no mueven nada en el PS5.
- **CA-06.5** Dados unos valores por defecto de 720p y una consola con ajustes propios de 1080p, cuando se conecta a esa consola, entonces el overlay muestra 1920×1080; y una consola sin ajustes propios sigue en 1280×720.
- **CA-06.7** Dada una sesión de 20 min que termina con "Desconectar", cuando el jugador responde "Datos móviles", entonces la sesión aparece en el historial con sus MB y su duración y suma en "Datos móviles" del mes.
- **CA-06.8** Dada una consola registrada, cuando el jugador pulsa "Olvidar consola…" y confirma, entonces la consola deja de estar registrada y su historial y sus ajustes propios desaparecen.
- **CA-06.6** Dada una consola con ajustes propios, cuando el jugador elige "Usar los ajustes por defecto" o la olvida, entonces sus ajustes propios desaparecen de `settings.json`.

## Fuera de alcance

- Códec (llega con HEVC en v0.3.0).
