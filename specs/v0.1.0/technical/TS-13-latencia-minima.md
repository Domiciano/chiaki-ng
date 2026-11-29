# TS-13 · Latencia mínima

| ID | Versión | Estado | FS que cubre |
|---|---|---|---|
| TS-13 | v0.1.0 | Borrador | [FS-04](../functional/FS-04-streaming.md) (R5, CA-04.12, CA-04.13), [FS-06](../functional/FS-06-ajustes.md) (Prioridad) |

## Contexto

En casa (Wi-Fi, ruta directa de Tailscale) la "latencia estimada" del overlay está en ~30 ms. Esa cifra es RTT/2 + `totalProcessingDelay` por frame (jitter buffer + decodificación). No incluye:

- la captura y la codificación en el PS5 (~8–15 ms),
- el reensamblado y la FEC en `chiaki-lib` (hasta un frame),
- el muestreo del mando en el navegador (hasta 16,7 ms con `requestAnimationFrame` a 60 Hz, 33 ms si el sistema baja a 30 Hz),
- la composición y el refresco de la pantalla (8–17 ms).

Lo que la app puede recortar es el jitter buffer, el muestreo del mando y, en parte, el tiempo de red. El resto depende del PS5 y de la pantalla.

## Diseño

### 1. Retardo de reproducción cero (`playout-delay`)

- El puente ofrece la extensión RTP `http://www.webrtc.org/experiments/rtp-hdrext/playout-delay` en la línea de video y la escribe en cada paquete con `min = max = 0`. libdatachannel v0.24 ya la soporta: `RtpPacketizationConfig::playoutDelayId`, `playoutDelayMin`, `playoutDelayMax`.
- Con `0/0`, Chrome y Safari (libwebrtc) pintan cada frame en cuanto se decodifica, sin el suavizado del jitter buffer. Se suma a `jitterBufferTarget = 0`, que ya se aplica en `StreamPeer`.
- Solo se escribe si el navegador acepta la extensión en la respuesta SDP (`a=extmap` con la misma URI). Si no, no cambia nada.
- Depende de la **prioridad** de la consola ([FS-06](../functional/FS-06-ajustes.md)):
  - `latencyMode: "low"` (Latencia mínima): `playout-delay 0/0` y `jitterBufferTarget = 0`. El video nunca espera; el audio sí (su jitter buffer crece con las pérdidas), así que en redes con pérdidas el sonido se atrasa respecto a la imagen.
  - `latencyMode: "balanced"` (Equilibrado, **por defecto**): sin la extensión y con `jitterBufferTarget = 0`. Es la configuración que tenía la app antes de TS-13: el colchón del video es mínimo pero crece con el jitter, de modo que sigue más o menos al del audio.
  - `latencyMode: "smooth"` (Fluidez): sin la extensión y con el colchón del navegador (`jitterBufferTarget = null`). Para redes con mucho jitter (DERP, datos móviles), donde pintar sin colchón produce tirones.
- El audio va siempre en su propio stream (`msid` `chiaki-audio`) para que el navegador no retrase el video por él. Se probó ponerlo en el stream del video en "smooth" (lip-sync): el video quedó ~570 ms atrasado, porque las marcas de tiempo del audio (muestras) y del video (reloj del puente) no comparten referencia. Se descartó.
- La oferta lleva `a=x-chiaki-latency-mode:<modo>` en la sección de video; el navegador la lee para fijar `jitterBufferTarget`. Con puentes anteriores: extensión → "low"; si no, "balanced".
- El overlay muestra el colchón del audio y, si supera en 60 ms o más al del video (fuera de "Fluidez"), avisa: "El sonido va ~N ms detrás de la imagen por la red".

### 2. Muestreo del mando

- El bucle de `GamepadPoller` deja de depender de `requestAnimationFrame`: un temporizador de 4 ms (`setTimeout` encadenado, o un `MessageChannel` si el navegador agrupa los temporizadores) lee `navigator.getGamepads()` y envía solo si el estado cambió (más el keepalive actual).
- `requestAnimationFrame` se para con la pestaña oculta y baja a 30 Hz en el Modo de bajo consumo de iOS, lo que añadiría hasta 33 ms. El temporizador también se pausa con `visibilitychange`, como ahora.
- **Teclado:** `keydown`/`keyup` envían el estado en el mismo evento, sin esperar a la siguiente vuelta del bucle.
- Coste: ~250 lecturas por segundo de `getGamepads()`, que es barato. Los envíos por el DataChannel solo ocurren cuando algo cambia.

