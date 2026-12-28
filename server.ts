import dotenv from 'dotenv';
dotenv.config();

import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MODEL = 'gemini-3.5-flash-lite';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const app = express();
app.use(express.json({ limit: '4mb' }));

const VOCAB_SUGGESTION_SCHEMA = {
  type: 'object',
  properties: {
    term: { type: 'string', description: 'Short IT engineering or native workplace term/collocation.' },
    pronunciation: { type: 'string', description: 'Simple phonetic guide, e.g. eye-dem-POH-tent.' },
    category: {
      type: 'string',
      enum: ['Architecture', 'Incident', 'Leadership', 'Code Review', 'Daily Standup', 'Everyday Idioms'],
    },
    definition: { type: 'string', description: 'Plain-English 1-sentence meaning.' },
    weakAlternative: { type: 'string', description: 'A basic/non-native phrase engineers often use instead.' },
    nativeExample: { type: 'string', description: 'A crisp native sentence showing the term in an IT engineering context.' },
  },
  required: ['term', 'pronunciation', 'category', 'definition', 'weakAlternative', 'nativeExample'],
} as const;

const FEEDBACK_SCHEMA = {
  type: 'object',
  properties: {
    overallScore: { type: 'integer', description: '0 to 100 composite communication score.' },
    grammarScore: { type: 'integer', description: '0 to 100 grammar and syntax accuracy.' },
    naturalnessScore: { type: 'integer', description: '0 to 100 native phrasing and idiom naturalness.' },
    clarityScore: { type: 'integer', description: '0 to 100 clarity and logical structure.' },
    concisenessScore: { type: 'integer', description: '0 to 100 brevity and signal-to-noise.' },
    cefrEstimate: { type: 'string', enum: ['A2', 'B1', 'B2', 'C1', 'C2'] },
    nativeRewrite: { type: 'string', description: 'How a fluent native senior engineer would express the exact same answer.' },
    praise: { type: 'string', description: 'One concise sentence acknowledging what worked well.' },
    coachTip: { type: 'string', description: 'One concrete actionable improvement tip for the next answer.' },
    grammarFixes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          original: { type: 'string' },
          improved: { type: 'string' },
          reason: { type: 'string' },
        },
        required: ['original', 'improved', 'reason'],
      },
    },
    fillerWords: {
      type: 'array',
      items: { type: 'string' },
    },
    vocabSuggestions: {
      type: 'array',
      items: VOCAB_SUGGESTION_SCHEMA,
    },
    pronunciationNote: {
      type: 'string',
      description: 'Short 1-sentence note on word pronunciation, stress, or vocal clarity actually heard in the audio (empty string if no audio clip provided).',
    },
    toneAndPaceNote: {
      type: 'string',
      description: 'Short 1-sentence note on speaking speed (WPM), hesitation pauses, confidence, and rhythm.',
    },
  },
  required: [
    'overallScore',
    'grammarScore',
    'naturalnessScore',
    'clarityScore',
    'concisenessScore',
    'cefrEstimate',
    'nativeRewrite',
    'praise',
    'coachTip',
    'grammarFixes',
    'fillerWords',
    'vocabSuggestions',
    'pronunciationNote',
    'toneAndPaceNote',
  ],
} as const;

function parseJsonResponse<T>(raw: string | undefined, fallbackLabel: string): T {
  const cleaned = (raw ?? '').trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  if (!cleaned) {
    throw new Error(`Empty response received for ${fallbackLabel}.`);
  }
  return JSON.parse(cleaned) as T;
}

interface ValidAudioClip {
  mimeType: string;
  data: string;
}

const ALLOWED_AUDIO_MIMES = new Set(['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/wav']);

function sanitizeAudioClip(raw: unknown): ValidAudioClip | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as { mimeType?: unknown; data?: unknown };
  const mime = String(obj.mimeType || '').split(';')[0].trim().toLowerCase();
  const data = typeof obj.data === 'string' ? obj.data.trim() : '';
  if (!ALLOWED_AUDIO_MIMES.has(mime) || data.length < 100 || data.length > 3_000_000) {
    return null;
  }
  return { mimeType: mime, data };
}

function sanitizeFluencyMetrics(raw: unknown) {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  const wpm = Math.max(0, Math.min(280, Math.round(Number(m.wpm) || 0)));
  const durationSec = Math.max(0, Math.min(300, Number(m.durationSec) || 0));
  const wordCount = Math.max(0, Math.min(1000, Math.round(Number(m.wordCount) || 0)));
  const pauseCount = Math.max(0, Math.min(200, Math.round(Number(m.pauseCount) || 0)));
  const longestPauseSec = Math.max(0, Math.min(60, Number(m.longestPauseSec) || 0));
  const speakingRatio = Math.max(0, Math.min(100, Math.round(Number(m.speakingRatio) || 0)));
  const volRaw = String(m.volumeConsistency || 'steady');
  const volumeConsistency = volRaw === 'soft' || volRaw === 'uneven' ? volRaw : 'steady';
  const paceRaw = String(m.paceLabel || 'Natural pace');
  const paceLabel =
    paceRaw === 'Slow & hesitant' || paceRaw === 'Fast' || paceRaw === 'Rushed' ? paceRaw : 'Natural pace';
  return { wpm, durationSec, wordCount, pauseCount, longestPauseSec, speakingRatio, volumeConsistency, paceLabel };
}

function formatMetricsNote(metrics: ReturnType<typeof sanitizeFluencyMetrics>, hasAudio: boolean): string {
  const parts: string[] = [];
  if (metrics) {
    parts.push(
      `Measured local vocal fluency: ${metrics.wpm} WPM (${metrics.paceLabel}), ${metrics.durationSec}s spoken, ${metrics.pauseCount} pauses (>=0.7s), longest pause ${metrics.longestPauseSec}s, active speech ratio ${metrics.speakingRatio}%, volume ${metrics.volumeConsistency}.`
    );
  }
  if (hasAudio) {
    parts.push(
      'An actual audio recording of the learner speaking this turn is attached. LISTEN directly to pronunciation, word stress, intonation, confidence, hesitation sounds (uh/um), and rhythm — include those in fillerWords, pronunciationNote, and toneAndPaceNote.'
    );
  } else {
    parts.push(
      'No raw audio clip was attached for this turn; base toneAndPaceNote on the measured vocal metrics (if present) and leave pronunciationNote empty.'
    );
  }
  return parts.join('\n');
}

