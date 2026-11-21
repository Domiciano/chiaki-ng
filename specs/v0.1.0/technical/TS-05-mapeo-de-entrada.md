# TS-05 · Mapeo de entrada (control Bluetooth)

| ID | Versión | Estado | FS que cubre |
|---|---|---|---|
| TS-05 | v0.1.0 | Borrador | [FS-05](../functional/FS-05-control-bluetooth.md) |

## Contexto

El control se empareja por Bluetooth **con el equipo donde corre el navegador**, no con el PS5 ni con el puente. El navegador lo lee con la Gamepad API y envía el estado por el DataChannel `input` ([TS-03](TS-03-webrtc-y-senalizacion.md)).

## Diseño

**Sondeo (`GamepadPoller`):**

- Se activa con `gamepadconnected` y se detiene con `gamepaddisconnected`.
- Se usa el primer gamepad con `mapping === "standard"`. Si no hay ninguno, el primero conectado, con un aviso en la UI.
- El estado se lee en cada `requestAnimationFrame`.
- El mensaje se envía **cuando cambia el estado** y, como keep-alive, cada 50 ms aunque no cambie.
- Si la pestaña pierde visibilidad, se envía el estado en reposo una vez y se pausa el envío.

**Tabla de botones** (mapeo `standard` → `ChiakiControllerButton`, `lib/include/chiaki/controller.h`):

| Índice Gamepad | Botón DualSense | Chiaki |
|---|---|---|
| 0 | Cruz | `CROSS` |
| 1 | Círculo | `MOON` |
| 2 | Cuadrado | `BOX` |
| 3 | Triángulo | `PYRAMID` |
| 4 / 5 | L1 / R1 | `L1` / `R1` |
| 6 / 7 | L2 / R2 (analógicos) | `l2_state` / `r2_state` (0..255) |
| 8 | Create | `SHARE` |
| 9 | Options | `OPTIONS` |
| 10 / 11 | L3 / R3 | `L3` / `R3` |
| 12..15 | D-pad arriba/abajo/izquierda/derecha | `DPAD_UP/DOWN/LEFT/RIGHT` |
| 16 | PS | `PS` |
| 17 | Touchpad (clic) | `TOUCHPAD` |

**Ejes:**

- Del rango `[-1, 1]` a `int16` con `Math.round(v * 32767)`.
- Los ejes 1 y 3 (Y) no se invierten, porque Chiaki usa la misma convención que SDL (abajo es positivo). Se confirma en el spike.
- La zona muerta radial es configurable (por defecto 0,08). Con el stick dentro de ella, el valor es 0.

**Gatillos:** `buttons[6|7].value` en `[0, 1]` pasa a `uint8` (0..255).

**Modo de entrada:** el botón de entrada de la barra del stream rota entre Mando, Teclado y Táctil y elige una sola fuente: en modo mando solo cuenta el gamepad y el teclado no se captura (ni `preventDefault`); en modo teclado solo cuenta el teclado; en modo táctil solo los controles en pantalla. Se guarda en `localStorage` (`inputMode`: `gamepad`, `keyboard` o `touch`; por defecto `gamepad`). En modo mando sin gamepad detectado, el botón lleva un punto de aviso.

**Teclado** (`keyboardFallback`, en modo teclado). Las teclas se reconocen por su posición física (`KeyboardEvent.code`), sin importar la distribución del teclado:

| DualSense | Tecla |
|---|---|
| L1 / L2 / R1 / R2 | `Z` / `A` / `V` / `F` (L2 y R2 a 255 mientras se pulsan) |
| Cruz / Triángulo / Círculo / Cuadrado | `C` / `D` / `S` / `X` |
| L3 / R3 | `Q` / `R` |
| Create / Options | `W` / `E` |
| Clic en el panel táctil | `Espacio` |
| PS | `Esc` (en pantalla completa de un elemento, el navegador usa `Esc` para salir y no llega a la página) |
| Stick izquierdo | Flechas |
| Stick derecho | `I` arriba, `J` izquierda, `L` derecha, `K` abajo |
| Cruceta | `1` arriba, `2` abajo, `3` izquierda, `4` derecha (también en el teclado numérico) |

- Los sticks van al máximo en la dirección pulsada, y en diagonal se normalizan al círculo unidad. Dos teclas opuestas se anulan.
- No se envía nada mientras el foco está en un campo de texto (PIN, teclado en pantalla) ni con `Ctrl`, `Alt` o `Cmd` pulsados, para no robar atajos del navegador.
- El botón PS también está en la barra de herramientas del stream.

**Táctil** (`TouchControls` + `touchControls.ts`, en modo táctil, FS-05 R5). Una capa transparente sobre la imagen con Pointer Events y `setPointerCapture`: cada dedo es un control y el estado es la unión de todos (`touchState`), enviado en el mismo evento, como el teclado.

