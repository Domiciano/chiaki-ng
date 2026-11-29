# TS-18 · App de SteamOS: chiaki-ng con transporte de nodo (modo Tailscale)

| ID | Versión | Estado | FS que cubre |
|---|---|---|---|
| TS-18 | v0.6.0 | En implementación | [FS-16](../functional/FS-16-app-steamos.md), [FS-17](../../v0.2.0/functional/FS-17-modos-de-conexion.md) |

## Contexto

chiaki-ng ya funciona en SteamOS: se distribuye como Flatpak (`scripts/flatpak/`) y aprovecha el giroscopio y los hápticos del Steam Deck (`CHIAKI_ENABLE_STEAMDECK_NATIVE`). Con eso ya funcionan los modos LAN e Internet: chiaki-ng ya conecta por PSN con `InitiatePsnConnection` ([TS-19](../../v0.2.0/technical/TS-19-modos-de-conexion.md) §4). Falta el modo Tailscale: recibir la sesión del puente (`chiaki-web-bridge`) en lugar de hablar con el PS5. Además hace falta el selector común de modo.

## Decisión

| ID | Decisión | Alternativa descartada | Motivo |
|---|---|---|---|
| D1 | **Extender chiaki-ng** con un transporte de nodo dentro de su propia interfaz (Qt/QML). Va detrás de la opción `CHIAKI_GUI_ENABLE_NODE` (tri-estado `AUTO\|ON\|OFF`) | Una app aparte: Chromium en modo quiosco con la app web para Tailscale, y que lance chiaki-ng para LAN e Internet | Una sola app y un solo flujo con el mando, que es lo que pide FS-16. En Nodo se reutilizan el decodificador, el render (libplacebo/Vulkan), el audio, los hápticos y el mapeo de mandos de chiaki-ng. Con Chromium serían dos apps, con menos control de los hápticos del Steam Deck y doble navegación |
| D2 | El código vive en **este repositorio (`chiaki-ng`)**, en la rama `steamos-node`, para poder proponerlo a chiaki-ng | Un repositorio hermano nuevo | El cambio toca `gui/` por dentro. Fuera de este repositorio habría que duplicar la interfaz |
| D3 | WebRTC con **libdatachannel**, la misma biblioteca del puente | libwebrtc de Google | libdatachannel es pequeña, en C++, y ya está probada con el puente. libwebrtc es enorme para compilar en Flatpak |
| D4 | El audio en modo Tailscale llega por el **DataChannel `audio`** ([TS-13 §5](../../v0.1.0/technical/TS-13-latencia-minima.md#5-audio-como-en-chiaki)) y lo decodifica el Opus de `chiaki-lib` | Pista RTP de audio con jitter buffer | Así el audio entra a la misma cola de chiaki-ng (`PushAudioFrame`), con la misma regla, sin un jitter buffer más |

**Puerta de viabilidad:** el spike T-601 recibe el video del puente con libdatachannel, lo decodifica con el FFmpeg de chiaki-ng y lo pinta, en un Steam Deck. Si el render o la latencia no llegan a CA-16.5, se vuelve a la alternativa de D1.

## Diseño

### 1. Transporte

- **Interfaz común:** `StreamTransport` (`gui/include/streamtransport.h`):
  - acciones: `Start()`, `Stop(sleep)`, `SendController(ChiakiControllerState)`, `SetLoginPin()`, `RequestIdr()`, `SetKeyboardText()`;
  - eventos: `OnVideoFrame(bytes, codec)`, `OnOpusPacket(bytes)`, `OnPcm(int16*, frames)`, `OnRumble`, `OnHaptics(pcm)`, `OnTriggerEffects`, `OnLed`, `OnKeyboard`, `OnPinRequest`, `OnQuit(reason)`.
- **Implementaciones:**
  - `ChiakiTransport`: el código actual de `StreamSession` sobre `ChiakiSession`, sin cambios de comportamiento.
  - `NodeTransport`: la nueva.
- **`StreamSession`** (`gui/src/streamsession.cpp`) deja de llamar a `chiaki_session_*` directamente. Llama al transporte, y los *callbacks* del transporte van a los caminos de siempre:
  - el decodificador FFmpeg;
  - `PushAudioFrame` y su cola de audio;
  - los hápticos (`haptics_output`) y el DualSense.

### 2. NodeTransport

- **Señalización:**
  - `QWebSocket` a `wss://<nodo>/signal`.
  - Usa los mensajes de [TS-03](../../v0.1.0/technical/TS-03-webrtc-y-senalizacion.md): `hosts.list`, `session.start`, `sdp.offer` / `sdp.answer`, `ice.candidate`, `session.pin`, `session.stop` y `usage.tag`.
  - El puente sigue siendo quien ofrece; chiaki-ng responde.
- **Video:**
  - Pista H.264 con `rtc::H264RtpDepacketizer`. Cada unidad de acceso completa va al decodificador de chiaki-ng como si viniera de `chiaki-lib`.
  - Pérdidas: PLI por RTCP, y el puente pide un IDR al PS5.
- **Audio:** DataChannel `audio`.
  - Se manda el byte `1` al abrirlo.
  - Cada mensaje (cabecera de 8 bytes + Opus) se decodifica con `chiaki_opus_decoder` y va a `PushAudioFrame`.
- **Entrada:**
  - `ChiakiControllerState` → `input v1` de 56 bytes (`inputcodec`, compartido con el puente y con `shared/fixtures/input-v1.json`) → DataChannel `input`.
  - Se envía en cada cambio y como mantenimiento cada 50 ms, igual que la web.
- **Control:** el DataChannel `control` (JSON).
  - Entra: `rumble`, `stats` y `keyboard.*`.
  - Sale: `home`, `keyboard.set_text` y el resto, igual que la web.
  - El `rumble` con `source: "haptics"` se reproduce con los hápticos de chiaki-ng.
- **Prioridad de latencia:**
  - Se lee de la oferta (`a=x-chiaki-latency-mode`).
  - Sin jitter buffer propio: cada frame se decodifica al llegar, como en LAN.
  - En "Fluidez" se deja un frame de colchón.
- **Ruta y datos:** el overlay de chiaki-ng suma `tsPath`, `sessionBytes` y `latencyMode`, tomados de `stats`.

### 3. Interfaz

- **Ajustes → Nodo de casa:** dirección del nodo, prueba de conexión y lista de consolas del nodo.
- **Pantalla principal:**
  - las consolas descubiertas y las del nodo se unen por `serverMac`;
  - consolas de la red local, del nodo y de la cuenta de PlayStation, unidas por MAC o DUID;
  - selector *Automático / LAN / Tailscale / Internet* por consola, guardado en `QSettings` (`connection/<mac>`).
- **Automático:** descubrimiento unicast con 1 s de espera, como en iOS (TS-17 §2).
  - Prueba LAN, luego Tailscale y luego Internet, con los tiempos de TS-19 §1.
  - LAN e Internet usan `ChiakiTransport`; Tailscale usa `NodeTransport`.
- Todo navegable con el mando, siguiendo el patrón QML de chiaki-ng: foco en `Item`s, no en la `Window`.

### 4. Empaquetado

- **Dependencias nuevas:** libdatachannel, con libjuice, usrsctp y libsrtp; y QtWebSockets.
- Por la regla de este repositorio, el cambio de dependencias va junto en:
  - `CMakeLists.txt` (`tri_option(CHIAKI_GUI_ENABLE_NODE ...)` y `find_package(LibDataChannel)`);
  - `scripts/flatpak/*.yaml` (módulo de libdatachannel);
  - `.github/workflows/` (Linux, Flatpak).
- **Flatpak:** con un id propio, para no pisar el de chiaki-ng de Flathub si están los dos instalados. Se instala en modo Escritorio y se añade a Steam.

## Como se implementó (2026-11-29)

Cambios frente al diseño de arriba, en la rama `steamos-node` de `chiaki-ng`:

- **Sin `StreamTransport`** (§1). `StreamSession` sigue armando su `ChiakiSession` con los setters de siempre, pero en modo nodo no la arranca (dirección `127.0.0.1`, sin clave de registro). `NodeTransport` copia sus sinks (`video_sample_cb`, `audio_sink`, `haptics_sink`, `event_cb`) y los llama como lo haría `chiaki-lib`. Así el decodificador, la cola de audio, los hápticos del Steam Deck y del DualSense y `StreamSession::Event` no cambian. Las acciones (`Start`, `Stop`, `GoToBed`, `SetLoginPIN`, `GoHome`, `RequestIDR`, mando) van al nodo si existe. El micrófono no está en modo nodo.
- **Sin QtWebSockets.** La señalización usa el `rtc::WebSocket` de libdatachannel y json-c (ya es dependencia de `chiaki-lib`). El transporte es C++ sin Qt y se prueba aparte.
- **Video:** `H264Assembler` (`gui/src/nodeprotocol.cpp`) reordena por secuencia, pide lo que falta con NACK (el `RtcpNackResponder` del puente lo reenvía), espera 5 ms antes de pedir por si solo llegó desordenado, y a los 90 ms da el frame por perdido, pide keyframe (PLI y `control: idr`) y retiene frames hasta que llega.
- **Clientes nativos en el puente** (TS-03): byte `2` en el canal `audio` en vez de `1`. Desde ahí el canal lleva también los hápticos crudos del PS5 (versión `2` de la cabecera de TS-13 §5), el puente deja de convertirlos en `rumble`, y `control` lleva `{"type":"event","event":"trigger_effects" | "led" | "player_index" | "haptic_intensity" | "trigger_intensity" | "motion_reset", ...}` (`src/nativeevents.hpp`).
- **Entrada v2:** 72 bytes, la v1 más la orientación (`orient_x/y/z/w`, f32 en 56..71). El puente acepta v1 y v2.
- **Interfaz:** las consolas se unen por nombre (PSN no da la MAC). El modo por consola se guarda en `QSettings` (`node/connection/<nombre>`) y se cambia con la cruceta izquierda / derecha en la lista. Automático: LAN si está descubierta, si no el nodo si responde, si no PSN. Si el modo elegido no está disponible, la consola sale marcada como no disponible para poder cambiarlo. El nodo se configura en Ajustes → Remote → Home Node, con Probar.
- **Empaquetado:** `CHIAKI_ENABLE_NODE` (tri-estado `AUTO`) en el `CMakeLists.txt` raíz, Flatpak `io.github.domiciano.ChiakiNode` (`scripts/flatpak/io.github.domiciano.ChiakiNode.yaml`) que compila la carpeta clonada. Guía: `STEAMOS_NODE_INSTALL.md`. Los otros manifiestos y CI no cambian: sin libdatachannel, `AUTO` lo apaga.

## Contratos

- Los mismos del navegador (TS-03, TS-13). El puente no distingue un cliente nativo de uno web.
- `usage.tag` al terminar, como la web. Las sesiones directas se suben con `usage.add {connection: "lan" | "internet"}`, el mismo mensaje que en iOS (TS-17).

## Código que se reutiliza

- chiaki-ng: casi todo `gui/`.
  - `streamsession.cpp`: audio, video y eventos.
  - `qmlmainwindow.cpp`: render.
  - `controllermanager.cpp` y `steamdeck_native`: mandos, giroscopio y hápticos.
  - `settings.cpp`.
- `chiaki-web-bridge`:
  - `inputcodec`, que se mueve a una cabecera compartida o se copia con sus vectores de prueba;
  - `audioframe.hpp`, la cabecera del audio;
  - la configuración de libdatachannel de `webrtcpeer.cpp`.

## Riesgos

- **Tamaño del cambio en `StreamSession`:** separar el transporte toca código delicado de sesión. Mitigación: `ChiakiTransport` primero, sin cambio de comportamiento, probado en Directo antes de escribir `NodeTransport`.
- **libdatachannel en el SDK de Flatpak:** se compila desde el código fuente en el manifiesto, igual que en el puente (CMake, sin dependencias raras).
- **H.264 solo:** el puente manda H.264 porque es lo que decodifican los navegadores. Para un cliente nativo podría mandar HEVC sin transcodificar, lo que mejora la calidad con el mismo bitrate. Queda como mejora (T-607).
- **Latencia en modo Tailscale:** suma un salto (PS5 → PC → Steam Deck). En la red de casa, Automático elige LAN, así que Tailscale es sobre todo para fuera de casa.

## Pruebas

- `chiaki-unit`:
  - `input v1` con los vectores compartidos;
  - cabecera del audio del nodo;
  - elección de Automático con descubrimiento simulado.
- Manual en el Steam Deck con el PS5: CA-16.1 a CA-16.6, y la latencia con cámara en los dos modos frente a chiaki-ng sin cambios.
