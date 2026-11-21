# TS-14 · Puente moonlight-web-bridge

| ID | Versión | Estado | FS que cubre |
|---|---|---|---|
| TS-14 | v0.4.0 | Borrador | [FS-12](../functional/FS-12-pc-sunshine.md) |

## Contexto

Sunshine implementa el lado servidor del protocolo de Moonlight (GameStream):

- Pares HTTPS en 47984 y HTTP en 47989 (emparejamiento, `serverinfo`, `applist`, `launch`, `resume`, `cancel`).
- RTSP en 48010.
- Video RTP con FEC Reed-Solomon, audio Opus cifrado y control por ENet, en UDP 47998–48000.

El navegador no puede hablar nada de eso. Igual que con el PS5, un puente nativo hace de cliente de Moonlight y retransmite por WebRTC.

En el PC de casa: Sunshine 2026.516.143833 como servicio `SunshineService`, con los puertos por defecto. El puente corre en el mismo PC y habla con Sunshine por `127.0.0.1`.

## Diseño

**Repositorio:** `moonlight-web-bridge`, hermano de `stream-web` y `chiaki-web-bridge`. Licencia GPL-3.0, la de `moonlight-common-c`, que entra como submódulo en `third-party/moonlight-common-c`. Compila con MSYS2 UCRT64 como el puente del PS5, con el mismo libdatachannel (FetchContent, v0.24.6) y nlohmann/json.

**Piezas:**

| Pieza | Cómo |
|---|---|
| HTTP de GameStream (emparejamiento, `serverinfo`, `applist`, `launch`/`resume`/`cancel`) | Propio, con OpenSSL: lo hacen los clientes (moonlight-qt `nvhttp.cpp`, `nvpairingmanager.cpp`), no `moonlight-common-c`. Certificado de cliente autofirmado generado al primer arranque |
| Sesión (RTSP, video, audio, control, entrada) | `LiStartConnection` de `moonlight-common-c` con `DECODER_RENDERER_CALLBACKS`, `AUDIO_RENDERER_CALLBACKS` y `CONNECTION_LISTENER_CALLBACKS` |
| Video | La callback `submitDecodeUnit` entrega unidades de acceso H.264/H.265/AV1 completas; el puente las empaqueta en RTP con el mismo `H264RtpPacketizer` que `chiaki-web-bridge`. Sin recodificar |
| Recuperación | Un PLI/FIR del navegador se traduce a `LiRequestIdrFrame()`. Pérdidas en el tramo Sunshine↔puente: ninguna, va por localhost |
| Audio | Sunshine manda Opus. Estéreo: se reempaqueta en RTP Opus sin decodificar. 5.1/7.1: se pide estéreo, porque WebRTC no tiene multicanal estándar |
| Entrada | DataChannel `input` (mando, binario v1 como el PS5) y un DataChannel nuevo `pc-input` (ratón, teclado, touch), ver [TS-15](TS-15-entrada-pc.md) |
| Vibración y luz | `CONNECTION_LISTENER_CALLBACKS.rumble`, `setMotionEventState`, `setControllerLED`, `setAdaptiveTriggers` → mensajes de `control` iguales a los del PS5 (`rumble`, `led_color`, `trigger_effects`) |

**Negociación:**

- Resolución y FPS: del ajuste del PC. Con "Igual que la pantalla", el navegador manda en `session.start` `screen: { width, height, refreshRate }` en píxeles físicos (`screen.width * devicePixelRatio`).
- Códec: `session.start` lleva `codecs` (lo que acepta el navegador, `RTCRtpReceiver.getCapabilities('video')`). El puente pide a Sunshine el primero que ambos soportan, en el orden del ajuste, y ofrece en SDP ese códec con los perfiles de [TS-03](../../v0.1.0/technical/TS-03-webrtc-y-senalizacion.md) (incluidos `640c`/`42e0` para Safari).
- Bitrate: el ajuste, como máximo de Sunshine. FEC de Sunshine al mínimo, porque el tramo con pérdidas es el de WebRTC.

**Señalización:** el puente expone el mismo protocolo que `chiaki-web-bridge` (`hosts.*`, `settings.*`, `usage.*`, `session.*`, `sdp.*`, `ice.candidate`) en `127.0.0.1:8091`. Diferencias:

| Mensaje | Payload |
|---|---|
| `hosts` | Un solo destino `{ id: "pc-<uniqueid>", kind: "pc", name, state: "online" \| "offline", paired }` |
| `pair.start` / `pair.pin` | `pair.start` → el puente responde `pair.pin { pin }`, que el jugador escribe en Sunshine; luego `pair.result { ok, error? }` |
| `apps.get` / `apps` | Lista de `{ id, name, running }` de `applist` |
| `session.start` | `hostId`, `appId`, `screen?`, `codecs` |
| `session.quitApp` | Cierra la aplicación en Sunshine (`cancel`) |

**En `stream-web`:**

- `serve/server.mjs` enruta `/signal` a los dos puentes. Abre un WebSocket por puente y reenvía cada mensaje según el `hostId`; `hosts` se combina. Un puente caído deja sus destinos como "No disponible" (FS-12 R5).
- Los datos del puente van en `%LOCALAPPDATA%\moonlight-web\data` (certificado, clave y `settings.json`/`usage.json` con el mismo formato que el PS5).
- `start-windows.ps1` arranca también `../moonlight-web-bridge/run-windows.ps1` si existe el binario.
- Puertos WebRTC del puente de PC: UDP 50200–50300 en la IP de Tailscale, con su propia regla del firewall.

## Código que se reutiliza

- De `chiaki-web-bridge`: `webrtcpeer.cpp` (oferta, perfiles H.264, DataChannels), `signalserver.cpp`, `settingsstore.cpp`, `usagestore.cpp`. Se copian al puente de PC con la cabecera de licencia correspondiente, o, mejor, se extraen a una biblioteca común si la licencia lo permite (ver Riesgos).
- moonlight-qt (`app/backend/nvhttp.cpp`, `nvpairingmanager.cpp`, `app/streaming/input/*`) como referencia del emparejamiento y la entrada.

## Riesgos

- **Licencias:** el puente del PS5 es AGPL-3.0 (con excepción de OpenSSL) y `moonlight-common-c` es GPL-3.0. Compartir código fuente entre los dos puentes exige que el autor (tú) lo publique también bajo GPL-3.0, o que el código común sea tuyo y lo licencies a ambos. Mientras no se decida, el código común se copia, no se enlaza.
- **El emparejamiento cambia entre versiones de Sunshine** (p. ej. SHA-256 desde GameStream 7). Se prueba contra la versión instalada.
- **Captura con la sesión de Windows bloqueada o en la pantalla de UAC:** depende de Sunshine como servicio; ya funciona con las apps de Moonlight.
- **Dos puentes a la vez:** cada uno tiene su rango UDP y su puerto de señalización; solo uno hace stream a la vez (FS-12 R1), lo controla `server.mjs`.

## Pruebas

- Puente: emparejamiento contra Sunshine local, `applist`, y un vector de prueba del empaquetado RTP.
- Spike (T-401): video del escritorio del PC en Chrome y en Safari por WebRTC a través del puente, midiendo FPS, latencia y pérdidas.
- Manual: CA de FS-12 en Chrome (Windows o Mac) y en Safari del iPhone.
