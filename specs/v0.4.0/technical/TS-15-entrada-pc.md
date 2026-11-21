# TS-15 · Entrada del PC: ratón, teclado y touch

| ID | Versión | Estado | FS que cubre |
|---|---|---|---|
| TS-15 | v0.4.0 | Borrador | [FS-13](../functional/FS-13-raton-teclado-touch.md), [FS-12](../functional/FS-12-pc-sunshine.md) |

## Contexto

`moonlight-common-c` envía la entrada a Sunshine con funciones `LiSend*`. El navegador captura los eventos y los manda al puente por un DataChannel; el puente llama a la función que corresponde.

## Diseño

**DataChannel `pc-input`:** ordenado y fiable, porque un `keyup` o `buttonup` perdido deja algo pulsado. El movimiento relativo se agrupa cada 4 ms para no saturar el canal. El mando sigue en `input`, no ordenado y sin reenvíos.

**Mensajes binarios** (little-endian; el primer byte es el tipo):

| Tipo | Campos | Función de moonlight-common-c |
|---|---|---|
| `0x01` mover relativo | `dx: i16`, `dy: i16` | `LiSendMouseMoveEvent` |
| `0x02` posición absoluta | `x: u16`, `y: u16`, `w: u16`, `h: u16` (sobre el video) | `LiSendMousePositionEvent` |
| `0x03` botón | `button: u8` (1 izq., 2 medio, 3 der., 4 X1, 5 X2), `down: u8` | `LiSendMouseButtonEvent` |
| `0x04` rueda | `dy: i16`, `dx: i16` (alta resolución, 120 = un paso) | `LiSendHighResScrollEvent`, `LiSendHighResHScrollEvent` |
| `0x05` tecla | `vk: u16` (código virtual de Windows), `down: u8`, `modifiers: u8` | `LiSendKeyboardEvent2` |
| `0x06` texto | `len: u16`, UTF-8 | `LiSendUtf8TextEvent` (teclado en pantalla) |
| `0x07` toque | `type: u8` (down, move, up, cancel), `id: u32`, `x: f32`, `y: f32` (0..1), `pressure: f32` | `LiSendTouchEvent` |
| `0x08` soltar todo | — | Suelta teclas y botones conocidos |

Los vectores de prueba van en `shared/fixtures/pc-input-v1.json`, compartidos por `vitest` y las pruebas del puente, como `input-v1.json`.

**Navegador** (`src/input/pc/`):

- `PointerCapture`: `element.requestPointerLock({ unadjustedMovement: true })` (sin aceleración del sistema, si el navegador lo admite), `movementX/Y` → `0x01`. Al salir del bloqueo → `0x08`.
- `AbsolutePointer`: `pointermove` sobre el `<video>`, corregido por el `object-fit` del video (las bandas negras no cuentan) → `0x02`.
- `KeyboardCapture`: tabla `KeyboardEvent.code` → código VK (p. ej. `KeyA` → `0x41`, `MetaLeft` → `VK_LWIN`, `IntlBackslash` → `VK_OEM_102`). En pantalla completa con el ratón capturado, `navigator.keyboard.lock()` (Chrome y Edge). `Esc` mantenido 1 s suelta la captura y no se envía.
- `Trackpad` y `DirectTouch`: `pointerdown/move/up` con `pointerType === 'touch'`, y `touch-action: none` en el video. Gestos del trackpad con un reconocedor propio: toque menor de 200 ms y 10 px; dos dedos; mantener 400 ms para arrastrar.
- `ScreenKeyboard`: un `<input>` invisible enfocado por el botón de teclado; `beforeinput` → `0x06` y las teclas especiales de la fila extra → `0x05`.
- `blur` y `visibilitychange` → `0x08`.

**Puente:** decodifica, valida rangos y llama a `LiSend*` en el hilo de la sesión. Con la sesión cerrada, descarta.

**Mando en el PC:** el mensaje `input` v1 se traduce a `LiSendMultiControllerEvent`. Al conectar el mando, `LiSendControllerArrivalEvent` declara el tipo:

- Sony (DualSense, DS4) → `LI_CTYPE_PS`, para que Sunshine emule un mando de Sony con touchpad y vibración.
- El resto → `LI_CTYPE_XBOX`.

## Código que se reutiliza

- moonlight-qt `app/streaming/input/keyboard.cpp` y `mouse.cpp`: tabla de teclas a VK y tratamiento de la rueda.
- `frontend/src/input/GamepadPoller.ts` e `inputCodec.ts` del PS5, para el modo Mando.

## Riesgos

- `unadjustedMovement` no existe en Safari: el movimiento sale con la aceleración del Mac.
- Safari en iOS no tiene Pointer Lock ni Keyboard Lock (FS-13 R2, R1).
- Algunas teclas del teclado español (`Backquote`, `IntlBackslash`) necesitan probarse con Windows en español.

## Pruebas

- `vitest`: codificación de `pc-input` contra los vectores, tabla `code` → VK, reconocedor de gestos del trackpad y corrección del `object-fit`.
- Puente: decodificación de los vectores y llamada a la función `LiSend*` correcta (con un doble de prueba).
- Manual: CA de FS-13 en Chrome de un computador y en Safari del iPhone.
