import { BrowserWindow, app, dialog } from 'electron';
import { writeFile } from 'fs/promises';
import { join } from 'path';
import {
  getLocalizedLanguageLabel,
  isRtlLocale,
  translate,
  type ResolvedUiLocale,
} from '@shared/i18n';
import { groupTranscriptTurns } from '@shared/transcriptTurns';
import type { PdfExportResult, SavedConversation } from '@shared/types';

const LOOMVOICE_LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="10 8 102 102" fill="none">
  <defs>
    <radialGradient id="lvBody" cx="36%" cy="28%" r="76%" fx="30%" fy="22%">
      <stop offset="0%" stop-color="#FFF08A"/>
      <stop offset="28%" stop-color="#FFD23F"/>
      <stop offset="60%" stop-color="#FF8634"/>
      <stop offset="86%" stop-color="#EC4372"/>
      <stop offset="100%" stop-color="#B82558"/>
    </radialGradient>
    <linearGradient id="lvFold" x1="22" y1="92" x2="102" y2="28" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#FFD84D" stop-opacity="0.9"/>
      <stop offset="48%" stop-color="#FF7F3A" stop-opacity="0.72"/>
      <stop offset="100%" stop-color="#D92D68" stop-opacity="0.92"/>
    </linearGradient>
    <radialGradient id="lvSpec" cx="34%" cy="24%" r="48%">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.72"/>
      <stop offset="45%" stop-color="#FFF2A6" stop-opacity="0.26"/>
      <stop offset="100%" stop-color="#FFD23F" stop-opacity="0"/>
    </radialGradient>
    <clipPath id="lvClip">
      <path d="M62 12C35.8 12 16 31.2 16 56C16 66.8 19.9 76.7 26.5 84.3L16.2 101.8C15.2 103.5 16.9 105.4 18.7 104.7L39.6 96.4C46.5 99.6 54.1 101.4 62 101.4C88.2 101.4 108 82.2 108 56.8C108 31.2 88.2 12 62 12Z"/>
    </clipPath>
  </defs>
  <g clip-path="url(#lvClip)">
    <rect width="120" height="120" fill="url(#lvBody)"/>
    <path d="M12 72C28 52 52 44 76 50C93 54 106 46 116 34V114H12V72Z" fill="url(#lvFold)" opacity="0.62"/>
    <ellipse cx="43" cy="33" rx="30" ry="22" transform="rotate(-18 43 33)" fill="url(#lvSpec)"/>
    <g transform="translate(0 1.3)" stroke="#FFF6CC" stroke-opacity="0.34" stroke-width="5.4" stroke-linecap="round" stroke-linejoin="round" fill="none">
      <path d="M50.2 32.8V39.3M37.7 39.3H62.7M58.2 39.3C56.5 49 50.2 56.8 40 61.8M44.4 45.8C48.6 52 54.4 57.3 61.2 61.3"/>
      <path d="M65.2 79.3L75.7 52.3L86.2 79.3M69.2 70.8H82.2"/>
    </g>
    <g stroke="#190C18" stroke-opacity="0.92" stroke-width="5.4" stroke-linecap="round" stroke-linejoin="round" fill="none">
      <path d="M50.2 32.8V39.3M37.7 39.3H62.7M58.2 39.3C56.5 49 50.2 56.8 40 61.8M44.4 45.8C48.6 52 54.4 57.3 61.2 61.3"/>
      <path d="M65.2 79.3L75.7 52.3L86.2 79.3M69.2 70.8H82.2"/>
    </g>
    <path d="M62 12C35.8 12 16 31.2 16 56C16 66.8 19.9 76.7 26.5 84.3L16.2 101.8C15.2 103.5 16.9 105.4 18.7 104.7L39.6 96.4C46.5 99.6 54.1 101.4 62 101.4C88.2 101.4 108 82.2 108 56.8C108 31.2 88.2 12 62 12Z" stroke="#FFFFFF" stroke-opacity="0.24" stroke-width="2.5" fill="none"/>
  </g>
</svg>`;

const LOOMVOICE_LOGO_DATA_URI = `data:image/svg+xml;base64,${Buffer.from(
  LOOMVOICE_LOGO_SVG,
  'utf-8'
).toString('base64')}`;

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatDurationLabel(durationSec: number): string {
  const safe = Math.max(0, Math.floor(durationSec));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatConversationFilename(conversation: SavedConversation): string {
  const d = new Date(conversation.startedAt);
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}`;
  const langSlug = `${conversation.sourceLanguage}-${conversation.targetLanguage}`
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '');
  return `LoomVoice-Transcript-${stamp}-${langSlug}.pdf`;
}

function formatDateTime(timestamp: number, locale: ResolvedUiLocale): string {
  try {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toLocaleString();
  }
}

