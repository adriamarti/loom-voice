import { describe, expect, it } from 'vitest';
import type { AudioDeviceInfo } from '@shared/types';
import {
  classifyVirtualDevice,
  findRecommendedIncomingInput,
  isSameVirtualAudioBus,
} from '../../src/renderer/src/audio/DeviceManager';

describe('classifyVirtualDevice', () => {
  it('marks LoomVoice as top-priority native virtual device', () => {
    expect(classifyVirtualDevice('LoomVoice')).toEqual({
      isVirtual: true,
      isRecommendedVirtual: true,
      isLoomVoiceVirtual: true,
    });
    expect(classifyVirtualDevice('LoomVoice Virtual Mic')).toEqual({
      isVirtual: true,
      isRecommendedVirtual: true,
      isLoomVoiceVirtual: true,
    });
    expect(classifyVirtualDevice('Virtual Audio Device')).toEqual({
      isVirtual: true,
      isRecommendedVirtual: false,
      isLoomVoiceVirtual: false,
    });
  });

  it('classifies other virtual drivers without marking them as physical', () => {
    expect(classifyVirtualDevice('Loopback Audio')).toEqual({
      isVirtual: true,
      isRecommendedVirtual: false,
      isLoomVoiceVirtual: false,
    });
    expect(classifyVirtualDevice('CABLE Input (VB-Audio Virtual Cable)')).toEqual({
      isVirtual: true,
      isRecommendedVirtual: false,
      isLoomVoiceVirtual: false,
    });
  });

  it('does not flag physical macOS microphones or headphones as virtual', () => {
    expect(classifyVirtualDevice('MacBook Pro Microphone')).toEqual({
      isVirtual: false,
      isRecommendedVirtual: false,
      isLoomVoiceVirtual: false,
    });
    expect(classifyVirtualDevice('AirPods Pro')).toEqual({
      isVirtual: false,
      isRecommendedVirtual: false,
      isLoomVoiceVirtual: false,
    });
  });
});

describe('incoming virtual audio bus safety', () => {
  const lvOut: AudioDeviceInfo = {
    deviceId: 'lv-out',
    label: 'LoomVoice (Virtual)',
    kind: 'audiooutput',
    isVirtual: true,
    isRecommendedVirtual: true,
    isLoomVoiceVirtual: true,
  };
  const lvIn: AudioDeviceInfo = {
    deviceId: 'lv-in',
    label: 'LoomVoice',
    kind: 'audioinput',
    isVirtual: true,
    isRecommendedVirtual: true,
    isLoomVoiceVirtual: true,
  };
  const loopbackIn: AudioDeviceInfo = {
    deviceId: 'lb-in',
    label: 'Loopback Audio',
    kind: 'audioinput',
    isVirtual: true,
    isRecommendedVirtual: false,
  };
  const micIn: AudioDeviceInfo = {
    deviceId: 'mic-in',
    label: 'MacBook Pro Microphone',
    kind: 'audioinput',
    isVirtual: false,
    isRecommendedVirtual: false,
  };

  it('detects when outbound output and incoming input share the same virtual bus', () => {
    expect(isSameVirtualAudioBus(lvIn, lvOut)).toBe(true);
    expect(isSameVirtualAudioBus(loopbackIn, lvOut)).toBe(false);
    expect(isSameVirtualAudioBus(micIn, lvOut)).toBe(false);
  });

  it('recommends a distinct secondary virtual input for incoming call capture', () => {
    expect(findRecommendedIncomingInput([micIn, lvIn, loopbackIn], lvOut)?.deviceId).toBe(
      'lb-in'
    );
    expect(findRecommendedIncomingInput([micIn, lvIn], lvOut)).toBeNull();
  });
});