- Botones fijos (L1, R1, △○✕□, Create, Options, Panel = `TOUCHPAD`, L3, R3); L2 y R2 van a 255 mientras se tocan.
- Cruceta: la posición del dedo dentro del círculo, en 8 sectores de 45° (las diagonales pulsan dos direcciones), sin dirección en el 25 % central; se puede deslizar sin levantar el dedo.
- Disposición (de abajo arriba a cada lado): stick de 120 px, cruceta o △○✕□ de 108 px, y una fila con L2 L1 / R1 R2 (gatillos hacia fuera); Create, Options, Panel, L3 y R3 en el centro, entre los sticks.
- En vertical (`orientation: portrait`) la vista lleva `touch-mode`: el escenario reserva 314 px abajo (`padding-bottom`) y el video, con `height: auto`, se alinea al fondo: queda justo encima de la fila de gatillos y los controles (304 px de alto) nunca lo tapan.
- Sticks fijos: el dedo que empieza en un stick lo mueve desde su centro, aunque luego salga del círculo. Desviación completa a 50 px del centro, recortada al círculo. Un solo dedo por stick: un toque nuevo sobre el stick lo toma (reemplaza al anterior). Los toques fuera de los controles se ignoran.
- Nada queda pegado aunque iOS pierda un `pointerup`: se suelta el dedo también con `pointercancel` y `lostpointercapture`, y se suelta todo cuando `touchend`/`touchcancel` dicen que no queda ningún dedo en la pantalla, al perder el foco o al ocultarse la página.
- Gestos: la capa tiene `touch-action: none` y `preventDefault` en `touchstart`/`touchmove` (no pasivos), sin selección ni menú de pulsación larga. Durante la sesión, además, el `viewport` lleva `maximum-scale=1, user-scalable=no` y se cancelan `gesturestart`/`gesturechange` de WebKit y los `touchmove` de dos dedos, porque Safari de iOS ignora `user-scalable=no`. Al salir del stream se restaura el `viewport`.
- Al quitar la capa (cambio de modo o fin de sesión) se manda el estado vacío.

**Rumble:** al recibir `rumble {left, right}` por `control`, se llama a:

```ts
gamepad.vibrationActuator?.playEffect("dual-rumble",
  { duration: 100, strongMagnitude: left / 255, weakMagnitude: right / 255 })
```

y se renueva mientras sigan llegando eventos. Si la API no existe, no se hace nada.

### Vibración de los juegos de PS5

Con `enable_dualsense = true` (necesario para que el PS5 trate el mando como DualSense), los juegos de PS5 mandan la vibración por el `haptics_sink` de `chiaki-lib` como PCM estéreo de 16 bits, no como `CHIAKI_EVENT_RUMBLE`. Hoy el puente no registra ese sink y la vibración se pierde.

- El puente registra `chiaki_session_set_haptics_sink` y, como `StreamSession::PushHapticsFrame` del escritorio (`gui/src/streamsession.cpp`), calcula por paquete la amplitud media (`|muestra| × 2`) de cada canal, descarta lo menor de `HAPTIC_RUMBLE_MIN_STRENGTH` (100) y promedia 3 paquetes (cada 30 ms).
- Envía `rumble { left, right, source: "haptics" }` (0..255) por `control` solo cuando cambia, y un `0/0` cuando el juego deja de vibrar. Como máximo ~33 mensajes por segundo.
- El navegador aplica la intensidad local (Apagada ×0, Débil ×0,5, Normal ×1, Fuerte ×2 con tope) y llama a `playEffect("dual-rumble")` con un efecto largo (5 s) que el siguiente nivel reemplaza, porque los niveles solo llegan cuando cambian; con `0/0` llama a `reset()`.
- Los `CHIAKI_EVENT_RUMBLE` (juegos de PS4) se siguen enviando igual, con `source: "rumble"`.
- La intensidad que pide el PS5 (`CHIAKI_EVENT_HAPTIC_INTENSITY`) se aplica en el puente antes de enviar.
- Con WebHID activo (v0.3.0), el mismo `rumble` va por el reporte de salida 0x31 en lugar de `vibrationActuator`.

**Atajos reservados:**
- PS + Options mantenidos 1 s: alternar el overlay de estadísticas.
- PS + Create mantenidos 1 s: salir del stream.

Mientras se mantienen, estos combos no se envían al PS5.

## Código de chiaki-ng que se reutiliza

- `lib/include/chiaki/controller.h`: los valores de los bits.
- `gui/src/controllermanager.cpp`: referencia del mapeo SDL a Chiaki, para conservar las mismas convenciones de ejes y gatillos.

## Riesgos

- Firefox puede reportar un mapeo distinto de `standard` para el DualSense. Se mitiga con una tabla alternativa por `gamepad.id`, si la prueba manual lo confirma.
- Los botones PS y touchpad (16/17) no siempre se exponen en todos los navegadores.

## Pruebas

`vitest`: tabla de mapeo, zona muerta, conversión de ejes y gatillos, y codificación binaria con vectores compartidos con el puente. Prueba manual con un DualSense por Bluetooth ([TS-07](TS-07-pruebas.md)).
