import type { AudioClipPayload, FluencyMetrics } from '../types';

const TRAILING_CONNECTORS = new Set([
  'and', 'but', 'so', 'because', 'or', 'like', 'um', 'uh', 'erm', 'which', 'that',
  'if', 'when', 'while', 'then', 'to', 'the', 'a', 'an', 'of', 'with', 'in', 'for',
  'on', 'at', 'as', 'from', 'about', 'actually', 'basically', 'well', 'maybe', 'just',
]);

/**
 * Smart end-of-turn pause timeout:
 * - Shorter when a sentence sounds finished
 * - Longer when the speaker pauses mid-thought on a connector word
 */
export function getSmartSilenceMs(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 2200;
  if (/[.!?]$/.test(trimmed)) return 1250;

  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length <= 3) return 2450;

  const lastWord = words[words.length - 1].toLowerCase().replace(/[^a-z']/g, '');
  if (TRAILING_CONNECTORS.has(lastWord)) {
    return 2550;
  }
  if (words.length >= 9) return 1500;
  return 1850;
}

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

function normalizeMimeForApi(rawMime: string): string {
  const base = rawMime.split(';')[0].trim().toLowerCase();
  if (base === 'audio/mp4' || base === 'audio/x-m4a') return 'audio/mp4';
  if (base === 'audio/ogg') return 'audio/ogg';
  if (base === 'audio/wav' || base === 'audio/wave') return 'audio/wav';
  return 'audio/webm';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(new Error('Could not read audio clip'));
    reader.readAsDataURL(blob);
  });
}

export interface CapturedTurnAudio {
  audioClip?: AudioClipPayload;
  fluencyMetrics: FluencyMetrics;
}

/**
 * Manages a noise-suppressed microphone stream, real-time Web Audio vocal
 * timing metrics (WPM, pauses, longest hesitation, volume steadiness),
 * and an optional compressed in-memory audio clip sent straight to Gemini.
 */
export class TurnAudioCapture {
  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private sampleTimer: number | null = null;
  private startedAt = 0;
  private mimeType = '';
  private active = false;

  // Energy / pause tracking
  private samplesTotal = 0;
  private samplesVoiced = 0;
  private rmsValues: number[] = [];
  private currentSilenceMs = 0;
  private sawSpeechYet = false;
  private pauseCount = 0;
  private longestPauseMs = 0;
  private firstSpeechAt = 0;
  private lastSpeechAt = 0;

  async start(): Promise<void> {
    this.dispose();
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      this.stream = stream;
      this.startedAt = Date.now();
      this.firstSpeechAt = 0;
      this.lastSpeechAt = 0;
      this.samplesTotal = 0;
      this.samplesVoiced = 0;
      this.rmsValues = [];
      this.currentSilenceMs = 0;
      this.sawSpeechYet = false;
      this.pauseCount = 0;
      this.longestPauseMs = 0;
      this.chunks = [];
      this.active = true;

      // Local Web Audio energy analyzer (free, zero upload)
      const AudioCtxCtor =
        window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtxCtor) {
        const ctx = new AudioCtxCtor();
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        source.connect(analyser);
        this.audioCtx = ctx;
        this.analyser = analyser;

        const data = new Uint8Array(analyser.fftSize);
        this.sampleTimer = window.setInterval(() => {
          if (!this.active || !this.analyser) return;
          this.analyser.getByteTimeDomainData(data);
          let sumSq = 0;
          for (let i = 0; i < data.length; i++) {
            const norm = (data[i] - 128) / 128;
            sumSq += norm * norm;
          }
          const rms = Math.sqrt(sumSq / data.length);
          this.samplesTotal += 1;

          // Speech threshold tuned for typical laptop/phone mic with noise suppression
          const isVoiced = rms > 0.022;
          const now = Date.now();
          if (isVoiced) {
            this.samplesVoiced += 1;
            this.rmsValues.push(rms);
            if (!this.firstSpeechAt) this.firstSpeechAt = now;
            if (this.sawSpeechYet && this.currentSilenceMs >= 700) {
              this.pauseCount += 1;
              if (this.currentSilenceMs > this.longestPauseMs) {
                this.longestPauseMs = this.currentSilenceMs;
              }
            }
            this.sawSpeechYet = true;
            this.currentSilenceMs = 0;
            this.lastSpeechAt = now;
          } else if (this.sawSpeechYet) {
            this.currentSilenceMs += 100;
          }
        }, 100);
      }