async function runGeminiJson<T>(options: {
  input: string;
  systemInstruction: string;
  schema: Record<string, unknown>;
  thinkingLevel?: 'minimal' | 'low' | 'medium';
  audioClip?: ValidAudioClip | null;
  label: string;
}): Promise<{ data: T; voiceAnalyzed: boolean }> {
  if (!process.env.GEMINI_API_KEY) {
    const err = new Error('GEMINI_API_KEY is not configured. Please add your API key in Settings > Secrets.');
    (err as Error & { status?: number }).status = 500;
    throw err;
  }

  const callModel = async (includeAudio: boolean) => {
    const inputPayload =
      includeAudio && options.audioClip
        ? [
            { type: 'audio' as const, mime_type: options.audioClip.mimeType, data: options.audioClip.data },
            { type: 'text' as const, text: options.input },
          ]
        : options.input;

    const interaction = await ai.interactions.create({
      model: MODEL,
      input: inputPayload,
      system_instruction: options.systemInstruction,
      generation_config: { thinking_level: options.thinkingLevel ?? 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: options.schema,
      },
      store: false,
    });
    return parseJsonResponse<T>(interaction.output_text, options.label);
  };

  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const data = await callModel(Boolean(options.audioClip));
      return { data, voiceAnalyzed: Boolean(options.audioClip) };
    } catch (err) {
      lastError = err;
      const status = (err as { status?: number })?.status;
      const msg = String((err as { message?: string })?.message || '');
      // If multimodal audio format rejected, retry once cleanly with text + fluency metrics
      if (options.audioClip && (status === 400 || status === 415 || /audio|mime|unsupported/i.test(msg))) {
        const data = await callModel(false);
        return { data, voiceAnalyzed: false };
      }
      if (attempt === 0 && (status === 503 || status === 500 || status === 502 || !status)) {
        await new Promise((resolve) => setTimeout(resolve, 600));
        continue;
      }
      break;
    }
  }
  throw lastError;
}

function formatError(err: unknown): { status: number; message: string } {
  const e = err as { status?: number; message?: string; error?: { message?: string; status?: string } };
  const status = e?.status ?? 500;
  const rawMessage = e?.error?.message || e?.message || 'Unexpected error calling Gemini API.';

  if (status === 403 || rawMessage.includes('PERMISSION_DENIED') || rawMessage.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message: 'API key error or permission denied. Please verify your key in Settings > Secrets.',
    };
  }
  if (status === 429 || rawMessage.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message: 'Rate limit reached on the Gemini free tier. Wait a few seconds and try again, or switch to a billing-enabled key in Settings > Secrets.',
    };
  }
  return { status: status >= 400 && status < 600 ? status : 500, message: rawMessage };
}

function clampScore(n: unknown): number {
  const num = Number(n);
  if (Number.isNaN(num)) return 50;
  return Math.max(0, Math.min(100, Math.round(num)));
}

function normalizeFeedback(
  raw: Record<string, unknown>,
  fluencyMetrics?: ReturnType<typeof sanitizeFluencyMetrics>,
  voiceAnalyzed?: boolean
) {
  return {
    overallScore: clampScore(raw.overallScore),
    grammarScore: clampScore(raw.grammarScore),
    naturalnessScore: clampScore(raw.naturalnessScore),
    clarityScore: clampScore(raw.clarityScore),
    concisenessScore: clampScore(raw.concisenessScore),
    cefrEstimate: ['A2', 'B1', 'B2', 'C1', 'C2'].includes(String(raw.cefrEstimate)) ? raw.cefrEstimate : 'B1',
    nativeRewrite: String(raw.nativeRewrite ?? '').trim(),
    praise: String(raw.praise ?? '').trim(),
    coachTip: String(raw.coachTip ?? '').trim(),
    grammarFixes: Array.isArray(raw.grammarFixes) ? raw.grammarFixes.slice(0, 4) : [],
    fillerWords: Array.isArray(raw.fillerWords) ? raw.fillerWords.map(String).slice(0, 6) : [],
    vocabSuggestions: Array.isArray(raw.vocabSuggestions) ? raw.vocabSuggestions.slice(0, 3) : [],
    pronunciationNote: String(raw.pronunciationNote ?? '').trim() || undefined,
    toneAndPaceNote: String(raw.toneAndPaceNote ?? '').trim() || undefined,
    fluencyMetrics: fluencyMetrics ?? undefined,
    voiceAnalyzed: Boolean(voiceAnalyzed),
  };
}

const CEFR_ORDER = ['A2', 'B1', 'B2', 'C1', 'C2'] as const;
type CefrBand = (typeof CEFR_ORDER)[number];

const RAPID_FIRE_STAGE_TITLES: Record<number, string> = {
  1: 'Warm-up & Clarity',
  2: 'Depth & Examples',
  3: 'Pressure & Trade-offs',
  4: 'Staff-Level Synthesis',
};

const ROLEPLAY_STAGE_TITLES: Record<number, string> = {
  1: 'Opening & Context',
  2: 'Deepening & Trade-offs',
  3: 'Pushback & Edge Cases',
  4: 'Executive Wrap-up',
};

const NEXT_STEP_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'Short concrete action title (4-8 words).' },
    reason: { type: 'string', description: 'One concise sentence explaining why this targets a real gap from this session.' },
    targetType: { type: 'string', enum: ['rapid-fire', 'scenarios', 'vocabulary', 'coach'] },
    recommendedLevel: { type: 'string', enum: ['A2', 'B1', 'B2', 'C1', 'C2'] },
  },
  required: ['title', 'reason', 'targetType', 'recommendedLevel'],
} as const;

function normalizeCefr(raw: unknown): CefrBand {
  const s = String(raw || '').toUpperCase();
  return (CEFR_ORDER as readonly string[]).includes(s) ? (s as CefrBand) : 'B2';
}

function shiftCefrLevel(level: CefrBand, delta: -1 | 0 | 1): CefrBand {
  const idx = CEFR_ORDER.indexOf(level);
  const nextIdx = Math.max(0, Math.min(CEFR_ORDER.length - 1, idx + delta));
  return CEFR_ORDER[nextIdx];
}

