import { describe, expect, it, vi } from 'vitest';
import type { SavedConversation } from '@shared/types';

vi.mock('electron', () => ({
  app: { getPath: () => '/tmp' },
  BrowserWindow: vi.fn(),
  dialog: { showSaveDialog: vi.fn() },
}));

import {
  buildConversationPdfHtml,
  buildPdfFooterTemplate,
  buildPdfHeaderTemplate,
  escapeHtml,
  formatConversationFilename,
  formatDurationLabel,
} from '../../src/main/export/conversationPdfExporter';

const sampleConversation: SavedConversation = {
  id: 'conv-sample',
  startedAt: new Date('2026-05-12T10:30:00Z').getTime(),
  endedAt: new Date('2026-05-12T10:42:15Z').getTime(),
  durationSec: 735,
  sourceLanguage: 'es',
  targetLanguage: 'en',
  incomingEnabled: true,
  incomingSourceLabel: 'Google Chrome',
  incomingTargetAppBundleId: 'com.google.Chrome',
  model: 'gemini-4-live-translate',
  estimatedCostUsd: 0.042,
  entries: [
    {
      id: 'e1',
      speaker: 'self',
      direction: 'input',
      text: 'Hola equipo <script>alert(1)</script>',
      isFinal: true,
      timestamp: new Date('2026-05-12T10:30:10Z').getTime(),
      language: 'es',
    },
    {
      id: 'e2',
      speaker: 'self',
      direction: 'output',
      text: 'Hello team',
      isFinal: true,
      timestamp: new Date('2026-05-12T10:30:12Z').getTime(),
      language: 'en',
    },
    {
      id: 'e3',
      speaker: 'remote',
      direction: 'input',
      text: 'Welcome to the sprint review',
      isFinal: true,
      timestamp: new Date('2026-05-12T10:31:00Z').getTime(),
      language: 'en',
    },
    {
      id: 'e4',
      speaker: 'remote',
      direction: 'output',
      text: 'Bienvenidos a la revisión del sprint',
      isFinal: true,
      timestamp: new Date('2026-05-12T10:31:02Z').getTime(),
      language: 'es',
    },
  ],
};

describe('conversationPdfExporter', () => {
  it('renders a branded DIN A4 HTML document with call details and escaped transcript', () => {
    const html = buildConversationPdfHtml(sampleConversation, 'es');

    expect(html).toContain('size: A4 portrait;');
    expect(html).toContain('data:image/svg+xml;base64,');
    expect(html).toContain('LoomVoice');
    expect(html).toContain('Español ⇄ Inglés');
    expect(html).toContain('Google Chrome');
    expect(html).toContain('12:15');
    expect(html).toContain('gemini-4-live-translate');
    expect(html).toContain('Hello team');
    expect(html).toContain('Bienvenidos a la revisión del sprint');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>alert(1)</script>');
  });

  it('builds running DIN A4 header and footer templates with logo, source, and page numbers', () => {
    const header = buildPdfHeaderTemplate(sampleConversation, 'es');
    const footer = buildPdfFooterTemplate(sampleConversation, 'es');

    expect(header).toContain('data:image/svg+xml;base64,');
    expect(header).toContain('LoomVoice');
    expect(header).toContain('Español ⇄ Inglés');
    expect(header).toContain('Google Chrome');

    expect(footer).toContain('data:image/svg+xml;base64,');
    expect(footer).toContain('LoomVoice');
    expect(footer).toContain('class="pageNumber"');
    expect(footer).toContain('class="totalPages"');
  });

  it('formats duration, filename, and HTML escaping cleanly', () => {
    expect(formatDurationLabel(735)).toBe('12:15');
    expect(formatDurationLabel(3665)).toBe('01:01:05');
    expect(escapeHtml(`A & B "quoted" 'single'`)).toBe(
      'A &amp; B &quot;quoted&quot; &#39;single&#39;'
    );

    const filename = formatConversationFilename(sampleConversation);
    expect(filename).toMatch(/^LoomVoice-Transcript-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-es-en\.pdf$/);
  });
});