      // Compressed in-memory audio clip capture (24 kbps Opus keeps 15s turn ~45 KB)
      if (typeof MediaRecorder !== 'undefined') {
        const mime = pickSupportedAudioMime();
        this.mimeType = mime;
        const recorder = new MediaRecorder(
          stream,
          mime ? { mimeType: mime, audioBitsPerSecond: 24000 } : { audioBitsPerSecond: 24000 }
        );
        recorder.ondataavailable = (evt) => {
          if (evt.data && evt.data.size > 0) {
            this.chunks.push(evt.data);
          }
        };
        recorder.start(250);
        this.recorder = recorder;
      }
    } catch {
      // Fallback gracefully to SpeechRecognition-only if getUserMedia/MediaRecorder unavailable
      this.dispose();
    }
  }

  async finish(transcript: string): Promise<CapturedTurnAudio> {
    const now = Date.now();
    const rawDurationSec = this.startedAt > 0 ? (now - this.startedAt) / 1000 : 1;
    const spokenSpanSec =
      this.firstSpeechAt > 0 && this.lastSpeechAt > this.firstSpeechAt
        ? (this.lastSpeechAt - this.firstSpeechAt) / 1000
        : rawDurationSec;
    const durationSec = Math.max(1, Number(spokenSpanSec.toFixed(1)));
    const wordCount = transcript.trim().split(/\s+/).filter(Boolean).length;
    const wpm = wordCount > 0 ? Math.min(260, Math.round((wordCount / Math.max(1.5, durationSec)) * 60)) : 0;

    const speakingRatio =
      this.samplesTotal > 0 ? Math.round((this.samplesVoiced / this.samplesTotal) * 100) : 0;

    let volumeConsistency: FluencyMetrics['volumeConsistency'] = 'steady';
    if (this.rmsValues.length >= 4) {
      const avg = this.rmsValues.reduce((a, b) => a + b, 0) / this.rmsValues.length;
      const variance = this.rmsValues.reduce((a, b) => a + (b - avg) ** 2, 0) / this.rmsValues.length;
      const stdDev = Math.sqrt(variance);
      if (avg < 0.04) {
        volumeConsistency = 'soft';
      } else if (stdDev / avg > 0.65) {
        volumeConsistency = 'uneven';
      }
    }

    const paceLabel: FluencyMetrics['paceLabel'] =
      wpm < 95 ? 'Slow & hesitant' : wpm <= 155 ? 'Natural pace' : wpm <= 185 ? 'Fast' : 'Rushed';

    const fluencyMetrics: FluencyMetrics = {
      wpm,
      durationSec,
      wordCount,
      pauseCount: this.pauseCount,
      longestPauseSec: Number((this.longestPauseMs / 1000).toFixed(1)),
      speakingRatio,
      volumeConsistency,
      paceLabel,
    };

    let audioClip: AudioClipPayload | undefined;
    const recorder = this.recorder;
    if (recorder && recorder.state !== 'inactive') {
      try {
        const blob = await new Promise<Blob>((resolve) => {
          recorder.onstop = () => {
            resolve(new Blob(this.chunks, { type: this.mimeType || 'audio/webm' }));
          };
          recorder.stop();
        });
        // Skip tiny empty clips (< 2KB) or huge recordings (> 1.8MB binary) to keep free-tier calls fast
        if (blob.size >= 2000 && blob.size <= 1_800_000) {
          const base64 = await blobToBase64(blob);
          audioClip = {
            mimeType: normalizeMimeForApi(blob.type || this.mimeType || 'audio/webm'),
            data: base64,
          };
        }
      } catch {
        // Text + fluencyMetrics still proceed cleanly
      }
    }

    this.dispose();
    return { audioClip, fluencyMetrics };
  }

  dispose(): void {
    this.active = false;
    if (this.sampleTimer !== null) {
      window.clearInterval(this.sampleTimer);
      this.sampleTimer = null;
    }
    if (this.recorder && this.recorder.state !== 'inactive') {
      try {
        this.recorder.onstop = null;
        this.recorder.stop();
      } catch {
        // Ignore
      }
    }
    this.recorder = null;
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.analyser = null;
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    this.chunks = [];
  }
}
