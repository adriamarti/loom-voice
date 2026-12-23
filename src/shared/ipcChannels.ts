export const IPC_CHANNELS = {
  SETTINGS_GET: 'loomvoice:settings:get',
  SETTINGS_UPDATE: 'loomvoice:settings:update',
  SETTINGS_CHANGED: 'loomvoice:settings:changed',

  CREDENTIAL_HAS_KEY: 'loomvoice:credential:hasKey',
  CREDENTIAL_SET_KEY: 'loomvoice:credential:setKey',
  CREDENTIAL_CLEAR_KEY: 'loomvoice:credential:clearKey',

  MIC_PERMISSION_CHECK: 'loomvoice:mic:check',
  MIC_PERMISSION_REQUEST: 'loomvoice:mic:request',

  SESSION_CONNECT: 'loomvoice:session:connect',
  SESSION_DISCONNECT: 'loomvoice:session:disconnect',
  SESSION_RESET_CONTEXT: 'loomvoice:session:resetContext',
  SESSION_SET_MODE: 'loomvoice:session:setMode',
  SESSION_PTT_START: 'loomvoice:session:pttStart',
  SESSION_PTT_END: 'loomvoice:session:pttEnd',

  AUDIO_INPUT_CHUNK: 'loomvoice:audio:inputChunk',
  AUDIO_OUTPUT_CHUNK: 'loomvoice:audio:outputChunk',
  AUDIO_LEVELS_UPDATE: 'loomvoice:audio:levelsUpdate',

  STATE_GET: 'loomvoice:state:get',
  STATE_CHANGED: 'loomvoice:state:changed',

  TRANSCRIPT_EVENT: 'loomvoice:transcript:event',
  TRANSCRIPT_HISTORY_GET: 'loomvoice:transcript:getHistory',
  TRANSCRIPT_CLEAR: 'loomvoice:transcript:clear',

  OVERLAY_TOGGLE: 'loomvoice:overlay:toggle',
  OVERLAY_SET_VISIBLE: 'loomvoice:overlay:setVisible',

  SYSTEM_OPEN_EXTERNAL: 'loomvoice:system:openExternal',
} as const;
