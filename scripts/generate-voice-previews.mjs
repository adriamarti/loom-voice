#!/usr/bin/env node
/**
 * Generates compact pre-recorded .m4a voice preview clips for LoomVoice using
 * Gemini TTS and saves them under src/renderer/public/voices/<voice>.m4a.
 *
 * Usage:
 *   GEMINI_API_KEY=AIza... yarn voices:generate
 *   GEMINI_API_KEY=AIza... yarn voices:generate --force
 *
 * Incremental by default: existing .m4a files are skipped so adding a new voice
 * only generates the newly added voice clip(s).
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, Modality } from '@google/genai';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUTPUT_DIR = resolve(__dirname, '../src/renderer/public/voices');

const PRESET_VOICES = [
  { id: 'Kore', line: 'Hi, I am Kore. This is how my voice sounds during your live meetings.' },
  { id: 'Puck', line: 'Hi, I am Puck. This is how my voice sounds during your live meetings.' },
  { id: 'Charon', line: 'Hi, I am Charon. This is how my voice sounds during your live meetings.' },
  { id: 'Fenrir', line: 'Hi, I am Fenrir. This is how my voice sounds during your live meetings.' },
  { id: 'Aoede', line: 'Hi, I am Aoede. This is how my voice sounds during your live meetings.' },
  { id: 'Leda', line: 'Hi, I am Leda. This is how my voice sounds during your live meetings.' },
  { id: 'Orus', line: 'Hi, I am Orus. This is how my voice sounds during your live meetings.' },
  { id: 'Zephyr', line: 'Hi, I am Zephyr. This is how my voice sounds during your live meetings.' },
];

const TTS_MODELS = [
  'gemini-2.5-flash-preview-tts',
  'gemini-3.8-flash-lite-tts',
  'gemini-3.8-flash-tts',
];

function pcm16ToWavBuffer(pcmBuffer, sampleRate = 24000, channels = 1) {
  const byteRate = sampleRate * channels * 2;
  const blockAlign = channels * 2;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(16, 34); // bits per sample
  header.write('data', 36);
  header.writeUInt32LE(pcmBuffer.length, 40);
  return Buffer.concat([header, pcmBuffer]);
}

function encodeWavToM4a(wavPath, m4aPath) {
  execFileSync(
    'afconvert',
    ['-f', 'm4af', '-d', 'aac', '-b', '48000', wavPath, m4aPath],
    { stdio: 'pipe' }
  );
}

async function generateVoice(ai, voice) {
  let lastErr = null;
  for (const model of TTS_MODELS) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: voice.line,
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: voice.id,
              },
            },
          },
        },
      });

      const parts = response.candidates?.[0]?.content?.parts ?? [];
      const audioPart = parts.find((p) => p.inlineData?.data);
      const inline = audioPart?.inlineData;
      if (!inline?.data) {
        throw new Error(`No audio data returned by ${model}`);
      }

      const rateMatch = inline.mimeType?.match(/rate=(\d+)/i);
      const sampleRate = rateMatch ? Number.parseInt(rateMatch[1], 10) : 24000;
      const pcm = Buffer.from(inline.data, 'base64');
      return { pcm, sampleRate: Number.isFinite(sampleRate) ? sampleRate : 24000, model };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr ?? new Error(`Failed to generate preview for ${voice.id}`);
}

async function main() {
  const force = process.argv.includes('--force');
  const apiKey = process.env.GEMINI_API_KEY?.trim();

  if (!apiKey) {
    console.error(
      'Error: falta GEMINI_API_KEY.\nEjecuta: GEMINI_API_KEY="AIza..." yarn voices:generate'
    );
    process.exit(1);
  }

  mkdirSync(OUTPUT_DIR, { recursive: true });
  const ai = new GoogleGenAI({ apiKey });

  let generated = 0;
  let skipped = 0;

  for (const voice of PRESET_VOICES) {
    const outPath = join(OUTPUT_DIR, `${voice.id.toLowerCase()}.m4a`);
    if (!force && existsSync(outPath)) {
      console.log(`↷ ${voice.id}: ya existe (${outPath}), omitido`);
      skipped++;
      continue;
    }

    process.stdout.write(`⏳ Generando ${voice.id}... `);
    const { pcm, sampleRate, model } = await generateVoice(ai, voice);
    const wavPath = join(tmpdir(), `loom-voice-${voice.id.toLowerCase()}-${Date.now()}.wav`);

    try {
      writeFileSync(wavPath, pcm16ToWavBuffer(pcm, sampleRate));
      encodeWavToM4a(wavPath, outPath);
      console.log(`✓ guardado en ${voice.id.toLowerCase()}.m4a (${model})`);
      generated++;
    } finally {
      if (existsSync(wavPath)) unlinkSync(wavPath);
    }
  }

  console.log(`\nListo: ${generated} generados, ${skipped} omitidos.`);
}

main().catch((err) => {
  console.error('\nError generando muestras:', err instanceof Error ? err.message : err);
  process.exit(1);
});
