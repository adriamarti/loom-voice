import { describe, expect, it } from 'vitest';
import { classifyVirtualDevice } from '../../src/renderer/src/audio/DeviceManager';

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