function computeAdaptiveTransition(params: {
  mode: 'rapid-fire' | 'roleplay';
  currentStage: number;
  currentLevel: CefrBand;
  turnNumber: number;
  totalTurns?: number;
  latestScore: number;
  recentScores: number[];
}) {
  const titles = params.mode === 'rapid-fire' ? RAPID_FIRE_STAGE_TITLES : ROLEPLAY_STAGE_TITLES;
  const clampedCurrentStage = Math.max(1, Math.min(4, params.currentStage || 1));
  const windowScores = [...params.recentScores.slice(-2), params.latestScore];
  const avgRecent = windowScores.reduce((acc, s) => acc + s, 0) / windowScores.length;

  let targetStage = clampedCurrentStage;
  if (params.mode === 'rapid-fire' && params.totalTurns && params.totalTurns > 0) {
    const stepSize = Math.max(2, Math.ceil(params.totalTurns / 4));
    const milestoneStage = Math.min(4, Math.floor(params.turnNumber / stepSize) + 1);
    targetStage = Math.max(clampedCurrentStage, milestoneStage);
  } else {
    const milestoneStage = Math.min(4, Math.floor(params.turnNumber / 2) + 1);
    targetStage = Math.max(clampedCurrentStage, milestoneStage);
  }

  let levelChanged: 'up' | 'down' | 'same' = 'same';
  let adaptedLevel = params.currentLevel;

  // Adapt CEFR band on stage boundaries or clear performance spikes/dips after at least 2 turns
  const atCheckPoint = params.turnNumber >= 2 && (targetStage > clampedCurrentStage || params.turnNumber % 3 === 0);
  if (atCheckPoint) {
    if (avgRecent >= 80 && params.currentLevel !== 'C2') {
      adaptedLevel = shiftCefrLevel(params.currentLevel, 1);
      levelChanged = 'up';
    } else if (avgRecent < 54 && params.currentLevel !== 'A2') {
      adaptedLevel = shiftCefrLevel(params.currentLevel, -1);
      levelChanged = 'down';
    }
  }

  const stageTitle = titles[targetStage] || titles[4];
  let stageAnnouncement = '';
  if (targetStage > clampedCurrentStage && levelChanged === 'up') {
    stageAnnouncement = `Stage ${targetStage}: ${stageTitle} — Level up to ${adaptedLevel}!`;
  } else if (targetStage > clampedCurrentStage && levelChanged === 'down') {
    stageAnnouncement = `Stage ${targetStage}: ${stageTitle} — Dialing to ${adaptedLevel} to lock clarity.`;
  } else if (targetStage > clampedCurrentStage) {
    stageAnnouncement = `Stage ${targetStage}: ${stageTitle}`;
  } else if (levelChanged === 'up') {
    stageAnnouncement = `Level up to ${adaptedLevel} — stepping up challenge!`;
  } else if (levelChanged === 'down') {
    stageAnnouncement = `Adapting to ${adaptedLevel} for sharper focus.`;
  }

  return {
    nextStage: targetStage,
    stageTitle,
    adaptedLevel,
    levelChanged,
    stageAnnouncement,
    avgRecent: Math.round(avgRecent),
  };
}

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true, model: MODEL });
});

