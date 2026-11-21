# FS-12 · Jugar en el PC con Sunshine

| ID | Versión | Estado | TS relacionadas |
|---|---|---|---|
| FS-12 | v0.4.0 | Borrador | [TS-14](../technical/TS-14-puente-moonlight.md), [TS-15](../technical/TS-15-entrada-pc.md) |

## Objetivo

Usar el PC de casa (Windows con Sunshine) desde la misma app web que el PS5, sin instalar Moonlight en el dispositivo: escritorio y juegos, con mando, teclado, ratón y touch.

## Actores

Jugador. El PC con Sunshine (servidor del protocolo de Moonlight) y el puente `moonlight-web-bridge`, que corren en el mismo equipo.

## Historias de usuario

- Como jugador, quiero ver mi PC en la lista de Consolas y conectarme igual que al PS5.
- Como jugador, quiero elegir la aplicación de Sunshine (Escritorio, Steam Big Picture u otras) antes de conectar.
- Como jugador, quiero que la resolución del stream se ajuste a la pantalla de mi dispositivo.
- Como jugador, quiero usar ratón y teclado, o el touch en el iPhone, además del mando.

## Flujo principal

1. **Emparejamiento (una vez):** en la pestaña Agregar, el jugador elige "PC con Sunshine". La app muestra un PIN de 4 dígitos y le pide escribirlo en la web de Sunshine (`https://localhost:47990`, sección PIN). Cuando Sunshine lo acepta, el PC aparece en Consolas como "PC (Sunshine)".
2. En Consolas, la tarjeta del PC muestra su estado (En línea, Apagado) y el botón "Conectar".
3. Al conectar, la app pide la lista de aplicaciones a Sunshine y el jugador elige una. Si ya hay una sesión de esa aplicación abierta, se retoma.
4. El stream se muestra con la misma vista, barra de herramientas, estadísticas y pregunta de Wi-Fi o datos que el PS5 ([FS-04](../../v0.1.0/functional/FS-04-streaming.md), [FS-06](../../v0.1.0/functional/FS-06-ajustes.md) R4).
5. La barra suma los controles del PC: modo de entrada (Mando, Ratón y teclado, Touch), teclado en pantalla en móvil, y "Cerrar aplicación".
6. Desconectar deja la aplicación abierta en el PC para retomarla. "Cerrar aplicación" la termina en Sunshine.

## Flujos alternos

- **A1:** si Sunshine no responde en el PC, la tarjeta muestra "Sunshine no responde" y el botón "Conectar" se desactiva.
- **A2:** si el PIN no se introduce en 2 minutos, el emparejamiento se cancela y se puede repetir.
- **A3:** si Sunshine pide un códec que el navegador no acepta, la sesión vuelve a negociarse con H.264.
- **A4:** si el PC está en reposo, "Conectar" no lo despierta en v0.4.0 (Wake-on-LAN queda fuera de alcance).

## Reglas

- **R1:** el PC es un destino más de la lista. Comparte con el PS5 los ajustes por destino (FS-06 R3), el historial de consumo, el relé opcional (T-31) y la prioridad de latencia (TS-13). Solo hay una sesión activa a la vez entre todos los destinos.
- **R2:** ajustes propios del PC: resolución ("Igual que la pantalla" por defecto, 720p, 1080p, 1440p, 4K), FPS (30, 60, 120), bitrate (automático según resolución y FPS, o manual 2.000–150.000 kbps) y códec (H.264 por defecto; H.265 o AV1 si el navegador los acepta, [TS-12](../../v0.3.0/technical/TS-12-hevc-webrtc.md)).
- **R3:** las credenciales del emparejamiento (certificado de cliente y clave) se guardan en el puente, igual que la clave de registro del PS5, y nunca llegan al navegador.
- **R4:** el audio del PC se oye en el dispositivo. Sunshine puede silenciar los altavoces del PC durante la sesión (ajuste "Sonido en el PC: Silenciar / Mantener").
- **R5:** la app funciona sin el PS5 y sin el puente de chiaki, y al revés: si un puente no corre, sus destinos aparecen como "No disponible".

## Criterios de aceptación

- **CA-12.1** Dado Sunshine sin emparejar, cuando el jugador escribe en Sunshine el PIN que muestra la app, entonces el PC aparece en Consolas como "PC (Sunshine)" en menos de 5 s.
- **CA-12.2** Dado el PC emparejado, cuando el jugador conecta con "Escritorio" en Chrome a 1080p60, entonces ve el escritorio de Windows en menos de 5 s y el overlay muestra al menos 58 FPS sostenidos durante 10 minutos en la Wi-Fi de casa.
- **CA-12.3** Dada la resolución "Igual que la pantalla" en un iPhone en horizontal, entonces Sunshine recibe la resolución de la pantalla en píxeles físicos, sin barras negras.
- **CA-12.4** Dada una sesión con una aplicación abierta, cuando el jugador desconecta y vuelve a conectar, entonces la aplicación sigue en el mismo punto.
- **CA-12.5** Dada una sesión, cuando el jugador pulsa "Cerrar aplicación", entonces Sunshine termina la aplicación.
- **CA-12.6** Dado el puente de chiaki detenido, entonces el PC sigue funcionando y el PS5 aparece como "No disponible".
- **CA-12.7** Dada una sesión del PC, cuando termina, entonces aparece la pregunta de Wi-Fi o datos y la sesión queda en el historial del PC.

## Fuera de alcance

- Wake-on-LAN del PC.
- Varios PC o varios servidores Sunshine.
- Micrófono hacia el PC.
- HDR.
