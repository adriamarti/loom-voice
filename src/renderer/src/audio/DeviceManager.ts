import type { AudioDeviceInfo } from '@shared/types';

/**
 * Prioritized virtual audio driver matchers for macOS (and future drivers).
 * Designed so transitioning from BlackHole (MVP) to LoomVoice AudioDriverKit (.dext)
 * requires zero changes in AudioEngine or UI.
 */
const RECOMMENDED_VIRTUAL_PATTERNS = [
  /loom[-\s]?voice\s*virtual/i,
  /blackhole\s*2ch/i,
  /blackhole/i,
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
} {
  if (RECOMMENDED_VIRTUAL_PATTERNS.some((re) => re.test(label))) {
    return { isVirtual: true, isRecommendedVirtual: true };
  }
  if (OTHER_VIRTUAL_PATTERNS.some((re) => re.test(label))) {
    return { isVirtual: true, isRecommendedVirtual: false };
  }
  return { isVirtual: false, isRecommendedVirtual: false };
}

export interface EnumeratedAudioDevices {
  inputs: AudioDeviceInfo[];
  outputs: AudioDeviceInfo[];
  recommendedVirtualOutput: AudioDeviceInfo | null;
  hasVirtualOutput: boolean;
}

export async function enumerateAudioDevices(
  unlockLabels = true
): Promise<EnumeratedAudioDevices> {
  if (!navigator.mediaDevices?.enumerateDevices) {
    return {
      inputs: [],
      outputs: [],
      recommendedVirtualOutput: null,
      hasVirtualOutput: false,
    };
  }

  let rawDevices = await navigator.mediaDevices.enumerateDevices();

  // Chromium hides real device labels (including "BlackHole 2ch") until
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

    const { isVirtual, isRecommendedVirtual } = classifyVirtualDevice(label);
    const info: AudioDeviceInfo = {
      deviceId: d.deviceId,
      label,
      kind: d.kind,
      isVirtual,
      isRecommendedVirtual,
    };

    if (d.kind === 'audioinput') {
      inputs.push(info);
    } else {
      outputs.push(info);
    }
  }

  const recommendedVirtualOutput =
    outputs.find((d) => d.isRecommendedVirtual) ??
    outputs.find((d) => d.isVirtual) ??
    null;

  return {
    inputs,
    outputs,
    recommendedVirtualOutput,
    hasVirtualOutput: recommendedVirtualOutput !== null,
  };
}
