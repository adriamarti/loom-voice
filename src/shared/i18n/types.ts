export type ResolvedUiLocale =
  | 'en'
  | 'es'
  | 'ca'
  | 'fr'
  | 'de'
  | 'pt'
  | 'it'
  | 'ru'
  | 'zh'
  | 'hi'
  | 'ja'
  | 'ar';
export type UiLocale = 'system' | ResolvedUiLocale;

export const UI_LOCALE_OPTIONS: { id: UiLocale; label: string }[] = [
  { id: 'system', label: 'Auto (macOS)' },
  { id: 'en', label: 'English' },
  { id: 'es', label: 'Español' },
  { id: 'ca', label: 'Català' },
  { id: 'fr', label: 'Français' },
  { id: 'de', label: 'Deutsch' },
  { id: 'pt', label: 'Português' },
  { id: 'it', label: 'Italiano' },
  { id: 'ru', label: 'Русский' },
  { id: 'zh', label: '简体中文' },
  { id: 'hi', label: 'हिन्दी' },
  { id: 'ja', label: '日本語' },
  { id: 'ar', label: 'العربية' },
];

export interface TranslationDictionary {
  // Status & header
  'status.connected': string;
  'status.connecting': string;
  'status.reconnecting': string;
  'status.error': string;
  'status.idle': string;
  'header.showOverlay': string;
  'header.hideOverlay': string;
  'header.connect': string;
  'header.disconnect': string;
  'header.guideTooltip': string;

  // Alerts
  'alert.micDenied.title': string;
  'alert.micDenied.desc': string;
  'alert.noApiKey.title': string;
  'alert.noApiKey.desc': string;
  'alert.noApiKey.enterBtn': string;
  'alert.noApiKey.getBtn': string;
  'alert.error.title': string;
  'alert.noVirtual.title': string;
  'alert.noVirtual.desc': string;
  'alert.noVirtual.rescan': string;

  // Control dock & telemetry
  'mode.translate': string;
  'mode.bypass': string;
  'mode.mute': string;
  'control.testLocalAudio': string;
  'control.stopLocalAudio': string;
  'control.micMeter': string;
  'control.resetContext': string;
  'ptt.title': string;
  'ptt.desc': string;
  'ptt.hold': string;
  'ptt.speaking': string;
  'telemetry.pair': string;
  'telemetry.model': string;
  'telemetry.voice': string;
  'telemetry.voiceOwn': string;
  'telemetry.duration': string;
  'telemetry.estCost': string;
  'telemetry.reconnects': string;
  'telemetry.swapLanguagesTooltip': string;
  'telemetry.swapLanguagesAria': string;

  // Tabs
  'tabs.live': string;
  'tabs.history': string;
  'tabs.audio': string;
  'tabs.translator': string;
  'tabs.glossary': string;
  'tabs.appSettings': string;

  // Live transcript
  'transcript.title': string;
  'transcript.clear': string;
  'transcript.emptyTitle': string;
  'transcript.emptyHint': string;
  'transcript.you': string;
  'transcript.sent': string;
  'transcript.inProgress': string;

  // Audio settings
  'audio.routingTitle': string;
  'audio.refreshList': string;
  'audio.inputLabel': string;
  'audio.inputPlaceholder': string;
  'audio.inputLevel': string;
  'audio.outputLabel': string;
  'audio.outputPlaceholder': string;
  'audio.outputLevel': string;
  'audio.echoCancellation': string;
  'audio.noiseSuppression': string;
  'audio.autoGain': string;
  'audio.monitorTitle': string;
  'audio.optional': string;
  'audio.listenTranslation': string;
  'audio.monitorDesc': string;
  'audio.monitorDeviceLabel': string;
  'audio.monitorDevicePlaceholder': string;
  'audio.monitorVolume': string;

