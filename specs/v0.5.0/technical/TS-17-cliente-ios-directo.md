# TS-17 · App de iOS: modo Directo con chiaki-lib y elección de modo

| ID | Versión | Estado | FS que cubre |
|---|---|---|---|
| TS-17 | v0.5.0 | Borrador | [FS-15](../functional/FS-15-app-ios-modos.md) |

## Contexto

La app de iOS de [TS-16](TS-16-cascara-ios.md) es una cáscara que carga la app web del nodo. El modo Directo añade un cliente nativo de Remote Play que no pasa por el PC, como chiaki-ng de escritorio. El protocolo está en `chiaki-lib` (C, sin Qt), que ya compila para Android y Switch, así que se puede compilar para iOS.

## Diseño

### 1. Repositorio y estructura

- **Repositorio hermano:** el `stream-ios-shell` de TS-16 pasa a llamarse `stream-ios` y contiene las dos partes:
  - la cáscara del modo Nodo (`WKWebView`);
  - el cliente del modo Directo (SwiftUI + `chiaki-lib`).
- **Mínimo:** iOS 16.
- **Compilación:** en el Mac del jugador con Xcode, como decide TS-16.
- **`chiaki-lib`:**
  - Entra como XCFramework, compilado desde `../chiaki-ng/lib` con CMake (`CMAKE_SYSTEM_NAME=iOS`, `arm64`, más el simulador).
  - Script `scripts/build-chiaki-lib-ios.sh`, en `stream-ios`.
  - Opciones: `CHIAKI_ENABLE_GUI=OFF`, `CHIAKI_ENABLE_CLI=OFF`, `CHIAKI_ENABLE_TESTS=OFF`, `CHIAKI_LIB_ENABLE_OPUS=ON`, sin FFmpeg (`CHIAKI_ENABLE_FFMPEG_DECODER=OFF`). iOS decodifica con VideoToolbox.
  - Criptografía con OpenSSL 3 compilado para iOS, la misma variante que usan los demás sistemas. mbedTLS (`CHIAKI_LIB_ENABLE_MBEDTLS`) es la alternativa si OpenSSL da problemas al compilar.
  - Dependencias: Opus; nanopb, jerasure y gf-complete van como submódulos de chiaki-ng. curl y json-c solo hacen falta para PSN (v0.2.0) y no se compilan todavía.
- **Puente C ↔ Swift:** un módulo pequeño en C (`ChiakiBridge.c`) con *callbacks* planos. Swift no maneja estructuras de `chiaki-lib` directamente:
  - `session_start(host, regist_key, morning, settings)`;
  - `send_controller(state)`;
  - `on_video(nal, size)`, `on_audio(pcm, frames)` y `on_event(json)`.

### 2. Elección de modo

| Consola | Origen |
|---|---|
| Del nodo | `hosts.list` por la señalización de siempre ([TS-03](../../v0.1.0/technical/TS-03-webrtc-y-senalizacion.md)), desde la URL del nodo guardada |
| Directas | `chiaki_discovery` en la red local y las IP guardadas en el iPhone |

Se unen por `serverMac` (o `hostId`). Cada consola guarda `connection: "auto" | "node" | "direct"` en `UserDefaults`.

**Automático:** antes de mostrar "Conectar", la app manda un descubrimiento unicast a la IP guardada del PS5, con 1 s de espera.
- Si responde, usa Directo.
- Si no, usa Nodo.
- El resultado se muestra en la tarjeta y se repite al volver a la app.

**Modo Nodo:** abre la `WKWebView` de TS-16 en `/stream/<hostId>`. La pantalla de Consolas es nativa en los dos modos, así que la cáscara ya no empieza en la portada de la web.

### 3. Sesión directa

- **Video:**
  - El *sink* de video de `chiaki-lib` entrega cada frame H.264 o HEVC completo (`video_sample_cb`).
  - Se convierte de Annex-B a AVCC y se pasa a un `AVSampleBufferDisplayLayer`.
  - Cada frame lleva `kCMSampleAttachmentKey_DisplayImmediately`: se pinta en cuanto se decodifica, sin reloj de presentación.
  - En "Fluidez" se deja un frame de colchón.
  - Las pérdidas de frame usan el mismo mecanismo de chiaki (`chiaki_session_request_idr`).