### 3. Desglose en el overlay

El overlay separa la cifra estimada en sus partes, para saber qué recortar:

```
Latencia estimada 24 ms = red 3 · jitter buffer 6 · decodif. 2 · mando ≤4
Prioridad: equilibrado · audio 40 ms de buffer
```

El mando muestra el intervalo de muestreo vigente (4 ms, o el de `requestAnimationFrame` si el navegador ignora el temporizador).

### 4. Medición de extremo a extremo

Procedimiento manual, en [TS-07](TS-07-pruebas.md):

1. Cámara a 240 fps (cámara lenta del iPhone) que vea a la vez el mando y la pantalla del cliente.
2. En un menú del PS5, pulsar la cruceta 20 veces.
3. Contar los frames entre que baja el botón y se mueve la selección en pantalla (1 frame = 4,17 ms).
4. Repetir con el cliente de escritorio de chiaki-ng en la misma red. Es la referencia del ROADMAP (±15 ms).

### 5. Audio como en chiaki

Ni chiaki ni la app web sincronizan audio y video: cada uno se reproduce en cuanto llega. En chiaki (`gui/src/streamsession.cpp`) el audio Opus decodificado va a una cola de SDL con un tamaño base (`audio_buffer_size`, 9600 bytes = 50 ms por defecto). Se rellena hasta 2× ese tamaño y, si pasa de 3×, se vacía y sigue desde lo más nuevo (`SDL_ClearQueuedAudio`). Así el sonido nunca se queda atrasado mucho tiempo.

En el navegador, el audio de WebRTC pasa por el jitter buffer del navegador (NetEq), que la app no puede vaciar. Con pérdidas crecía y el sonido quedaba atrasado (2026-11-21). Desde T-38 la app reproduce el audio con la regla de chiaki:

- **Desactivado (2026-11-29).** Con la cola propia el sonido se sentía entrecortado cuando saltaban los descartes. El navegador ya no pide el audio por el DataChannel: el audio va por la pista de WebRTC con el jitter buffer del navegador, como antes de T-38. El puente sigue ofreciendo el canal y `DcAudioPlayer` queda en el código sin usar.
- El puente abre un DataChannel `audio` (sin orden ni reenvíos) y manda cada paquete Opus del PS5 con una cabecera de 8 bytes: versión `1`, reservado, secuencia `u16` y marca de tiempo `u32` en muestras a 48 kHz, en little-endian (`src/audioframe.hpp`). Hasta que el navegador lo pide con un byte `1` por ese canal, el audio sigue por la pista de WebRTC.
- El navegador lo pide solo si tiene WebCodecs con Opus (`AudioDecoder.isConfigSupported`) y `AudioWorklet` a 48 kHz. Si no, se queda con la pista de WebRTC, como antes.
- `DcAudioPlayer` descarta los paquetes que llegan fuera de orden, los decodifica con `AudioDecoder` y los pasa a un `AudioWorklet` con una cola circular. La cola tiene un objetivo según la prioridad (20 / 40 / 80 ms para Latencia mínima / Equilibrado / Fluidez). Empieza a sonar al llegar al objetivo. Si pasa de 3× el objetivo, descarta lo viejo y baja al objetivo. Si se vacía, suena silencio y vuelve a esperar al objetivo.
- Diferencias con chiaki: los objetivos son menores, porque el navegador no tiene el búfer de dispositivo de SDL además de la cola. Y tras quedarse vacía espera al objetivo antes de volver a sonar, para no dar chasquidos. En el iPhone se pide `navigator.audioSession.type = "playback"` para que suene con el interruptor de silencio, y el `AudioContext` arranca con el primer toque si iOS lo deja suspendido.
- El overlay muestra "audio como chiaki: N ms (cola T) · cortes · descartes". N es la cola más la latencia de salida del dispositivo.

### 6. Fluidez: margen y ritmo parejo

Del PS5 al PC la red es de cable (0,75 ms de ida y vuelta, sin frames perdidos). Los tirones nacen en el tramo del PC al navegador, así que se tratan ahí. Descartar no sirve: en video cada frame depende del anterior, y en audio NetEq ya acelera el sonido sin cortes cuando le sobra (la cola propia de la sección 5 se desactivó por eso).

