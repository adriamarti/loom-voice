import type { AudioDeviceInfo } from '@shared/types';

/**
 * Prioritized virtual audio driver matchers for macOS.
 * LoomVoice's native CoreAudio HAL driver ("LoomVoice") always takes top priority
 * ahead of other virtual audio drivers.
 */
const LOOMVOICE_VIRTUAL_PATTERNS = [
  /^loom[-\s]?voice(\s*\(virtual\)|\s+virtual.*)?$/i,
];

const RECOMMENDED_VIRTUAL_PATTERNS = [
  ...LOOMVOICE_VIRTUAL_PATTERNS,
];

const OTHER_VIRTUAL_PATTERNS = [
  /loopback/i,
  /soundflower/i,
  /vb-cable/i,
  /cable\s*(input|output)/i,
  /virtual\s*audio/i,
];

export function classifyVirtualDevice(label: string): {
  isVirtual: boolean;
  isRecommendedVirtual: boolean;
  isLoomVoiceVirtual: boolean;
} {
  const trimmed = label.trim();
  if (LOOMVOICE_VIRTUAL_PATTERNS.some((re) => re.test(trimmed))) {
    return { isVirtual: true, isRecommendedVirtual: true, isLoomVoiceVirtual: true };
  }
  if (RECOMMENDED_VIRTUAL_PATTERNS.some((re) => re.test(trimmed))) {
    return { isVirtual: true, isRecommendedVirtual: true, isLoomVoiceVirtual: false };
  }
  if (OTHER_VIRTUAL_PATTERNS.some((re) => re.test(trimmed))) {
    return { isVirtual: true, isRecommendedVirtual: false, isLoomVoiceVirtual: false };
  }
  return { isVirtual: false, isRecommendedVirtual: false, isLoomVoiceVirtual: false };
}

export function isSameVirtualAudioBus(
  inputDevice: AudioDeviceInfo | undefined,
  outputDevice: AudioDeviceInfo | undefined
): boolean {
  if (!inputDevice || !outputDevice) return false;
  if (!inputDevice.isVirtual || !outputDevice.isVirtual) return false;
  const normalize = (label: string) =>
    label
      .toLowerCase()
      .replace(/\(virtual\)/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  const a = normalize(inputDevice.label);
  const b = normalize(outputDevice.label);
  return a.length > 0 && a === b;
}

export function findRecommendedIncomingInput(
  inputs: AudioDeviceInfo[],
  outboundOutput?: AudioDeviceInfo | null
): AudioDeviceInfo | null {
  const safeVirtuals = inputs.filter(
    (d) => d.isVirtual && !isSameVirtualAudioBus(d, outboundOutput ?? undefined)
  );
  return (
    safeVirtuals.find((d) => d.isRecommendedVirtual) ??
    safeVirtuals[0] ??
    null
  );
}

export interface EnumeratedAudioDevices {
  inputs: AudioDeviceInfo[];
  outputs: AudioDeviceInfo[];
  recommendedVirtualOutput: AudioDeviceInfo | null;
  recommendedVirtualInput: AudioDeviceInfo | null;
  hasVirtualOutput: boolean;
  hasVirtualInput: boolean;
}

export async function enumerateAudioDevices(
  unlockLabels = true
): Promise<EnumeratedAudioDevices> {
  if (!navigator.mediaDevices?.enumerateDevices) {
    return {
      inputs: [],
      outputs: [],
      recommendedVirtualOutput: null,
      recommendedVirtualInput: null,
      hasVirtualOutput: false,
      hasVirtualInput: false,
    };
  }

  let rawDevices = await navigator.mediaDevices.enumerateDevices();

  // Chromium hides real device labels (including "LoomVoice") until
  // getUserMedia({ audio: true }) has been granted at least once in this session.
  const hasEmptyLabels = rawDevices.some(
    (d) => (d.kind === 'audioinput' || d.kind === 'audiooutput') && !d.label
  );

  if (unlockLabels && hasEmptyLabels && navigator.mediaDevices.getUserMedia) {
    try {
      const tempStream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: false,
      });
      for (const track of tempStream.getTracks()) {
        track.stop();
      }
      rawDevices = await navigator.mediaDevices.enumerateDevices();
    } catch {
      // User denied or mic unavailable; fall back to whatever enumerateDevices returned
    }
  }

  const inputs: AudioDeviceInfo[] = [];
  const outputs: AudioDeviceInfo[] = [];

  for (const d of rawDevices) {
    if (d.kind !== 'audioinput' && d.kind !== 'audiooutput') continue;
    if (!d.deviceId) continue;

    const label =
      d.label ||
      (d.kind === 'audioinput'
        ? `Micrófono (${d.deviceId.slice(0, 6)})`
        : `Salida (${d.deviceId.slice(0, 6)})`);

    const { isVirtual, isRecommendedVirtual, isLoomVoiceVirtual } =
      classifyVirtualDevice(label);
    const info: AudioDeviceInfo = {
      deviceId: d.deviceId,
      label,
      kind: d.kind,
      isVirtual,
      isRecommendedVirtual,
      isLoomVoiceVirtual,
    };

    if (d.kind === 'audioinput') {
      inputs.push(info);
    } else {
      outputs.push(info);
    }
  }

  const recommendedVirtualOutput =
    outputs.find((d) => d.isLoomVoiceVirtual) ??
    outputs.find((d) => d.isRecommendedVirtual) ??
    outputs.find((d) => d.isVirtual) ??
    null;

  const recommendedVirtualInput = findRecommendedIncomingInput(
    inputs,
    recommendedVirtualOutput
  );

  return {
    inputs,
    outputs,
    recommendedVirtualOutput,
    recommendedVirtualInput,
    hasVirtualOutput: recommendedVirtualOutput !== null,
    hasVirtualInput: inputs.some((d) => d.isVirtual),
  };
}
