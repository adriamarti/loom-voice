import { describe, expect, it } from 'vitest';
import type { AudioDeviceInfo } from '@shared/types';
import {
  classifyVirtualDevice,
  findRecommendedIncomingInput,
  isSameVirtualAudioBus,
} from '../../src/renderer/src/audio/DeviceManager';

describe('classifyVirtualDevice', () => {
  it('marks LoomVoice Virtual Mic and BlackHole as recommended virtual devices', () => {
    expect(classifyVirtualDevice('LoomVoice Virtual Mic')).toEqual({
      isVirtual: true,
      isRecommendedVirtual: true,
    });
    expect(classifyVirtualDevice('BlackHole 2ch (Virtual)')).toEqual({
      isVirtual: true,
      isRecommendedVirtual: true,
    });
  });

  it('classifies other virtual drivers without marking them as physical', () => {
    expect(classifyVirtualDevice('Loopback Audio')).toEqual({
      isVirtual: true,
      isRecommendedVirtual: false,
    });
    expect(classifyVirtualDevice('CABLE Input (VB-Audio Virtual Cable)')).toEqual({
      isVirtual: true,
      isRecommendedVirtual: false,
    });
  });

  it('does not flag physical macOS microphones or headphones as virtual', () => {
    expect(classifyVirtualDevice('MacBook Pro Microphone')).toEqual({
      isVirtual: false,
      isRecommendedVirtual: false,
    });
    expect(classifyVirtualDevice('AirPods Pro')).toEqual({
      isVirtual: false,
      isRecommendedVirtual: false,
    });
  });
});

describe('incoming virtual audio bus safety', () => {
  const bh2Out: AudioDeviceInfo = {
    deviceId: 'bh2-out',
    label: 'BlackHole 2ch (Virtual)',
    kind: 'audiooutput',
    isVirtual: true,
    isRecommendedVirtual: true,
  };
  const bh2In: AudioDeviceInfo = {
    deviceId: 'bh2-in',
    label: 'BlackHole 2ch',
    kind: 'audioinput',
    isVirtual: true,
    isRecommendedVirtual: true,
  };
  const bh16In: AudioDeviceInfo = {
    deviceId: 'bh16-in',
    label: 'BlackHole 16ch',
    kind: 'audioinput',
    isVirtual: true,
    isRecommendedVirtual: true,
  };
  const micIn: AudioDeviceInfo = {
    deviceId: 'mic-in',
    label: 'MacBook Pro Microphone',
    kind: 'audioinput',
    isVirtual: false,
    isRecommendedVirtual: false,
  };

  it('detects when outbound output and incoming input share the same virtual bus', () => {
    expect(isSameVirtualAudioBus(bh2In, bh2Out)).toBe(true);
    expect(isSameVirtualAudioBus(bh16In, bh2Out)).toBe(false);
    expect(isSameVirtualAudioBus(micIn, bh2Out)).toBe(false);
  });

  it('recommends a distinct secondary virtual input for incoming call capture', () => {
    expect(findRecommendedIncomingInput([micIn, bh2In, bh16In], bh2Out)?.deviceId).toBe(
      'bh16-in'
    );
    expect(findRecommendedIncomingInput([micIn, bh2In], bh2Out)).toBeNull();
  });
});