  // Gemini & App settings
  'app.uiLanguageTitle': string;
  'app.uiLanguageDesc': string;
  'app.uiLanguageLabel': string;
  'app.guideTitle': string;
  'app.guideDesc': string;
  'app.guideOpenBtn': string;
  'translator.providerTitle': string;
  'translator.providerDesc': string;
  'translator.providerLabel': string;
  'translator.comingSoon': string;
  'gemini.credentialsTitle': string;
  'gemini.keySaved': string;
  'gemini.noKey': string;
  'gemini.credentialsDesc': string;
  'gemini.replaceKeyLabel': string;
  'gemini.keyLabel': string;
  'gemini.saveKey': string;
  'gemini.savingKey': string;
  'gemini.deleteKey': string;
  'gemini.keySavedFeedback': string;
  'gemini.keySaveError': string;
  'gemini.modelsTitle': string;
  'gemini.liveAutoApply': string;
  'gemini.sourceLangLabel': string;
  'gemini.sourceLangPlaceholder': string;
  'gemini.targetLangLabel': string;
  'gemini.targetLangPlaceholder': string;
  'gemini.modelLabel': string;
  'gemini.modelPlaceholder': string;
  'gemini.voiceLabel': string;
  'gemini.voicePlaceholder': string;
  'gemini.voiceSamplesTitle': string;
  'gemini.voiceSamplesHelp': string;
  'gemini.voiceOwnActive': string;
  'gemini.voicePlayTooltip': string;
  'gemini.voiceStopTooltip': string;
  'gemini.voicePreviewError': string;

  // Voice descriptions
  'voice.auto': string;
  'voice.Kore': string;
  'voice.Puck': string;
  'voice.Charon': string;
  'voice.Fenrir': string;
  'voice.Aoede': string;
  'voice.Leda': string;
  'voice.Orus': string;
  'voice.Zephyr': string;

  // VAD & turn-taking
  'vad.title': string;
  'vad.nativeActiveTitle': string;
  'vad.nativeActiveDesc': string;
  'vad.nativeBadge': string;
  'vad.modeTitle': string;
  'vad.modeSubtitle': string;
  'vad.simultaneous.label': string;
  'vad.simultaneous.badge': string;
  'vad.simultaneous.short': string;
  'vad.simultaneous.tooltip': string;
  'vad.auto.label': string;
  'vad.auto.short': string;
  'vad.auto.tooltip': string;
  'vad.ptt.label': string;
  'vad.ptt.short': string;
  'vad.ptt.tooltip': string;
  'vad.silenceLabel': string;
  'vad.silenceTooltip': string;
  'vad.maxClauseLabel': string;
  'vad.maxClauseTooltip': string;
  'vad.bargeInTitle': string;
  'vad.bargeInDesc': string;
  'vad.bargeInTooltip': string;

  // Glossary
  'glossary.title': string;
  'glossary.count': string;
  'glossary.desc': string;
  'glossary.inputLabel': string;
  'glossary.addBtn': string;
  'glossary.empty': string;
  'glossary.removeAria': string;

  // Overlay HUD
  'overlay.modeTranslating': string;
  'overlay.modeBypass': string;
  'overlay.modeMuted': string;
  'overlay.youLabel': string;
  'overlay.sentLabel': string;
  'overlay.waitingVoice': string;
  'overlay.waitingTranslation': string;
  'overlay.ariaTranslate': string;
  'overlay.ariaBypass': string;
  'overlay.ariaMute': string;
  'overlay.ariaHide': string;

  // macOS Tray menu
  'tray.tooltip': string;
  'tray.statusActive': string;
  'tray.statusIdle': string;
  'tray.modeTranslating': string;
  'tray.modeBypass': string;
  'tray.modeMuted': string;
  'tray.connect': string;
  'tray.disconnect': string;
  'tray.setTranslate': string;
  'tray.setBypass': string;
  'tray.setMute': string;
  'tray.showOverlay': string;
  'tray.hideOverlay': string;
  'tray.openMain': string;
  'tray.quit': string;