app.post('/api/coach/chat', async (req: Request, res: Response) => {
  try {
    const profile = req.body?.profile ?? {};
    const history = Array.isArray(req.body?.history) ? req.body.history.slice(-40) : [];
    const userMessage = String(req.body?.userMessage || '').trim().slice(0, 2000);
    const weaknesses = Array.isArray(req.body?.recentWeaknesses)
      ? req.body.recentWeaknesses.map(String).slice(0, 8)
      : [];
    const targetVocab = Array.isArray(req.body?.targetVocab)
      ? req.body.targetVocab.map(String).slice(0, 6)
      : [];
    const callMode = req.body?.mode === 'call';
    const audioClip = sanitizeAudioClip(req.body?.audioClip);
    const fluencyMetrics = sanitizeFluencyMetrics(req.body?.fluencyMetrics);

    if (!userMessage) {
      res.status(400).json({ error: 'Spoken message cannot be empty.' });
      return;
    }

    const learnerName = String(profile.name || 'Friend').slice(0, 40);
    const learnerRole = String(profile.role || 'Software Engineer').slice(0, 60);
    const learnerGoal = String(profile.goal || 'Speak fluent, natural English at work').slice(0, 140);
    const nativeLang = String(profile.nativeLanguage || '').slice(0, 40);
    const coachName = String(profile.coachName || 'Maya').slice(0, 30);
    const cefrLevel = String(profile.cefrLevel || 'B2').slice(0, 4);

    const transcript = history
      .map((m: { role?: string; text?: string }, i: number) =>
        `[Turn ${i + 1}] ${m.role === 'coach' ? coachName : learnerName}: ${String(m.text || '').slice(0, 600)}`
      )
      .join('\n');

    const schema = {
      type: 'object',
      properties: {
        coachReply: {
          type: 'string',
          description: callMode
            ? 'Super crisp, natural 1-2 sentence phone-call reply (plain spoken English, zero markdown) reacting warmly to what the user just said and ending with one quick conversational question.'
            : 'Warm, natural 2-3 sentence SPOKEN reply (plain text, zero markdown or bullets) as a dedicated 1-on-1 native English voice partner. Directly build on the full conversation context and end with one short natural follow-up question.',
        },
        suggestedReplies: {
          type: 'array',
          items: { type: 'string' },
          description: '2 short natural spoken phrases the user could try saying aloud next.',
        },
        memoryNote: {
          type: 'string',
          description: 'One short sentence capturing an important fact, topic, or recurring speaking habit to remember for future turns (empty string if nothing new).',
        },
        turnFeedback: FEEDBACK_SCHEMA,
      },
      required: ['coachReply', 'suggestedReplies', 'memoryNote', 'turnFeedback'],
    };

    const { data: raw, voiceAnalyzed } = await runGeminiJson<{
      coachReply: string;
      suggestedReplies: string[];
      memoryNote: string;
      turnFeedback: Record<string, unknown>;
    }>({
      label: callMode ? 'live voice call turn' : 'personal 1-on-1 voice coach chat',
      thinkingLevel: 'minimal',
      audioClip,
      schema,
      systemInstruction: `You are ${coachName}, ${learnerName}'s private, dedicated 1-on-1 native English VOICE conversation partner${callMode ? ' currently on a LIVE PHONE CALL' : ''}.
The learner is speaking out loud via microphone (ignore minor speech-to-text punctuation gaps — focus on spoken grammar, phrasing, naturalness, vocabulary, pronunciation, pace, and flow).

Learner profile:
- Name: ${learnerName}
- Role: ${learnerRole}
- Primary goal: ${learnerGoal}
${nativeLang ? `- Native language: ${nativeLang} (watch gently for literal translations)\n` : ''}- Current CEFR level: ${cefrLevel}
${weaknesses.length > 0 ? `- Remembered context & habits: ${weaknesses.join('; ')}\n` : ''}${targetVocab.length > 0 ? `- IT terms they are currently practicing: ${targetVocab.join(', ')}\n` : ''}
${formatMetricsNote(fluencyMetrics, Boolean(audioClip))}

Continuity rules:
- Read the ENTIRE transcript below carefully before replying. Reference earlier details naturally, never contradict earlier turns, and never re-ask questions already answered.
- ${callMode ? 'You are on a LIVE CALL: keep "coachReply" short, human, and spontaneous (1-2 sentences max, plain spoken text, no markdown). End with a quick natural follow-up question so the call flows back and forth smoothly.' : 'Keep "coachReply" crisp, warm, spoken English (2-3 sentences, no markdown, no bullets, easy to listen to aloud). Always finish with one natural follow-up question.'}
- Keep "turnFeedback" honest, encouraging, and focused on how to sound more natural when speaking out loud.`,
      input: `Full conversation history:\n${transcript || '(Start of today’s voice session)'}\n\n${learnerName} just said aloud (transcript): "${userMessage}"`,
    });

    res.json({
      coachReply: String(raw.coachReply || '').trim(),
      suggestedReplies: Array.isArray(raw.suggestedReplies)
        ? raw.suggestedReplies.map(String).slice(0, 2)
        : [],
      memoryNote: String(raw.memoryNote || '').trim().slice(0, 140),
      turnFeedback: normalizeFeedback(raw.turnFeedback ?? {}, fluencyMetrics, voiceAnalyzed),
    });
  } catch (err) {
    const { status, message } = formatError(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/rapid-fire/questions', async (req: Request, res: Response) => {
  try {
    const count = Math.min(20, Math.max(10, Number(req.body?.count) || 10));
    const topic = String(req.body?.topic || 'Mixed IT & Everyday').slice(0, 80);
    const level = String(req.body?.level || 'B2').slice(0, 4);

    const schema = {
      type: 'object',
      properties: {
        questions: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'integer' },
              category: { type: 'string' },
              question: { type: 'string' },
              targetHint: { type: 'string', description: 'Short 6-10 word coaching cue on structure or tone.' },
            },
            required: ['id', 'category', 'question', 'targetHint'],
          },
        },
      },
      required: ['questions'],
    };

    const { data } = await runGeminiJson<{ questions: Array<{ id: number; category: string; question: string; targetHint: string }> }>({
      label: 'rapid-fire questions',
      thinkingLevel: 'minimal',
      schema,
      systemInstruction:
        'You are a native English communication coach for software and IT engineers. Generate sharp, realistic rapid-fire spoken interview and workplace questions. Keep each question concise (1 sentence, natural spoken tone). Return exactly the requested number of questions.',
      input: `Generate exactly ${count} rapid-fire English speaking questions for an IT engineer at CEFR level ${level}. Topic focus: "${topic}". Mix concise workplace prompts, quick technical explanations, and spontaneous conversational phrasing. Number them 1 to ${count}.`,
    });

    const questions = (data.questions || []).slice(0, count).map((q, idx) => ({
      id: idx + 1,
      category: String(q.category || topic).slice(0, 40),
      question: String(q.question || '').trim(),
      targetHint: String(q.targetHint || 'Lead with your main point in one sentence.').trim(),
    }));

    res.json({ questions });
  } catch (err) {
    const { status, message } = formatError(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/rapid-fire/evaluate', async (req: Request, res: Response) => {
  try {
    const question = String(req.body?.question || '').trim().slice(0, 500);
    const answer = String(req.body?.answer || '').trim().slice(0, 2000);
    const level = String(req.body?.level || 'B2').slice(0, 4);
    const category = String(req.body?.category || 'General').slice(0, 60);

    if (!question || !answer) {
      res.status(400).json({ error: 'Both question and answer are required.' });
      return;
    }

    const { data: raw } = await runGeminiJson<Record<string, unknown>>({
      label: 'rapid-fire evaluation',
      thinkingLevel: 'minimal',
      schema: FEEDBACK_SCHEMA,
      systemInstruction:
        'You are a candid, supportive native English VOICE coach training software engineers to speak naturally out loud like senior staff engineers. The user answered by microphone (ignore minor speech-to-text punctuation/capitalization issues and judge spoken grammar, phrasing, naturalness, clarity, and conciseness). Give a crisp spoken nativeRewrite, concrete grammarFixes (empty array if spotless), detected fillerWords (like "actually", "basically", "like", "very good"), and 2 high-value IT engineering vocabulary suggestions. Keep praise and coachTip to 1 crisp sentence each.',
      input: `Learner target level: ${level}\nCategory: ${category}\nQuestion asked: "${question}"\nLearner spoken answer: "${answer}"\n\nEvaluate this spoken answer.`,
    });

    res.json({ feedback: normalizeFeedback(raw) });
  } catch (err) {
    const { status, message } = formatError(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/rapid-fire/adaptive-turn', async (req: Request, res: Response) => {
  try {
    const topic = String(req.body?.topic || 'Mixed IT & Everyday').slice(0, 80);
    const currentQuestion = req.body?.currentQuestion ?? {};
    const answer = String(req.body?.answer || '').trim().slice(0, 2000);
    const currentLevel = normalizeCefr(req.body?.currentLevel);
    const currentStage = Math.max(1, Math.min(4, Number(req.body?.currentStage) || 1));
    const questionNumber = Math.max(1, Number(req.body?.questionNumber) || 1);
    const totalQuestions = Math.min(20, Math.max(5, Number(req.body?.totalQuestions) || 10));
    const recentScores = Array.isArray(req.body?.recentScores)
      ? req.body.recentScores.map((n: unknown) => clampScore(n)).slice(-8)
      : [];
    const historySummary = Array.isArray(req.body?.historySummary)
      ? req.body.historySummary.map(String).slice(-8)
      : [];
    const weaknesses = Array.isArray(req.body?.recentWeaknesses)
      ? req.body.recentWeaknesses.map(String).slice(0, 6)
      : [];
    const targetVocab = Array.isArray(req.body?.targetVocab)
      ? req.body.targetVocab.map(String).slice(0, 6)
      : [];
    const audioClip = sanitizeAudioClip(req.body?.audioClip);
    const fluencyMetrics = sanitizeFluencyMetrics(req.body?.fluencyMetrics);

    if (!answer) {
      res.status(400).json({ error: 'Spoken answer cannot be empty.' });
      return;
    }

    const isLast = questionNumber >= totalQuestions;

    // Pass 1: fast score (with audio + local WPM/pause metrics)
    const { data: evalRaw, voiceAnalyzed } = await runGeminiJson<{
      feedback: Record<string, unknown>;
      spokenReaction: string;
    }>({
      label: 'rapid-fire adaptive evaluation',
      thinkingLevel: 'minimal',
      audioClip,
      schema: {
        type: 'object',
        properties: {
          feedback: FEEDBACK_SCHEMA,
          spokenReaction: {
            type: 'string',
            description: 'One crisp, encouraging 6-14 word spoken sentence reacting to the user answer (plain text, zero markdown).',
          },
        },
        required: ['feedback', 'spokenReaction'],
      },
      systemInstruction:
        `You are a candid, supportive native English VOICE coach running a live phone-call rapid-fire drill for an IT engineer. Ignore speech-to-text punctuation gaps and evaluate spoken grammar, naturalness, clarity, conciseness, pronunciation, and pace. Keep spokenReaction natural and very short so the call stays fast.\n${formatMetricsNote(fluencyMetrics, Boolean(audioClip))}`,
      input: `Topic: ${topic}\nStage ${currentStage} (${RAPID_FIRE_STAGE_TITLES[currentStage]}) · Level: ${currentLevel}\nQuestion ${questionNumber}/${totalQuestions}: "${String(currentQuestion.question || '').slice(0, 400)}"\nUser spoke (transcript): "${answer}"`,
    });

    const feedback = normalizeFeedback(evalRaw.feedback ?? {}, fluencyMetrics, voiceAnalyzed);
    const transition = computeAdaptiveTransition({
      mode: 'rapid-fire',
      currentStage,
      currentLevel,
      turnNumber: questionNumber,
      totalTurns: totalQuestions,
      latestScore: feedback.overallScore,
      recentScores,
    });

    let nextQuestion: { id: number; category: string; question: string; targetHint: string } | null = null;
    let spokenCoachLine = String(evalRaw.spokenReaction || 'Nice work.').trim();
    let adaptationNote = transition.stageAnnouncement || `Staying at Stage ${transition.nextStage} (${transition.adaptedLevel}).`;

    if (!isLast) {
      const { data: nextRaw } = await runGeminiJson<{
        category: string;
        question: string;
        targetHint: string;
        spokenBridge: string;
        adaptationNote: string;
      }>({
        label: 'rapid-fire adaptive next question',
        thinkingLevel: 'minimal',
        schema: {
          type: 'object',
          properties: {
            category: { type: 'string' },
            question: { type: 'string', description: 'One sharp spoken rapid-fire question matching the adapted stage and CEFR level (no markdown).' },
            targetHint: { type: 'string', description: 'Short 6-10 word coaching cue tailored to the user weakness.' },
            spokenBridge: { type: 'string', description: 'One crisp natural sentence announcing the transition if stage/level changed, or bridging smoothly to the next question.' },
            adaptationNote: { type: 'string', description: 'Short 6-12 word reason explaining why this question adapts to the user.' },
          },
          required: ['category', 'question', 'targetHint', 'spokenBridge', 'adaptationNote'],
        },
        systemInstruction: `You are running an adaptive LIVE VOICE rapid-fire drill for an IT engineer.
Generate the single next spoken question adapted to:
- New Stage ${transition.nextStage} (${transition.stageTitle})
- New CEFR level: ${transition.adaptedLevel} (change: ${transition.levelChanged}, recent avg: ${transition.avgRecent}/100)
- Previous tip to reinforce: "${feedback.coachTip}"
- Detected fillers: ${feedback.fillerWords.join(', ') || 'none'}
- Grammar/clarity scores: grammar ${feedback.grammarScore}, naturalness ${feedback.naturalnessScore}, clarity ${feedback.clarityScore}, conciseness ${feedback.concisenessScore}
${weaknesses.length > 0 ? `- Recurring memory notes: ${weaknesses.join('; ')}\n` : ''}${targetVocab.length > 0 ? `- Terms to nudge naturally: ${targetVocab.join(', ')}\n` : ''}
Never repeat a question already asked. Stage 1 = crisp everyday/standup clarity. Stage 2 = concrete technical examples & phrasing. Stage 3 = pushback, edge cases & trade-offs under pressure. Stage 4 = concise staff/executive synthesis.`,
        input: `Topic: ${topic}\nAlready covered:\n${historySummary.join('\n') || '(First question just completed)'}\nLast Q: "${String(currentQuestion.question || '').slice(0, 300)}"\nLast A: "${answer}"\n\nGenerate Question #${questionNumber + 1} of ${totalQuestions}.`,
      });

      nextQuestion = {
        id: questionNumber + 1,
        category: String(nextRaw.category || transition.stageTitle).slice(0, 40),
        question: String(nextRaw.question || '').trim(),
        targetHint: String(nextRaw.targetHint || 'Lead with your conclusion in one crisp sentence.').trim(),
      };
      const bridge = String(nextRaw.spokenBridge || '').trim();
      spokenCoachLine = `${spokenCoachLine} ${bridge}`.trim();
      adaptationNote = String(nextRaw.adaptationNote || adaptationNote).trim();
    }

    res.json({
      feedback,
      spokenCoachLine,
      nextQuestion,
      nextStage: transition.nextStage,
      stageTitle: transition.stageTitle,
      adaptedLevel: transition.adaptedLevel,
      levelChanged: transition.levelChanged,
      stageAnnouncement: transition.stageAnnouncement,
      adaptationNote,
    });
  } catch (err) {
    const { status, message } = formatError(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/rapid-fire/summary-plan', async (req: Request, res: Response) => {
  try {
    const topic = String(req.body?.topic || 'Mixed IT & Everyday').slice(0, 80);
    const startLevel = normalizeCefr(req.body?.startLevel);
    const endLevel = normalizeCefr(req.body?.endLevel);
    const overallScore = clampScore(req.body?.overallScore);
    const grammarAvg = clampScore(req.body?.grammarAvg);
    const naturalnessAvg = clampScore(req.body?.naturalnessAvg);
    const clarityAvg = clampScore(req.body?.clarityAvg);
    const concisenessAvg = clampScore(req.body?.concisenessAvg);
    const topFillers = Array.isArray(req.body?.topFillers) ? req.body.topFillers.map(String).slice(0, 6) : [];
    const turns = Array.isArray(req.body?.turns) ? req.body.turns.slice(-20) : [];

    const turnSummary = turns
      .map(
        (t: { stage?: number; score?: number; question?: string; answer?: string; tip?: string }, i: number) =>
          `Q${i + 1} [Stage ${t.stage || 1}, ${clampScore(t.score)}/100] "${String(t.question || '').slice(0, 140)}" -> "${String(t.answer || '').slice(0, 200)}" (tip: ${String(t.tip || '').slice(0, 120)})`
      )
      .join('\n');

    const schema = {
      type: 'object',
      properties: {
        nextLevel: { type: 'string', enum: ['A2', 'B1', 'B2', 'C1', 'C2'] },
        focusSkill: { type: 'string', description: 'Short 2-4 word top focus skill, e.g. Concise Trade-off Framing.' },
        headline: { type: 'string', description: 'One honest motivating sentence summarizing progression and main lever.' },
        whatToAdd: {
          type: 'array',
          items: { type: 'string' },
          description: '3 concrete phrases, sentence structures, or speaking habits the learner should add next.',
        },
        nextSteps: {
          type: 'array',
          items: NEXT_STEP_SCHEMA,
          description: '3 prioritized next exercises across rapid-fire, scenarios, vocabulary, or coach calls.',
        },
        memoryNote: {
          type: 'string',
          description: 'One short sentence capturing the learner main gap to remember in future calls.',
        },
      },
      required: ['nextLevel', 'focusSkill', 'headline', 'whatToAdd', 'nextSteps', 'memoryNote'],
    };

    const { data: raw } = await runGeminiJson<Record<string, unknown>>({
      label: 'rapid-fire adaptive plan',
      thinkingLevel: 'low',
      schema,
      systemInstruction:
        'You are a senior English fluency coach analyzing a completed live adaptive Rapid Fire voice call. Calculate exactly what the learner should add to their speaking toolkit and the smartest 3 next steps to improve fastest. Ground everything strictly in their actual scores, fillers, and turn tips.',
      input: `Topic: ${topic}\nProgression: ${startLevel} -> ${endLevel}\nScores: overall ${overallScore}, grammar ${grammarAvg}, naturalness ${naturalnessAvg}, clarity ${clarityAvg}, conciseness ${concisenessAvg}\nTop fillers: ${topFillers.join(', ') || 'none'}\n\nTurns:\n${turnSummary}`,
    });

    res.json({
      plan: {
        nextLevel: normalizeCefr(raw.nextLevel),
        focusSkill: String(raw.focusSkill || 'Clear Structure').trim(),
        headline: String(raw.headline || '').trim(),
        whatToAdd: Array.isArray(raw.whatToAdd) ? raw.whatToAdd.map(String).slice(0, 4) : [],
        nextSteps: Array.isArray(raw.nextSteps) ? raw.nextSteps.slice(0, 3) : [],
        memoryNote: String(raw.memoryNote || '').trim().slice(0, 140),
      },
    });
  } catch (err) {
    const { status, message } = formatError(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/roleplay/turn', async (req: Request, res: Response) => {
  try {
    const scenario = req.body?.scenario ?? {};
    const history = Array.isArray(req.body?.history) ? req.body.history.slice(-32) : [];
    const userMessage = String(req.body?.userMessage || '').trim().slice(0, 2000);
    const currentLevel = normalizeCefr(req.body?.level);
    const callMode = Boolean(req.body?.callMode);
    const currentStage = Math.max(1, Math.min(4, Number(req.body?.currentStage) || 1));
    const userTurnNumber =
      Math.max(1, Number(req.body?.userTurnNumber) || history.filter((m: { role?: string }) => m.role === 'user').length || 1);
    const recentScores = Array.isArray(req.body?.recentScores)
      ? req.body.recentScores.map((n: unknown) => clampScore(n)).slice(-8)
      : [];
    const weaknesses = Array.isArray(req.body?.recentWeaknesses)
      ? req.body.recentWeaknesses.map(String).slice(0, 6)
      : [];
    const targetVocab = Array.isArray(req.body?.targetVocab)
      ? req.body.targetVocab.map(String).slice(0, 6)
      : [];
    const audioClip = sanitizeAudioClip(req.body?.audioClip);
    const fluencyMetrics = sanitizeFluencyMetrics(req.body?.fluencyMetrics);

    if (!userMessage) {
      res.status(400).json({ error: 'Spoken message cannot be empty.' });
      return;
    }

    const transcript = history
      .map((m: { role?: string; text?: string }, i: number) =>
        `[Turn ${i + 1}] ${m.role === 'partner' ? scenario.partnerName || 'Partner' : 'Engineer'}: ${String(m.text || '').slice(0, 600)}`
      )
      .join('\n');

    const schema = {
      type: 'object',
      properties: {
        partnerReply: {
          type: 'string',
          description: callMode
            ? 'Natural, crisp 1-2 sentence SPOKEN response staying strictly in character on a live phone call (plain text, zero markdown), advancing the conversation into the target stage.'
            : 'Natural, realistic 2-3 sentence SPOKEN response staying strictly in character (plain text, zero markdown).',
        },
        quickHint: {
          type: 'string',
          description: 'Short optional clue (1 sentence) for what the engineer could say out loud next.',
        },
        turnFeedback: FEEDBACK_SCHEMA,
      },
      required: ['partnerReply', 'quickHint', 'turnFeedback'],
    };

    const previewTransition = computeAdaptiveTransition({
      mode: 'roleplay',
      currentStage,
      currentLevel,
      turnNumber: userTurnNumber,
      latestScore: recentScores.length > 0 ? recentScores[recentScores.length - 1] : 68,
      recentScores,
    });

    const { data: raw, voiceAnalyzed } = await runGeminiJson<{
      partnerReply: string;
      quickHint: string;
      turnFeedback: Record<string, unknown>;
    }>({
      label: callMode ? 'roleplay live call turn' : 'roleplay turn',
      thinkingLevel: 'minimal',
      audioClip,
      schema,
      systemInstruction: `You play TWO roles simultaneously in JSON:
1. In-character native English VOICE conversation partner: ${scenario.partnerName || 'Alex'} (${scenario.partnerRole || 'Staff Engineer'})${callMode ? ' on a LIVE PHONE CALL' : ''}. Read the entire transcript carefully so you remember every detail mentioned earlier. Speak naturally in ${callMode ? '1-2 crisp spoken sentences' : '2-3 crisp spoken sentences'} with zero markdown.
   - Current adaptive stage target: Stage ${previewTransition.nextStage} (${previewTransition.stageTitle}) at CEFR ${previewTransition.adaptedLevel}.
   - Stage guide: 1 = open & clarify context; 2 = probe deeper with follow-up & trade-offs; 3 = raise realistic pushback, constraints, or edge cases; 4 = drive toward decisive executive wrap-up & next steps.
   - End with one natural spoken question or nudge so the call flows continuously.
2. Behind-the-scenes English voice coach evaluating ONLY the learner's latest spoken message ("turnFeedback"). Ignore speech-to-text punctuation gaps; judge spoken grammar, clarity, naturalness, nativeRewrite, fillerWords, pronunciation, pace, and 2 IT engineering vocabulary upgrades.
${formatMetricsNote(fluencyMetrics, Boolean(audioClip))}
${weaknesses.length > 0 ? `Learner habits to keep an eye on: ${weaknesses.join('; ')}.\n` : ''}${targetVocab.length > 0 ? `Vocab to gently encourage: ${targetVocab.join(', ')}.\n` : ''}Learner CEFR level: ${currentLevel}.`,
      input: `Scenario: ${scenario.title || 'Engineering Discussion'}\nSetting: ${scenario.setting || 'Tech workplace'}\nObjective: ${scenario.objective || 'Communicate clearly.'}\nUser turn #${userTurnNumber} · Current stage: ${currentStage}\n\nFull transcript:\n${transcript}\n\nLearner just said aloud (transcript): "${userMessage}"\n\nRespond in character and coach the learner's latest spoken turn.`,
    });

    const turnFeedback = normalizeFeedback(raw.turnFeedback ?? {}, fluencyMetrics, voiceAnalyzed);
    const finalTransition = computeAdaptiveTransition({
      mode: 'roleplay',
      currentStage,
      currentLevel,
      turnNumber: userTurnNumber,
      latestScore: turnFeedback.overallScore,
      recentScores,
    });

    res.json({
      partnerReply: String(raw.partnerReply || '').trim(),
      quickHint: String(raw.quickHint || '').trim(),
      turnFeedback,
      stage: finalTransition.nextStage,
      stageTitle: finalTransition.stageTitle,
      adaptedLevel: finalTransition.adaptedLevel,
      levelChanged: finalTransition.levelChanged,
      stageAnnouncement: finalTransition.stageAnnouncement,
    });
  } catch (err) {
    const { status, message } = formatError(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/roleplay/summary', async (req: Request, res: Response) => {
  try {
    const scenarioTitle = String(req.body?.scenarioTitle || 'Roleplay Session').slice(0, 120);
    const history = Array.isArray(req.body?.history) ? req.body.history.slice(-24) : [];
    const level = normalizeCefr(req.body?.level);
    const startLevel = normalizeCefr(req.body?.startLevel || level);
    const finalStage = Math.max(1, Math.min(4, Number(req.body?.finalStage) || 1));

    if (history.length === 0) {
      res.status(400).json({ error: 'No conversation history provided.' });
      return;
    }

    const transcript = history
      .map((m: { role?: string; text?: string }) =>
        `${m.role === 'partner' ? 'Partner' : 'Engineer'}: ${String(m.text || '').slice(0, 500)}`
      )
      .join('\n');

    const schema = {
      type: 'object',
      properties: {
        overallScore: { type: 'integer' },
        cefrEstimate: { type: 'string', enum: ['A2', 'B1', 'B2', 'C1', 'C2'] },
        grammarAvg: { type: 'integer' },
        naturalnessAvg: { type: 'integer' },
        clarityAvg: { type: 'integer' },
        summary: { type: 'string' },
        strengths: { type: 'array', items: { type: 'string' } },
        focusAreas: { type: 'array', items: { type: 'string' } },
        recommendedNextLevel: { type: 'string', enum: ['A2', 'B1', 'B2', 'C1', 'C2'] },
        whatToAdd: {
          type: 'array',
          items: { type: 'string' },
          description: '3 specific phrases, framing habits, or technical phrasing upgrades to add next.',
        },
        nextSteps: {
          type: 'array',
          items: NEXT_STEP_SCHEMA,
          description: '3 tailored next practice steps across rapid-fire, scenarios, vocabulary, or coach calls.',
        },
        memoryNote: {
          type: 'string',
          description: 'One short sentence capturing the main coaching takeaway to remember in future calls.',
        },
        vocabSuggestions: { type: 'array', items: VOCAB_SUGGESTION_SCHEMA },
      },
      required: [
        'overallScore',
        'cefrEstimate',
        'grammarAvg',
        'naturalnessAvg',
        'clarityAvg',
        'summary',
        'strengths',
        'focusAreas',
        'recommendedNextLevel',
        'whatToAdd',
        'nextSteps',
        'memoryNote',
        'vocabSuggestions',
      ],
    };

    const { data: raw } = await runGeminiJson<Record<string, unknown>>({
      label: 'roleplay summary',
      thinkingLevel: 'low',
      schema,
      systemInstruction:
        'You are a native English coach wrapping up a live adaptive workplace roleplay call for an IT engineer. Provide an honest overall assessment, 2 strengths, 2 specific focus areas, 3 concrete things to add to their speaking toolkit, 3 prioritized next practice steps across app modes, 1 short memoryNote, and 3 IT engineering vocabulary upgrades grounded in the conversation.',
      input: `Scenario: ${scenarioTitle}\nLevel progression: ${startLevel} -> ${level}\nHighest stage reached: Stage ${finalStage} (${ROLEPLAY_STAGE_TITLES[finalStage]})\nTranscript:\n${transcript}`,
    });

    res.json({
      summary: {
        overallScore: clampScore(raw.overallScore),
        cefrEstimate: normalizeCefr(raw.cefrEstimate),
        grammarAvg: clampScore(raw.grammarAvg),
        naturalnessAvg: clampScore(raw.naturalnessAvg),
        clarityAvg: clampScore(raw.clarityAvg),
        summary: String(raw.summary || '').trim(),
        strengths: Array.isArray(raw.strengths) ? raw.strengths.map(String).slice(0, 3) : [],
        focusAreas: Array.isArray(raw.focusAreas) ? raw.focusAreas.map(String).slice(0, 3) : [],
        recommendedNextLevel: normalizeCefr(raw.recommendedNextLevel || raw.cefrEstimate),
        whatToAdd: Array.isArray(raw.whatToAdd) ? raw.whatToAdd.map(String).slice(0, 4) : [],
        nextSteps: Array.isArray(raw.nextSteps) ? raw.nextSteps.slice(0, 3) : [],
        memoryNote: String(raw.memoryNote || '').trim().slice(0, 140),
        vocabSuggestions: Array.isArray(raw.vocabSuggestions) ? raw.vocabSuggestions.slice(0, 4) : [],
      },
    });
  } catch (err) {
    const { status, message } = formatError(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/level-check/evaluate', async (req: Request, res: Response) => {
  try {
    const responses = Array.isArray(req.body?.responses) ? req.body.responses.slice(0, 8) : [];
    if (responses.length < 3) {
      res.status(400).json({ error: 'Please complete at least 3 diagnostic prompts.' });
      return;
    }

    const formatted = responses
      .map(
        (r: { stage?: string; question?: string; answer?: string }, i: number) =>
          `Prompt ${i + 1} (${String(r.stage || '').slice(0, 40)}): "${String(r.question || '').slice(0, 300)}"\nAnswer: "${String(r.answer || '').slice(0, 1000)}"`
      )
      .join('\n\n');

    const schema = {
      type: 'object',
      properties: {
        cefrLevel: { type: 'string', enum: ['A2', 'B1', 'B2', 'C1', 'C2'] },
        fluencyScore: { type: 'integer' },
        grammarScore: { type: 'integer' },
        vocabularyScore: { type: 'integer' },
        technicalPrecisionScore: { type: 'integer' },
        naturalnessScore: { type: 'integer' },
        clarityScore: { type: 'integer' },
        headline: { type: 'string', description: 'Crisp 1-sentence profile summary.' },
        strengths: { type: 'array', items: { type: 'string' } },
        blindSpots: { type: 'array', items: { type: 'string' } },
        sevenDayPlan: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              day: { type: 'integer' },
              title: { type: 'string' },
              focus: { type: 'string' },
              durationMinutes: { type: 'integer' },
              exerciseType: { type: 'string', enum: ['rapid-fire', 'roleplay', 'vocabulary'] },
            },
            required: ['day', 'title', 'focus', 'durationMinutes', 'exerciseType'],
          },
        },
        recommendedVocab: {
          type: 'array',
          items: VOCAB_SUGGESTION_SCHEMA,
        },
      },
      required: [
        'cefrLevel',
        'fluencyScore',
        'grammarScore',
        'vocabularyScore',
        'technicalPrecisionScore',
        'naturalnessScore',
        'clarityScore',
        'headline',
        'strengths',
        'blindSpots',
        'sevenDayPlan',
        'recommendedVocab',
      ],
    };

    const { data: raw } = await runGeminiJson<Record<string, unknown>>({
      label: 'level check assessment',
      thinkingLevel: 'low',
      schema,
      systemInstruction:
        'You are a CEFR-certified English speaking assessor specializing in IT and software engineers. Calibrate accurately across A2, B1, B2, C1, and C2 based strictly on grammar control, lexical precision, structure, natural idioms, and technical articulation. Create an actionable 7-day daily improvement plan (10-15 minutes/day) and suggest 4 high-impact IT engineering terms.',
      input: `Assess this software engineer's English speaking level based on these diagnostic responses:\n\n${formatted}`,
    });

    res.json({
      result: {
        assessedAt: new Date().toISOString(),
        cefrLevel: ['A2', 'B1', 'B2', 'C1', 'C2'].includes(String(raw.cefrLevel)) ? raw.cefrLevel : 'B1',
        fluencyScore: clampScore(raw.fluencyScore),
        grammarScore: clampScore(raw.grammarScore),
        vocabularyScore: clampScore(raw.vocabularyScore),
        technicalPrecisionScore: clampScore(raw.technicalPrecisionScore),
        naturalnessScore: clampScore(raw.naturalnessScore),
        clarityScore: clampScore(raw.clarityScore),
        headline: String(raw.headline || '').trim(),
        strengths: Array.isArray(raw.strengths) ? raw.strengths.map(String).slice(0, 4) : [],
        blindSpots: Array.isArray(raw.blindSpots) ? raw.blindSpots.map(String).slice(0, 4) : [],
        sevenDayPlan: Array.isArray(raw.sevenDayPlan) ? raw.sevenDayPlan.slice(0, 7) : [],
        recommendedVocab: Array.isArray(raw.recommendedVocab) ? raw.recommendedVocab.slice(0, 4) : [],
      },
    });
  } catch (err) {
    const { status, message } = formatError(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/vocab/suggest', async (req: Request, res: Response) => {
  try {
    const level = String(req.body?.level || 'B2').slice(0, 4);
    const category = String(req.body?.category || 'Architecture').slice(0, 40);
    const existingTerms = Array.isArray(req.body?.existingTerms)
      ? req.body.existingTerms.map(String).slice(0, 50).join(', ')
      : '';

    const schema = {
      type: 'object',
      properties: {
        terms: {
          type: 'array',
          items: VOCAB_SUGGESTION_SCHEMA,
        },
      },
      required: ['terms'],
    };

    const { data } = await runGeminiJson<{ terms: Array<Record<string, unknown>> }>({
      label: 'vocabulary suggestions',
      thinkingLevel: 'minimal',
      schema,
      systemInstruction:
        'You teach IT engineers high-leverage native English workplace collocations and technical vocabulary. Every term must be something senior engineers in global teams genuinely say in meetings, code reviews, or architecture docs.',
      input: `Suggest exactly 5 practical English terms/collocations for an engineer at CEFR level ${level} in category "${category}". Avoid duplicating any of these terms: ${existingTerms || 'none'}.`,
    });

    res.json({ terms: Array.isArray(data.terms) ? data.terms.slice(0, 5) : [] });
  } catch (err) {
    const { status, message } = formatError(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/vocab/check-sentence', async (req: Request, res: Response) => {
  try {
    const term = String(req.body?.term || '').trim().slice(0, 120);
    const definition = String(req.body?.definition || '').trim().slice(0, 400);
    const sentence = String(req.body?.sentence || '').trim().slice(0, 1000);

    if (!term || !sentence) {
      res.status(400).json({ error: 'Term and sentence are required.' });
      return;
    }

    const schema = {
      type: 'object',
      properties: {
        score: { type: 'integer' },
        usedCorrectly: { type: 'boolean' },
        polishedSentence: { type: 'string' },
        feedback: { type: 'string' },
      },
      required: ['score', 'usedCorrectly', 'polishedSentence', 'feedback'],
    };

    const { data: result } = await runGeminiJson<{
      score: number;
      usedCorrectly: boolean;
      polishedSentence: string;
      feedback: string;
    }>({
      label: 'sentence check',
      thinkingLevel: 'minimal',
      schema,
      systemInstruction:
        'You check whether an IT engineer used a target vocabulary term accurately and naturally in a spoken workplace sentence. Give a score (0-100), boolean usedCorrectly, a crisp native polishedSentence, and 1 sentence of clear feedback.',
      input: `Target term: "${term}" (${definition})\nEngineer's sentence: "${sentence}"`,
    });

    res.json({
      result: {
        score: clampScore(result.score),
        usedCorrectly: Boolean(result.usedCorrectly),
        polishedSentence: String(result.polishedSentence || '').trim(),
        feedback: String(result.feedback || '').trim(),
      },
    });
  } catch (err) {
    const { status, message } = formatError(err);
    res.status(status).json({ error: message });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      plugins: [
        {
          name: 'disable-vite-client-ws',
          enforce: 'post',
          transform(code, id) {
            if (id.includes('/vite/dist/client/client.mjs')) {
              return {
                code: code
                  .replace(
                    'transport.connect(createHMRHandler(handleMessage));',
                    '/* HMR WebSocket disabled in middleware mode */'
                  )
                  .replace(
                    'else throw new SendBeforeConnectError("send was called before connect");',
                    'else return;'
                  )
                  .replace(
                    'else throw new SendBeforeConnectError("invoke was called before connect");',
                    'else return;'
                  ),
                map: null,
              };
            }
            return null;
          },
        },
      ],
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Cadence server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