- **Audio:**
  - `chiaki-lib` decodifica Opus (`opusdecoder.c`) y entrega PCM 48 kHz estéreo.
  - Un `AVAudioSourceNode` (o una `AudioUnit` RemoteIO) lee de una cola circular con la regla de chiaki ([TS-13](../../v0.1.0/technical/TS-13-latencia-minima.md#5-audio-como-en-chiaki)): objetivo según la prioridad y descarte de lo viejo pasado 3×.
  - La sesión de audio usa `.playback` con `.mixWithOthers` desactivado.
- **Audio háptico del PS5:** el *sink* de hápticos se convierte en vibración con la misma conversión del puente (`hapticsrumble.cpp`, portada a C o Swift), y se reproduce con Core Haptics en el DualSense (TS-16 §2).
- **Entrada:**
  - `GCController` (DualSense, DualShock 4 y mandos MFi/Xbox) se traduce a `ChiakiControllerState` con la misma tabla que la web ([TS-05](../../v0.1.0/technical/TS-05-mapeo-de-entrada.md)).
  - Panel táctil y giroscopio del DualSense: los expone `GCDualSenseGamepad`, y se mandan como hace chiaki-ng (`controllermanager.cpp`).
  - Teclado físico con `GCKeyboard`, y los controles táctiles nativos con la misma disposición que FS-05 R5.
- **Eventos:**
  - Rumble y gatillos: Core Haptics y `GCDualSenseAdaptiveTrigger`.
  - Teclado del PS5: un diálogo nativo.
  - PIN de inicio de sesión: un diálogo nativo.
  - Fin de sesión: el mismo texto que la web.
- **Ajustes de la sesión:** los de chiaki (resolución, FPS, bitrate, códec). El dispositivo decide si puede decodificar HEVC (`VTIsHardwareDecodeSupported`).

### 4. Registro e importación

- **Registro con PIN:**
  - `chiaki_regist` con la cuenta de PSN en Base64 y el PIN, como la web.
  - `regist_key`, `morning` y `serverMac` se guardan en el Llavero, con `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`.
- **"Importar del nodo":**
  - Mensaje nuevo de señalización `hosts.export {hostId}`. El nodo responde con `registKey` y `morning` de esa consola.
  - Solo lo atiende si el cliente llega por la red de casa o por Tailscale (la misma comprobación de origen que la señalización, [FS-01](../../v0.1.0/functional/FS-01-acceso-y-seguridad.md)).
  - Cada exportación queda en el log del nodo, sin las claves.
  - Cambio en el puente: tarea T-508.
- **Despertar:** `chiaki_discovery_wakeup` con la credencial de registro, a la IP guardada.

### 5. Directo fuera de casa por Tailscale

- El PC de casa ya está en Tailscale. Para que el iPhone alcance el PS5 sin pasar por el puente, el PC anuncia la red de casa:
  - `tailscale set --advertise-routes=192.168.1.0/24` (red de casa de este proyecto);
  - el jugador aprueba la ruta en la consola de administración de Tailscale.
- **Paquetes:**
  - El túnel tiene MTU 1280 y `chiaki-lib` negocia el tamaño de paquete con el PS5.
  - Riesgo: si el PS5 manda paquetes más grandes, se fragmentan. Se mide en T-512.
- **Descubrimiento:** por el túnel no hay *broadcast*, así que se usa la IP guardada (unicast).
- **Despertar:** el paquete de encendido es UDP unicast a la IP del PS5, y pasa por la ruta.

### 6. Permisos de iOS

- **`NSLocalNetworkUsageDescription`:** "Para encontrar y conectar con tu PS5 en la red de casa."
- **Descubrimiento por *broadcast*:**
  - Necesita el *entitlement* `com.apple.developer.networking.multicast`, que Apple solo concede a cuentas de pago.
  - Con el Apple ID gratuito no hay *broadcast*: se usa descubrimiento unicast a IP conocidas, la del nodo o la escrita a mano.
  - Se comprueba en el spike T-509.
- **`UIBackgroundModes`:** ninguno. Al pasar a segundo plano se suelta el mando y se para la sesión, igual que la web.

## Contratos

- **Señalización** (nodo): `hosts.export {hostId}` → `{hostId, registKey, morning, serverMac}`. Solo para clientes de la red de casa o de Tailscale, y se registra en el log.
- **Consumo de datos:** `usage.add {hostId, bytes, seconds, network, mode: "direct"}`, para que el nodo guarde las sesiones directas en su historial (FS-15 R4).
- **Llavero:** servicio `stream-ios.console`, cuenta `serverMac`, con un JSON `{registKey, morning, name, ip}`.

## Código de chiaki-ng que se reutiliza

- `lib/` entero: sesión, Takion, FEC, discovery, regist, Opus y la cola de controlador.
- `gui/src/streamsession.cpp`: la regla de la cola de audio y el manejo de eventos.
- `gui/src/controllermanager.cpp`: el panel táctil y el giroscopio del DualSense.
- `android/`: ejemplo de compilar `chiaki-lib` sin Qt para un sistema móvil, desde el `CMakeLists.txt` raíz.
- `chiaki-web-bridge/src/hapticsrumble.cpp`: la conversión de audio háptico en vibración.

## Riesgos

- **Licencia:** `chiaki-lib` es AGPL-3.0 con excepción de OpenSSL. Para uso propio por AltStore no hay problema, pero el código de `stream-ios` debe ser AGPL si se distribuye.
- **Entitlement de multicast:** sin él no hay descubrimiento automático. Mitigación: IP del nodo o escrita a mano.
- **Fragmentación por Tailscale** (§5): puede dar pérdidas fuera de casa. Mitigación: Automático elige Nodo si las pérdidas pasan de un umbral.
- **Compilación de OpenSSL o Opus para iOS:** es el primer bloqueo posible. Se comprueba en el spike T-509 antes de escribir pantallas.
- **Batería y temperatura:** el modo Directo decodifica en el iPhone igual que Safari, así que el consumo es parecido. El nodo no ahorra decodificación.

## Pruebas

- XCTest:
  - conversión Annex-B → AVCC;
  - cola de audio (objetivo y descarte a 3×);
  - mapeo de `GCController` a `ChiakiControllerState` con los vectores de `shared/fixtures/input-v1.json`;
  - traducción de efectos de gatillo (TS-16).
- Puente: `hosts.export` solo responde a orígenes permitidos y no escribe claves en el log.
- Manual en el iPhone con el PS5:
  - CA-15.1 a CA-15.7;
  - latencia con cámara (CA-15.5) frente al modo Nodo y frente a chiaki-ng de escritorio.