  // Incoming call translation controls & dock
  'incoming.label': string;
  'incoming.modeAudio': string;
  'incoming.modeText': string;
  'incoming.callMeter': string;
  'incoming.setupRequired': string;
  'incoming.targetAppLabel': string;
  'incoming.targetAppAll': string;
  'incoming.targetAppRefreshAria': string;
  'incoming.targetAppHint': string;

  // Live transcript (bidirectional)
  'transcript.filterAll': string;
  'transcript.filterSelf': string;
  'transcript.filterRemote': string;
  'transcript.remote': string;
  'transcript.originalLabel': string;
  'transcript.translating': string;
  'transcript.emptyBidirectional': string;

  // Incoming audio settings
  'audio.incomingTitle': string;
  'audio.incomingEnable': string;
  'audio.incomingDesc': string;
  'audio.incomingInputLabel': string;
  'audio.incomingInputPlaceholder': string;
  'audio.incomingInputLevel': string;
  'audio.incomingModeLabel': string;
  'audio.incomingModeAudio': string;
  'audio.incomingModeText': string;
  'audio.incomingOutputLevel': string;
  'audio.incomingOutputLabel': string;
  'audio.incomingOutputPlaceholder': string;
  'audio.incomingVolume': string;
  'audio.incomingDuckingLabel': string;
  'audio.incomingDuckingDesc': string;
  'audio.incomingDuckingToggle': string;
  'audio.incomingOriginalVolume': string;
  'audio.incomingPassthroughLabel': string;
  'audio.incomingPassthroughDesc': string;
  'audio.incomingPassthroughVolume': string;
  'audio.incomingLoopbackTitle': string;
  'audio.incomingLoopbackDesc': string;
  'audio.incomingSourceLabel': string;
  'audio.incomingSourceSystem': string;
  'audio.incomingSourceDevice': string;
  'audio.incomingSystemInfo': string;
  'audio.openPrivacySettings': string;

  // LoomVoice native virtual microphone driver
  'driver.installTitle': string;
  'driver.updateTitle': string;
  'driver.installDesc': string;
  'driver.installBtn': string;
  'driver.updateBtn': string;
  'driver.installing': string;
  'driver.installedBadge': string;
  'driver.uninstallBtn': string;

  // Start translation preflight checks
  'preflight.title': string;
  'preflight.missingApiKey': string;
  'preflight.missingDriver': string;
  'preflight.micDenied': string;
  'preflight.missingIncomingDevice': string;
  'preflight.goToAudio': string;
  'preflight.dismissAria': string;

  // Translator settings (incoming voice)
  'gemini.incomingVoiceLabel': string;
  'gemini.incomingVoicePlaceholder': string;

  // Overlay HUD (bidirectional)
  'overlay.remoteLabel': string;
  'overlay.selfLabel': string;
  'overlay.waitingRemote': string;
  'overlay.modeAudioShort': string;
  'overlay.modeTextShort': string;
  'overlay.ariaToggleIncomingAudio': string;

  // Conversation history & PDF export
  'history.title': string;
  'history.capacityBadge': string;
  'history.clearAll': string;
  'history.emptyTitle': string;
  'history.emptyHint': string;
  'history.exportPdf': string;
  'history.exportingPdf': string;
  'history.exportedNotice': string;
  'history.openPdf': string;
  'history.showTranscript': string;
  'history.hideTranscript': string;
  'history.deleteAria': string;
  'history.turnsCount': string;

  'pdf.documentTitle': string;
  'pdf.outboundOnly': string;
  'pdf.pageLabel': string;
  'pdf.metaLanguages': string;
  'pdf.metaRemoteSource': string;
  'pdf.metaDuration': string;
  'pdf.metaModel': string;
  'pdf.transcriptSection': string;
  'pdf.saveDialogTitle': string;
}

export type TranslationKey = keyof TranslationDictionary;
