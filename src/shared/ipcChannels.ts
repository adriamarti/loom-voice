export const IPC_CHANNELS = {
  SETTINGS_GET: 'loom-voice:settings:get',
  SETTINGS_UPDATE: 'loom-voice:settings:update',
  SETTINGS_CHANGED: 'loom-voice:settings:changed',

  CREDENTIAL_HAS_KEY: 'loom-voice:credential:hasKey',
  CREDENTIAL_SET_KEY: 'loom-voice:credential:setKey',
  CREDENTIAL_CLEAR_KEY: 'loom-voice:credential:clearKey',

  MIC_PERMISSION_CHECK: 'loom-voice:mic:check',
  MIC_PERMISSION_REQUEST: 'loom-voice:mic:request',

  SESSION_CONNECT: 'loom-voice:session:connect',
  SESSION_DISCONNECT: 'loom-voice:session:disconnect',
  SESSION_RESET_CONTEXT: 'loom-voice:session:resetContext',
  SESSION_SET_MODE: 'loom-voice:session:setMode',
  SESSION_PTT_START: 'loom-voice:session:pttStart',
  SESSION_PTT_END: 'loom-voice:session:pttEnd',

  AUDIO_INPUT_CHUNK: 'loom-voice:audio:inputChunk',
  AUDIO_OUTPUT_CHUNK: 'loom-voice:audio:outputChunk',
  INCOMING_AUDIO_INPUT_CHUNK: 'loom-voice:audio:incomingInputChunk',
  INCOMING_AUDIO_OUTPUT_CHUNK: 'loom-voice:audio:incomingOutputChunk',
  INCOMING_TAP_START: 'loom-voice:tap:start',
  INCOMING_TAP_STOP: 'loom-voice:tap:stop',
  INCOMING_TAP_LEVEL: 'loom-voice:tap:level',
  AUDIO_LEVELS_UPDATE: 'loom-voice:audio:levelsUpdate',

  STATE_GET: 'loom-voice:state:get',
  STATE_CHANGED: 'loom-voice:state:changed',

  TRANSCRIPT_EVENT: 'loom-voice:transcript:event',
  TRANSCRIPT_HISTORY_GET: 'loom-voice:transcript:getHistory',
  TRANSCRIPT_CLEAR: 'loom-voice:transcript:clear',

  OVERLAY_TOGGLE: 'loom-voice:overlay:toggle',
  OVERLAY_SET_VISIBLE: 'loom-voice:overlay:setVisible',

  SYSTEM_OPEN_EXTERNAL: 'loom-voice:system:openExternal',
  SYSTEM_OPEN_AUDIO_CAPTURE_SETTINGS: 'loom-voice:system:openAudioCaptureSettings',
} as const;
