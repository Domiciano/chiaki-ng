# TS-16 · Cáscara nativa de iOS e instalación con AltStore

| ID | Versión | Estado | FS que cubre |
|---|---|---|---|
| TS-16 | v0.5.0 | Borrador | [FS-14](../functional/FS-14-app-ios.md), [FS-15](../functional/FS-15-app-ios-modos.md) |

## Contexto

WebKit no implementa `vibrationActuator` en iOS ([WebKit bug 263022](https://bugs.webkit.org/show_bug.cgi?id=263022)), y todos los navegadores de iOS usan WebKit. Tampoco hay WebHID. El framework Game Controller de iOS sí controla el DualSense: vibración con Core Haptics (`GCController.haptics`, iOS 14), gatillos adaptativos (`GCDualSenseAdaptiveTrigger`, iOS 14.5) y luz (`GCDeviceLight`).

Instalar fuera de la App Store exige firmar la app. Con un Apple ID gratuito la firma dura 7 días; AltStore la renueva con AltServer en el PC, que ya está siempre encendido.

## Diseño

### 1. Cáscara

- Repositorio hermano `stream-ios` (junto a `stream-web` y los puentes), proyecto Xcode en Swift, iOS 16 o posterior. Contiene también los modos LAN e Internet ([TS-17](TS-17-cliente-ios-directo.md)).
- Una sola vista: `WKWebView` a pantalla completa que carga la URL de la app web (configurable la primera vez; por defecto la de Tailscale del PC). Sin barras, con `safe area` como la app de la pantalla de inicio.
- WebRTC, la Gamepad API y el audio funcionan dentro de `WKWebView` igual que en Safari (mismo motor). El mando sigue entrando por la Gamepad API; la cáscara solo añade la salida hacia el mando.
- Ajustes de `WKWebView`: `allowsInlineMediaPlayback`, `mediaTypesRequiringUserActionForPlayback = []`, sin gestos de navegación atrás.

### 2. Puente JS ↔ nativo

- La cáscara inyecta `window.streamShell = { platform: 'ios', version }` antes de cargar la página y registra el manejador `window.webkit.messageHandlers.streamShell`.
- La app web detecta `window.streamShell` y manda por `postMessage`:

| `type` | Payload | Origen |
|---|---|---|
| `rumble` | `left`, `right` (0–255, ya escalados por la intensidad local), `durationMs` | `rumble` del puente ([TS-05](../../v0.1.0/technical/TS-05-mapeo-de-entrada.md)) |
| `trigger_effects` | `typeLeft`, `typeRight`, `left[10]`, `right[10]` | `trigger_effects` ([TS-10](../../v0.3.0/technical/TS-10-webhid-dualsense.md)) |
| `led_color` | `r`, `g`, `b` | `led_color` (TS-10) |
| `player_index` | `index` | `player_index` (TS-10) |
| `test_vibration` | `magnitude` | "Probar vibración" |

- `GamepadPoller.rumble()` usa la cáscara si existe y, si no, `vibrationActuator` como hoy. `canVibrate()` devuelve `true` con la cáscara.
- Nativo: un `CHHapticEngine` por actuador (`GCHapticsLocality.leftHandle` / `rightHandle`), con un patrón continuo cuya intensidad se actualiza en cada `rumble`; 0/0 lo detiene. Los efectos de gatillo se traducen de los 10 bytes del PS5 a `GCDualSenseAdaptiveTrigger` (`setModeFeedback`, `setModeWeapon`, `setModeVibration`, por zonas), como hace `gui/` de chiaki-ng para el DualSense.

### 3. Compilación sin Mac

- AltStore firma cualquier `.ipa` con el Apple ID del jugador, así que el `.ipa` puede ir **sin firmar**.
- **Decisión (2026-11-21): se compila en el Mac del jugador con Xcode** (archivo sin firmar o firmado por AltStore). Alternativa descartada por ahora: un runner macOS de GitHub Actions (`xcodebuild archive` con `CODE_SIGNING_ALLOWED=NO`, y el `.app` empaquetado en `Payload/` como `.ipa`). Requiere subir el repositorio a GitHub (decisión del jugador). Alternativa: compilar en el Mac del jugador con Xcode.
- El `.ipa` se publica como artefacto o release y se abre en AltStore desde el iPhone.

### 4. Instalación desde la app web

- `serve/server.mjs` sirve `/ios/stream-shell.ipa` y `/ios/source.json` desde `stream-web/ios/` (fuera de git; los deja ahí el script que descarga o copia el `.ipa` compilado). Llegan por la misma URL de Tailscale, así que el iPhone necesita la VPN de Tailscale activa, como para jugar.
- `source.json` sigue el formato de fuentes de AltStore: `name`, `identifier` (`net.ts.stream-web.source`), y una app con `bundleIdentifier`, `versions[]` (`version`, `date`, `downloadURL`, `size`, `minOSVersion`), `iconURL` y `localizedDescription`. Una versión nueva de la cáscara solo añade una entrada.
- Ajustes (solo iPhone/iPad sin `window.streamShell`): botones con `altstore://source?url=…` y `altstore://install?url=…` (URL codificada). Las compilaciones "AltStore Classic" recientes usan también `altstore-classic://`: se prueba el primero y, si la página sigue visible a los 2 s, el segundo; si tampoco, el aviso de A5.
- Los esquemas `altstore://install` y `altstore://source` están en la documentación comunitaria de AltStore; se verifican con la versión instalada en el spike T-501.

### 5. Renovación

- AltServer en el PC (Windows) con iTunes e iCloud de la web de Apple, no los de Microsoft Store. Se añade al inicio de Windows.
- "Sincronización por Wi-Fi" del iPhone activada una vez en iTunes, para que AltServer lo vea sin cable.
- AltStore renueva en segundo plano (actualización en segundo plano de iOS) cuando el iPhone y el PC están en la misma red. **No funciona por Tailscale**, porque AltServer busca el iPhone por Bonjour en la LAN.
- Aviso de A1: la cáscara lee la fecha de caducidad de su perfil de aprovisionamiento (`embedded.mobileprovision`) y la expone en `window.streamShell.expiresAt`; la pantalla de Consolas avisa cuando faltan 2 días o menos.

## Código que se reutiliza

- `gui/src/` de chiaki-ng: traducción de los efectos de gatillo del PS5 a los modos del DualSense.
- `stream-web/frontend`: toda la interfaz; solo cambian `GamepadPoller.rumble()`, `canVibrate()` y el manejo de los mensajes de TS-10.

## Riesgos

- La latencia de `WKWebView` podría diferir de la de Safari (CA-14.7). Playwright no corre en iOS, así que se mide con cámara, como CA-04.13.
- Apple puede cambiar las reglas del sideload gratuito (límite de apps, duración de la firma).
- AltStore y AltServer son de terceros (código abierto). Si dejan de mantenerse, la alternativa es SideStore (renueva desde el propio iPhone) o la cuenta de desarrollador de pago (firma de 1 año).
- La vibración por Core Haptics del DualSense en iOS tiene menos detalle que el háptico HD que manda el PS5; es la misma aproximación de la web.

## Pruebas

- Vitest: la app web elige la cáscara cuando existe `window.streamShell` y `vibrationActuator` si no; los mensajes tienen el formato de la tabla.
- Swift (XCTest): traducción de los 10 bytes de cada tipo de efecto de gatillo a modos del DualSense.
- Manual en el iPhone con el DualSense: CA-14.1 a CA-14.6; CA-14.7 con cámara.
