import { describe, expect, it } from 'vitest';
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
