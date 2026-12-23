import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TEXT_LIVE_MODEL,
  resolveLiveModelForModality,
} from '@shared/types';
import { buildInterpreterSystemPrompt } from '../../src/main/providers/promptBuilder';

describe('buildInterpreterSystemPrompt', () => {
  it('enforces strict simultaneous interpreter behavior without answering questions', () => {
    const prompt = buildInterpreterSystemPrompt({
      sourceLanguage: 'es',
      targetLanguage: 'en',
      glossaryTerms: [],
    });

    expect(prompt).toContain('Spanish (es)');
    expect(prompt).toContain('English (en)');
    expect(prompt).toContain('DO NOT answer it');
    expect(prompt).not.toContain('DOMAIN GLOSSARY');
  });

  it('adapts instructions for text-only live translation output', () => {
    const prompt = buildInterpreterSystemPrompt({
      sourceLanguage: 'en',
      targetLanguage: 'es',
      glossaryTerms: [],
      textOnly: true,
    });

    expect(prompt).toContain('written Spanish (es) translation');
    expect(prompt).toContain('plain text only');
    expect(prompt).not.toContain('produce no audio');
  });

  it('injects cleaned glossary terms when provided', () => {
    const prompt = buildInterpreterSystemPrompt({
      sourceLanguage: 'es',
      targetLanguage: 'pt-BR',
      glossaryTerms: ['  Floogic  ', '', 'StyleX', 'LoomVoice'],
    });

    expect(prompt).toContain('DOMAIN GLOSSARY');
    expect(prompt).toContain('- Floogic');
    expect(prompt).toContain('- StyleX');
    expect(prompt).toContain('- LoomVoice');
  });
});

describe('resolveLiveModelForModality', () => {
  it('switches audio-only models to a text-capable Live model in text mode', () => {
    expect(resolveLiveModelForModality('gemini-4-live-translate', 'text')).toBe(
      DEFAULT_TEXT_LIVE_MODEL
    );
    expect(
      resolveLiveModelForModality(
        'gemini-2.5-flash-native-audio-preview-12-2025',
        'text'
      )
    ).toBe(DEFAULT_TEXT_LIVE_MODEL);
    expect(resolveLiveModelForModality('gemini-4-live-translate', 'audio')).toBe(
      'gemini-4-live-translate'
    );
    expect(resolveLiveModelForModality('gemini-4-live', 'text')).toBe('gemini-4-live');
  });
});
