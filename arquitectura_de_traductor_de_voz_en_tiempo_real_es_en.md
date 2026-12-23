# Arquitectura de Traductor de Voz en Tiempo Real (ES $\rightarrow$ EN)

Resumen técnico y hoja de ruta para construir una solución de escritorio local que traduzca tu voz de español a inglés en tiempo real y la inyecte directamente en **Google Meet**, **Microsoft Teams** u otras aplicaciones de videollamada, sin depender de plataformas web externas.

---

## 1. Enfoque de la Solución

La cámara web (ej. Logitech) solo gestiona vídeo; la interceptación debe realizarse a nivel de **audio del sistema operativo** usando un **dispositivo de audio virtual** junto con una aplicación local (**Electron + Node.js**).

### Flujo del Audio
1. **Entrada física:** La app captura tu voz en español desde el micrófono físico.
2. **Procesamiento en tiempo real (Streaming):** El audio se envía por WebSockets a una API Speech-to-Speech nativa (**Gemini Live API**).
3. **Salida virtual:** El audio traducido al inglés se envía al dispositivo de audio virtual (**BlackHole** en macOS o **VB-Cable** en Windows).
4. **Reunión (Meet / Teams):** Se selecciona el dispositivo virtual como el **micrófono de entrada** en la llamada. Los demás participantes escuchan únicamente la voz en inglés.

---

## 2. Stack Tecnológico Recomendado

* **Contenedor de escritorio:** **Electron** + **Node.js**.
* **SDK de IA:** **`@google/genai`** (SDK oficial de Google para JavaScript/TypeScript) conectando mediante `ai.live.connect(...)` a la **Gemini Live API** (o WebSockets directos `wss://` desde el *Renderer* con tokens efímeros).
* **Captura y ruteo de audio en Electron (Renderer):**
  * **Entrada:** `navigator.mediaDevices.getUserMedia()` para capturar el micrófono físico y convertirlo a PCM a $16\text{ kHz}$.
  * **Salida:** `HTMLAudioElement.setSinkId()` para dirigir el stream de audio PCM a $24\text{ kHz}$ directamente al ID del dispositivo virtual (BlackHole / VB-Cable) sin depender de librerías nativas de C++.
* **Drivers de audio virtual:**
  * **macOS:** BlackHole o Loopback.
  * **Windows:** VB-Cable.

### Alternativa de Pipeline (Cascada)
Si en algún momento necesitas clonar tu voz exacta a cambio de un poco más de latencia:
* $\text{STT (Deepgram / Whisper)} \rightarrow \text{Traducción (LLM / DeepL)} \rightarrow \text{TTS (ElevenLabs / Cartesia)}$.

---

## 3. Gestión de VAD y Turnos en Gemini Live API

* **VAD Integrado:** Gemini Live API incluye **Voice Activity Detection (VAD)** automático en el servidor. Detecta cuándo empiezas y terminas de hablar y dispara la traducción en audio automáticamente.
* **Problema de *Barge-in* (Interrupción):** En un asistente normal, si hablas mientras Gemini habla, se corta la reproducción. En traducción simultánea, si sigues hablando en español mientras aún se reproduce la frase anterior en inglés, el VAD puede cortar la traducción a medias.
* **Soluciones configurables:**
  * Ajustar la sensibilidad de `automaticActivityDetection` en la configuración de la sesión.
  * Desactivar el VAD automático y enviar señales manuales de inicio/fin de turno (*Push-to-Talk* o detección local).

---

## 4. Funcionalidades Clave para el MVP en Electron

1. **System Instruction de intérprete puro:** Configurar la sesión para que actúe estrictamente como intérprete simultáneo español $\rightarrow$ inglés, manteniendo el tono y sin responder preguntas ni añadir comentarios.
2. **Ventana flotante (*Always-on-top*) con transcripción dual:** Mostrar en pantalla `input_transcription` (lo que dijiste) y `output_transcription` (lo que se envió en inglés) para validar la precisión en vivo.
3. **Atajo global (*Bypass*):** Usar `globalShortcut` en Electron para alternar instantáneamente entre enviar la voz traducida o tu micrófono real sin procesar.

---

## 5. Retos Técnicos a Considerar

* **Latencia conversacional:** Desfase natural de $0.5$ a $1.5$ segundos por contexto gramatical entre español e inglés.
* **Sincronización labial (*Lip-sync*):** El movimiento de la boca en la cámara irá adelantado respecto al audio traducido. Sincronizar vídeo en tiempo real añade alta carga de GPU y latencia extra.
* **Cancelación de eco (AEC):** Es obligatorio usar **auriculares** durante la llamada para evitar que el micrófono capte el audio de los demás y lo traduzca de vuelta.

---

## 6. Referencia de Soluciones Comerciales Existentes

| Categoría | Herramientas | Notas |
| :--- | :--- | :--- |
| **Apps de escritorio (Micrófono virtual)** | EzDubs, Voice.ai, Dubbing AI, VoiceMod, Krisp / Sanas | Crean un driver virtual en el PC. Suscripciones altas frente al coste directo de API. |
| **Nativas en plataformas** | Microsoft Teams (Interpreter), Google Meet (Gemini), Zoom (AI Companion) | Dependen de la licencia del organizador y de la plataforma. |
| **Plataformas externas (Bots)** | Kudo, Interprefy, Wordly | Enfocadas a eventos/SaaS mediante bots que se unen a la llamada. |

### Ventajas de construir la app propia
* **Coste:** Pago por uso directo de la API en lugar de suscripciones mensuales elevadas.
* **Privacidad y contexto:** Control total del micrófono y posibilidad de inyectar glosarios técnicos o vocabulario de empresa en el prompt.
* **Independencia:** Funciona igual en Meet, Teams, Slack, Discord o cualquier navegador.

---

## 7. Próximos Pasos en Antigravity

1. Instalar y configurar el cable de audio virtual (**BlackHole** en macOS o **VB-Cable** en Windows).
2. Inicializar el proyecto **Electron + Node.js** e instalar **`@google/genai`**.
3. Implementar la captura de audio PCM $16\text{ kHz}$ desde el micrófono físico y el ruteo de salida PCM $24\text{ kHz}$ hacia el dispositivo virtual con `setSinkId()`.
4. Configurar la sesión de **Gemini Live API** con el prompt de intérprete y ajustar los parámetros de `automaticActivityDetection`.
5. Añadir la UI minimalista con transcripción dual y el atajo global para *Bypass* / Mute.