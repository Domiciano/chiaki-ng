# FS-13 · Ratón, teclado y touch en el PC

| ID | Versión | Estado | TS relacionadas |
|---|---|---|---|
| FS-13 | v0.4.0 | Borrador | [TS-15](../technical/TS-15-entrada-pc.md) |

## Objetivo

Controlar el PC desde el navegador como en las apps de Moonlight: ratón y teclado en un computador, y touch en el celular o la tablet.

## Actores

Jugador.

## Historias de usuario

- Como jugador en un computador, quiero que el ratón y el teclado lleguen al PC, también en juegos que capturan el ratón.
- Como jugador en el iPhone, quiero usar la pantalla como trackpad para mover el cursor, o tocar directamente donde quiero hacer clic.
- Como jugador en el iPhone, quiero un teclado en pantalla para escribir en el PC.

## Modos de entrada

El botón de modo de la barra del stream alterna entre los modos disponibles en el dispositivo:

| Modo | Dispositivo | Comportamiento |
|---|---|---|
| **Mando** | Todos | Como con el PS5 ([FS-05](../../v0.1.0/functional/FS-05-control-bluetooth.md)). Sunshine crea un mando virtual (Xbox, o DualShock 4 o DualSense si el mando es de Sony, para la vibración y el touchpad) |
| **Ratón y teclado** | Computador | Ratón **capturado** (movimiento relativo, para juegos) tras un clic en el video; `Esc` mantenido 1 s lo suelta. Ratón **libre** (posición absoluta, para el escritorio) con el interruptor "Cursor libre" de la barra. El teclado va tal cual al PC |
| **Trackpad** | Táctil | Un dedo mueve el cursor de forma relativa; toque = clic izquierdo; toque con dos dedos = clic derecho; dos dedos arrastrando = scroll; tocar y mantener = arrastrar |
| **Touch directo** | Táctil | Los toques van a Windows como pantalla táctil (multitáctil). Toque = clic en el punto tocado |

## Flujo principal

1. Al entrar al stream del PC, el modo inicial es el último usado en ese dispositivo. En la primera sesión es Ratón y teclado en un computador, y Trackpad en un dispositivo táctil.
2. En Ratón y teclado, el primer clic sobre el video captura el ratón. Un aviso indica cómo soltarlo.
3. En móvil, el botón de teclado de la barra abre el teclado del sistema. Lo escrito va al PC tecla a tecla, con una fila extra para `Esc`, `Tab`, `Ctrl`, `Alt`, `Win` y las flechas.

## Reglas

- **R1:** con el ratón capturado y en pantalla completa, Chrome y Edge capturan también los atajos del sistema (`Alt+Tab`, `Win`, `Ctrl+W`) con la Keyboard Lock API y los envían al PC. Safari y Firefox no la tienen: esos atajos se quedan en el dispositivo.
- **R2:** el iPhone y el iPad no tienen ratón capturado. El modo Ratón y teclado solo existe si hay un ratón físico, y entonces usa el ratón libre.
- **R3:** las teclas se envían por posición física (`KeyboardEvent.code`), traducidas a los códigos virtuales de Windows. La distribución de teclado la decide Windows.
- **R4:** al perder el foco, cambiar de pestaña o soltar el ratón, se sueltan todas las teclas y botones pulsados.
- **R5:** la sensibilidad del trackpad (0,5×–3×, por defecto 1×) y "Desplazamiento natural" se guardan en el navegador.
- **R6:** el teclado como mando de v0.1.0 ([TS-05](../../v0.1.0/technical/TS-05-mapeo-de-entrada.md)) sigue disponible en el modo Mando para el PC.

## Criterios de aceptación

- **CA-13.1** Dado un juego en primera persona en Chrome con el ratón capturado, cuando el jugador mueve el ratón, entonces la cámara gira de forma proporcional y el cursor del sistema no aparece.
- **CA-13.2** Dado el escritorio con "Cursor libre", cuando el jugador hace clic sobre un icono, entonces el clic cae en el icono.
- **CA-13.3** Dado Chrome en pantalla completa con el ratón capturado, cuando el jugador pulsa `Alt+Tab`, entonces cambia la ventana en el PC y no en el computador local.
- **CA-13.4** Dado el modo Trackpad en el iPhone, entonces se cumplen el movimiento, el clic, el clic derecho, el scroll y el arrastre de la tabla de modos.
- **CA-13.5** Dado el modo Touch directo, cuando el jugador hace zoom con dos dedos en un mapa de Windows, entonces el mapa hace zoom.
- **CA-13.6** Dado el teclado en pantalla del iPhone, cuando el jugador escribe "hola" en el Bloc de notas, entonces aparece "hola".
- **CA-13.7** Dada una tecla mantenida, cuando el jugador cambia de pestaña, entonces el PC deja de recibirla pulsada.

## Fuera de alcance

- Lápiz con presión (Apple Pencil).
- Remapeo de teclas o de gestos.