function formatTimeOnly(timestamp: number, locale: ResolvedUiLocale): string {
  try {
    return new Intl.DateTimeFormat(locale, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toLocaleTimeString();
  }
}

export function buildPdfHeaderTemplate(
  conversation: SavedConversation,
  locale: ResolvedUiLocale
): string {
  const t = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
    translate(locale, key, params);
  const srcLang = getLocalizedLanguageLabel(conversation.sourceLanguage, locale);
  const tgtLang = getLocalizedLanguageLabel(conversation.targetLanguage, locale);
  const arrow = conversation.incomingEnabled ? '⇄' : '→';
  const sourceLabel = conversation.incomingEnabled
    ? conversation.incomingSourceLabel || t('incoming.targetAppAll')
    : t('pdf.outboundOnly');

  return `
    <div style="width:100%;font-family:-apple-system,BlinkMacSystemFont,'SF Pro Text','Segoe UI',sans-serif;font-size:8.5px;color:#64748B;padding:0 36px 8px 36px;box-sizing:border-box;">
      <div style="display:flex;align-items:center;justify-content:space-between;border-bottom:0.75px solid #E2E8F0;padding-bottom:6px;">
        <div style="display:flex;align-items:center;gap:6px;">
          <img src="${LOOMVOICE_LOGO_DATA_URI}" style="width:12px;height:12px;display:block;" />
          <span style="font-weight:700;color:#0F172A;letter-spacing:-0.01em;">LoomVoice</span>
          <span style="color:#CBD5E1;">·</span>
          <span>${escapeHtml(t('pdf.documentTitle'))}</span>
        </div>
        <div style="display:flex;align-items:center;gap:8px;">
          <span style="font-weight:600;color:#334155;">${escapeHtml(srcLang)} ${arrow} ${escapeHtml(tgtLang)}</span>
          <span style="color:#CBD5E1;">·</span>
          <span>${escapeHtml(sourceLabel)}</span>
        </div>
      </div>
    </div>
  `;
}

export function buildPdfFooterTemplate(
  conversation: SavedConversation,
  locale: ResolvedUiLocale
): string {
  const t = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
    translate(locale, key, params);
  const dateStr = formatDateTime(conversation.startedAt, locale);

  return `
    <div style="width:100%;font-family:-apple-system,BlinkMacSystemFont,'SF Pro Text','Segoe UI',sans-serif;font-size:8.5px;color:#64748B;padding:8px 36px 0 36px;box-sizing:border-box;">
      <div style="display:flex;align-items:center;justify-content:space-between;border-top:0.75px solid #E2E8F0;padding-top:6px;">
        <div style="display:flex;align-items:center;gap:6px;">
          <img src="${LOOMVOICE_LOGO_DATA_URI}" style="width:13px;height:13px;display:block;" />
          <span style="font-weight:700;color:#0F172A;">LoomVoice</span>
          <span style="color:#CBD5E1;">·</span>
          <span>${escapeHtml(dateStr)}</span>
        </div>
        <div style="font-weight:500;color:#475569;">
          ${escapeHtml(t('pdf.pageLabel'))} <span class="pageNumber"></span> / <span class="totalPages"></span>
        </div>
      </div>
    </div>
  `;
}

export function buildConversationPdfHtml(
  conversation: SavedConversation,
  locale: ResolvedUiLocale
): string {
  const t = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
    translate(locale, key, params);
  const dir = isRtlLocale(locale) ? 'rtl' : 'ltr';

  const srcLang = getLocalizedLanguageLabel(conversation.sourceLanguage, locale);
  const tgtLang = getLocalizedLanguageLabel(conversation.targetLanguage, locale);
  const arrow = conversation.incomingEnabled ? '⇄' : '→';
  const dateStr = formatDateTime(conversation.startedAt, locale);
  const durationStr = formatDurationLabel(conversation.durationSec);
  const sourceLabel = conversation.incomingEnabled
    ? conversation.incomingSourceLabel || t('incoming.targetAppAll')
    : t('pdf.outboundOnly');

  const turns = groupTranscriptTurns(conversation.entries);

  const turnsHtml = turns
    .map((turn) => {
      const isSelf = turn.speaker === 'self';
      const time = formatTimeOnly(turn.timestamp, locale);
      const origLang = getLocalizedLanguageLabel(
        turn.original?.language ??
          (isSelf ? conversation.sourceLanguage : conversation.targetLanguage),
        locale
      );
      const transLang = getLocalizedLanguageLabel(
        turn.translated?.language ??
          (isSelf ? conversation.targetLanguage : conversation.sourceLanguage),
        locale
      );

      const speakerTitle = isSelf
        ? turn.translated
          ? t('transcript.sent', { lang: transLang })
          : t('transcript.you', { lang: origLang })
        : t('transcript.remote', { lang: turn.translated ? transLang : origLang });

      const primaryText = turn.translated?.text ?? turn.original?.text ?? '';
      const originalBlock =
        turn.translated && turn.original
          ? `<div class="turn-original">
              <span class="orig-label">${escapeHtml(t('transcript.originalLabel', { lang: origLang }))}:</span>
              <span class="orig-text">${escapeHtml(turn.original.text)}</span>
            </div>`
          : '';

      return `
        <div class="turn-row ${isSelf ? 'turn-row-self' : 'turn-row-remote'}">
          <div class="turn-card ${isSelf ? 'turn-card-self' : 'turn-card-remote'}">
            <div class="turn-meta">
              <span class="speaker-pill ${isSelf ? 'pill-self' : 'pill-remote'}">${escapeHtml(speakerTitle)}</span>
              <span class="turn-time">${escapeHtml(time)}</span>
            </div>
            <div class="turn-primary">${escapeHtml(primaryText)}</div>
            ${originalBlock}
          </div>
        </div>
      `;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="${escapeHtml(locale)}" dir="${dir}">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(t('pdf.documentTitle'))} — LoomVoice</title>
  <style>
    @page {
      size: A4 portrait;
    }

    * {
      box-sizing: border-box;
    }

    body {
      margin: 0;
      padding: 0;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Segoe UI", Roboto, sans-serif;
      color: #0F172A;
      background: #FFFFFF;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
      font-size: 11px;
      line-height: 1.5;
    }

    .hero-card {
      background: #0E0E12;
      color: #F5F5F8;
      border-radius: 14px;
      overflow: hidden;
      margin-bottom: 18px;
      border: 1px solid #1E1E28;
    }

    .hero-accent {
      height: 4px;
      background: linear-gradient(90deg, #FFD23F 0%, #FF9436 52%, #EF4B78 100%);
    }

    .hero-inner {
      padding: 18px 22px 20px 22px;
    }

    .hero-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      margin-bottom: 16px;
    }

    .brand-lockup {
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .brand-logo {
      width: 30px;
      height: 30px;
      display: block;
    }

    .brand-name {
      font-size: 18px;
      font-weight: 700;
      letter-spacing: -0.025em;
      color: #F8FAFC;
      line-height: 1.1;
    }

    .doc-subtitle {
      font-size: 10px;
      color: #A1A1B5;
      margin-top: 2px;
    }

    .date-badge {
      font-size: 10px;
      color: #E2E8F0;
      background: rgba(255, 255, 255, 0.08);
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 999px;
      padding: 5px 11px;
      white-space: nowrap;
    }

    .meta-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 10px;
    }

    .meta-box {
      background: rgba(255, 255, 255, 0.045);
      border: 1px solid rgba(255, 255, 255, 0.09);
      border-radius: 10px;
      padding: 9px 11px;
    }

    .meta-label {
      font-size: 8.5px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #94A3B8;
      margin-bottom: 3px;
    }

    .meta-value {
      font-size: 11px;
      font-weight: 600;
      color: #F8FAFC;
      word-break: break-word;
    }

    .meta-value-brand {
      color: #FFD23F;
    }

    .meta-value-cyan {
      color: #7CC6FE;
    }

    .section-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 12px;
      padding-bottom: 6px;
      border-bottom: 1px solid #E2E8F0;
    }

    .section-title {
      font-size: 12px;
      font-weight: 700;
      color: #0F172A;
      letter-spacing: -0.01em;
    }

    .legend {
      display: flex;
      align-items: center;
      gap: 12px;
      font-size: 9.5px;
      color: #475569;
    }

    .legend-item {
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }

    .dot-self {
      width: 8px;
      height: 8px;
      border-radius: 999px;
      background: #FF9436;
    }

    .dot-remote {
      width: 8px;
      height: 8px;
      border-radius: 999px;
      background: #0284C7;
    }

    .turns {
      display: flex;
      flex-direction: column;
      gap: 9px;
    }

    .turn-row {
      display: flex;
      width: 100%;
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .turn-row-self {
      justify-content: flex-end;
    }

    .turn-row-remote {
      justify-content: flex-start;
    }

    .turn-card {
      width: 84%;
      border-radius: 10px;
      padding: 9px 12px;
      border: 1px solid #E2E8F0;
    }

    .turn-card-self {
      background: #FFFBEB;
      border-color: #FDE68A;
      border-inline-end: 3.5px solid #FF9436;
    }

    .turn-card-remote {
      background: #F0F9FF;
      border-color: #BAE6FD;
      border-inline-start: 3.5px solid #0284C7;
    }

    .turn-meta {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 5px;
    }

    .speaker-pill {
      display: inline-block;
      font-size: 9px;
      font-weight: 700;
      padding: 2px 7px;
      border-radius: 999px;
    }

    .pill-self {
      background: #FEF3C7;
      color: #9A3412;
    }

    .pill-remote {
      background: #E0F2FE;
      color: #075985;
    }

    .turn-time {
      font-size: 8.5px;
      color: #64748B;
      font-variant-numeric: tabular-nums;
    }

    .turn-primary {
      font-size: 11px;
      font-weight: 500;
      color: #0F172A;
      white-space: pre-wrap;
      word-break: break-word;
    }

    .turn-original {
      margin-top: 6px;
      padding-top: 5px;
      border-top: 1px dashed rgba(100, 116, 139, 0.25);
      font-size: 9.5px;
      color: #475569;
    }

    .orig-label {
      font-weight: 600;
      color: #64748B;
      margin-inline-end: 4px;
    }

    .orig-text {
      white-space: pre-wrap;
      word-break: break-word;
    }
  </style>
</head>
<body>
  <section class="hero-card">
    <div class="hero-accent"></div>
    <div class="hero-inner">
      <div class="hero-top">
        <div class="brand-lockup">
          <img class="brand-logo" src="${LOOMVOICE_LOGO_DATA_URI}" alt="LoomVoice" />
          <div>
            <div class="brand-name">LoomVoice</div>
            <div class="doc-subtitle">${escapeHtml(t('pdf.documentTitle'))}</div>
          </div>
        </div>
        <div class="date-badge">${escapeHtml(dateStr)}</div>
      </div>

      <div class="meta-grid">
        <div class="meta-box">
          <div class="meta-label">${escapeHtml(t('pdf.metaLanguages'))}</div>
          <div class="meta-value meta-value-brand">${escapeHtml(srcLang)} ${arrow} ${escapeHtml(tgtLang)}</div>
        </div>
        <div class="meta-box">
          <div class="meta-label">${escapeHtml(t('pdf.metaRemoteSource'))}</div>
          <div class="meta-value meta-value-cyan">${escapeHtml(sourceLabel)}</div>
        </div>
        <div class="meta-box">
          <div class="meta-label">${escapeHtml(t('pdf.metaDuration'))}</div>
          <div class="meta-value">${escapeHtml(durationStr)}</div>
        </div>
        <div class="meta-box">
          <div class="meta-label">${escapeHtml(t('pdf.metaModel'))}</div>
          <div class="meta-value">${escapeHtml(conversation.model)}</div>
        </div>
      </div>
    </div>
  </section>

  <div class="section-bar">
    <div class="section-title">${escapeHtml(t('pdf.transcriptSection', { count: turns.length }))}</div>
    <div class="legend">
      <span class="legend-item"><span class="dot-remote"></span>${escapeHtml(t('transcript.filterRemote'))}</span>
      <span class="legend-item"><span class="dot-self"></span>${escapeHtml(t('transcript.filterSelf'))}</span>
    </div>
  </div>

  <section class="turns">
    ${turnsHtml}
  </section>
</body>
</html>`;
}

export async function exportConversationToPdf(
  conversation: SavedConversation,
  locale: ResolvedUiLocale,
  parentWindow?: BrowserWindow | null
): Promise<PdfExportResult> {
  if (!conversation.entries || conversation.entries.length === 0) {
    return { saved: false, error: 'La conversación no tiene transcripciones para exportar.' };
  }

  const defaultFilename = formatConversationFilename(conversation);
  const defaultPath = join(app.getPath('documents'), defaultFilename);

  const dialogOptions: Electron.SaveDialogOptions = {
    title: translate(locale, 'pdf.saveDialogTitle'),
    defaultPath,
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  };

  const saveRes = parentWindow
    ? await dialog.showSaveDialog(parentWindow, dialogOptions)
    : await dialog.showSaveDialog(dialogOptions);

  if (saveRes.canceled || !saveRes.filePath) {
    return { saved: false, canceled: true };
  }

  const html = buildConversationPdfHtml(conversation, locale);
  const headerTemplate = buildPdfHeaderTemplate(conversation, locale);
  const footerTemplate = buildPdfFooterTemplate(conversation, locale);

  const hiddenWin = new BrowserWindow({
    show: false,
    width: 794,
    height: 1123,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  try {
    const dataUrl = `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
    await hiddenWin.loadURL(dataUrl);

    const pdfBuffer = await hiddenWin.webContents.printToPDF({
      pageSize: 'A4',
      landscape: false,
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate,
      footerTemplate,
      margins: {
        top: 0.78,
        bottom: 0.78,
        left: 0.55,
        right: 0.55,
      },
    });

    await writeFile(saveRes.filePath, pdfBuffer);
    return { saved: true, filePath: saveRes.filePath };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[conversationPdfExporter] Export failed:', msg);
    return { saved: false, error: msg };
  } finally {
    if (!hiddenWin.isDestroyed()) {
      hiddenWin.close();
    }
  }
}