- **Margen en "Fluidez".** Con `latencyMode: "smooth"` el navegador fija `jitterBufferTarget = 60` ms (`SMOOTH_JITTER_TARGET_MS`) en el receptor de video y en el de audio, el mismo en los dos para que no se desfasen. Cabe un reenvío por NACK y la variación del Wi-Fi. "Latencia mínima" y "Equilibrado" lo dejan en 0, que es el mínimo del navegador. Antes de este cambio "Fluidez" y "Equilibrado" hacían lo mismo en el navegador. Si el navegador no tiene `jitterBufferTarget` ni `playoutDelayHint` (Safari puede no tenerlos), el overlay dice "este navegador no deja poner margen"; la alternativa sería `playout-delay` con un mínimo mayor que 0 desde el puente.
- **Ritmo parejo** (todas las prioridades). El puente ya no marca cada frame con su hora de llegada sino con su posición: `ancla + n / fps` (`src/frameclock.hpp`). Los frames perdidos avanzan `n`. El ancla sigue a la llegada despacio (1 % por frame), para que un reloj del PS5 algo distinto de 60 no se acumule; si la diferencia pasa de 50 ms (un parón), se reancla a la llegada. Las marcas nunca retroceden. Así el navegador pinta a ritmo constante y la variación de llegada la absorbe su búfer.
- **Pendiente, si "paquetes perdidos" sube durante los tirones:** repartir cada frame en unos milisegundos (`rtc::PacingHandler` de libdatachannel) y sumar las pérdidas del navegador al aviso de congestión de chiaki (`chiaki_packet_stats_push_generation`), para que el PS5 baje el bitrate cuando la red del navegador lo pide.

### 7. Recomendaciones (no son código)

Se muestran en la ayuda de la página de Ajustes:

- PS5 por cable de red. Es lo que más se nota: la Wi-Fi del PS5 añade jitter, y el jitter obliga al navegador a esperar.
- Cliente en Wi-Fi de 5 GHz, cerca del punto de acceso.
- 60 FPS: cada frame dura 16,7 ms frente a 33,3 ms a 30 FPS.
- 720p si la red tiene pérdidas: menos paquetes por frame, menos FEC y menos IDR.
- iPhone sin Modo de bajo consumo, porque limita la pantalla y los temporizadores.
- En el iPhone, la app web de la pantalla de inicio en lugar de una pestaña de Safari. No cambia la red, pero evita las barras y el desplazamiento.

## Contratos

- `settings` gana `latencyMode: "low" | "balanced" | "smooth"` (por defecto `"balanced"`), por consola como el resto ([TS-03](TS-03-webrtc-y-senalizacion.md)).
- `session.start` no cambia: el puente lee `latencyMode` de los ajustes de la consola y decide si escribe la extensión.
- DataChannel `audio` (puente → navegador, binario, cabecera de 8 bytes de la sección 5); el navegador manda el byte `1` para recibir el audio por ahí.
- `stats` gana `latencyMode` (informativo); la oferta SDP lleva `a=x-chiaki-latency-mode`. El desglose sale de `getStats()` en el navegador.

## Código de chiaki-ng que se reutiliza

- `gui/src/streamsession.cpp` (`PushAudioFrame`, `AudioOutDrainThreadMain`): la regla de la cola de audio.
- `lib/src/videoreceiver.c`: referencia de cuándo un frame está completo, el punto en el que el puente lo empaqueta.

## Riesgos

- Con `playout-delay 0/0` y jitter alto, el video da tirones. Es la razón de la prioridad "Fluidez".
- Con `playout-delay 0/0` y pérdidas, el sonido se atrasa (visto en el iPhone, 2026-11-21). Por eso "Latencia mínima" dejó de ser el valor por defecto.
- Safari podría ignorar la extensión. Se verifica con `jitterBufferDelay` en `getStats()` antes y después.
- Algunos navegadores limitan los temporizadores a 4 ms o más (y a 1 s en segundo plano). En primer plano basta.

## Pruebas

- Puente: la cabecera del DataChannel `audio` (`audio_dc_frame`). `vitest`: lectura de la cabecera y orden de la secuencia con la vuelta de 16 bits. Playwright (`e2e/audio.spec.ts`): el overlay muestra "audio como chiaki" y la cola no pasa de 3× el objetivo.
- Puente: la oferta incluye `a=extmap:<id> http://www.webrtc.org/experiments/rtp-hdrext/playout-delay`, y los paquetes llevan la extensión solo con `latencyMode: "low"` y la extensión aceptada.
- `vitest`: el bucle de muestreo envía solo cuando cambia el estado, y el teclado envía en el mismo evento.
- Manual: jitter buffer del overlay con "Latencia mínima" frente a "Fluidez" en la Wi-Fi de casa, y la medición con cámara de la sección 4.
