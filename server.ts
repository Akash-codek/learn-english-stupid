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
const MODEL = 'gemini-helium';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const app = express();
app.use(express.json({ limit: '1mb' }));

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
  ],
} as const;

function parseJsonResponse<T>(raw: string | undefined, fallbackLabel: string): T {
  const cleaned = (raw ?? '').trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  if (!cleaned) {
    throw new Error(`Empty response received for ${fallbackLabel}.`);
  }
  return JSON.parse(cleaned) as T;
}

async function runGeminiJson<T>(options: {
  input: string;
  systemInstruction: string;
  schema: Record<string, unknown>;
  thinkingLevel?: 'minimal' | 'low' | 'medium';
  label: string;
}): Promise<T> {
  if (!process.env.GEMINI_API_KEY) {
    const err = new Error('GEMINI_API_KEY is not configured. Please add your API key in Settings > Secrets.');
    (err as Error & { status?: number }).status = 500;
    throw err;
  }

  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const interaction = await ai.interactions.create({
        model: MODEL,
        input: options.input,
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
    } catch (err) {
      lastError = err;
      const status = (err as { status?: number })?.status;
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

function normalizeFeedback(raw: Record<string, unknown>) {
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
  };
}

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true, model: MODEL });
});

app.post('/api/coach/chat', async (req: Request, res: Response) => {
  try {
    const profile = req.body?.profile ?? {};
    const history = Array.isArray(req.body?.history) ? req.body.history.slice(-18) : [];
    const userMessage = String(req.body?.userMessage || '').trim().slice(0, 2000);
    const weaknesses = Array.isArray(req.body?.recentWeaknesses)
      ? req.body.recentWeaknesses.map(String).slice(0, 5)
      : [];
    const targetVocab = Array.isArray(req.body?.targetVocab)
      ? req.body.targetVocab.map(String).slice(0, 6)
      : [];

    if (!userMessage) {
      res.status(400).json({ error: 'Message cannot be empty.' });
      return;
    }

    const learnerName = String(profile.name || 'Friend').slice(0, 40);
    const learnerRole = String(profile.role || 'Software Engineer').slice(0, 60);
    const learnerGoal = String(profile.goal || 'Speak fluent, natural English at work').slice(0, 140);
    const nativeLang = String(profile.nativeLanguage || '').slice(0, 40);
    const coachName = String(profile.coachName || 'Maya').slice(0, 30);
    const cefrLevel = String(profile.cefrLevel || 'B2').slice(0, 4);

    const transcript = history
      .map((m: { role?: string; text?: string }) =>
        `${m.role === 'coach' ? coachName : learnerName}: ${String(m.text || '').slice(0, 600)}`
      )
      .join('\n');

    const schema = {
      type: 'object',
      properties: {
        coachReply: {
          type: 'string',
          description: 'Warm, natural 2-4 sentence one-to-one spoken reply as a personal native English tutor and friend. Address the user naturally, respond genuinely to their ideas, and ask one engaging follow-up question.',
        },
        suggestedReplies: {
          type: 'array',
          items: { type: 'string' },
          description: '2 short natural ways the user could continue the conversation if they want a nudge.',
        },
        memoryNote: {
          type: 'string',
          description: 'Optional 1 short sentence capturing a recurring speaking habit or topic to remember for this learner (empty string if nothing notable).',
        },
        turnFeedback: FEEDBACK_SCHEMA,
      },
      required: ['coachReply', 'suggestedReplies', 'memoryNote', 'turnFeedback'],
    };

    const raw = await runGeminiJson<{
      coachReply: string;
      suggestedReplies: string[];
      memoryNote: string;
      turnFeedback: Record<string, unknown>;
    }>({
      label: 'personal 1-on-1 coach chat',
      thinkingLevel: 'low',
      schema,
      systemInstruction: `You are ${coachName}, ${learnerName}'s private, dedicated 1-on-1 native English conversation partner and coach.
Learner profile:
- Name: ${learnerName}
- Role: ${learnerRole}
- Primary goal: ${learnerGoal}
${nativeLang ? `- Native language: ${nativeLang} (watch gently for common phrasing transfers without lecturing)\n` : ''}- Current CEFR level: ${cefrLevel}
${weaknesses.length > 0 ? `- Known personal focus areas: ${weaknesses.join('; ')}\n` : ''}${targetVocab.length > 0 ? `- IT terms they are currently learning: ${targetVocab.join(', ')} (naturally weave one in occasionally)\n` : ''}
Respond in JSON with:
1. "coachReply": Warm, authentic, human 1-on-1 conversation (2-4 concise spoken sentences). Do NOT sound like a robotic grading app—talk to ${learnerName} like a sharp, supportive native mentor who remembers them. Always end with one natural follow-up question.
2. "suggestedReplies": 2 brief sample follow-up lines ${learnerName} could say next.
3. "memoryNote": One short note about a habit, goal, or topic worth remembering (or "" if none).
4. "turnFeedback": Honest, constructive feedback on ${learnerName}'s latest message with scores, a crisp nativeRewrite, grammarFixes, fillerWords, and 1-2 relevant IT engineering or everyday native vocabulary upgrades.`,
      input: `Recent 1-on-1 conversation:\n${transcript || '(First message of the day)'}\n\n${learnerName}'s latest message: "${userMessage}"`,
    });

    res.json({
      coachReply: String(raw.coachReply || '').trim(),
      suggestedReplies: Array.isArray(raw.suggestedReplies)
        ? raw.suggestedReplies.map(String).slice(0, 2)
        : [],
      memoryNote: String(raw.memoryNote || '').trim().slice(0, 140),
      turnFeedback: normalizeFeedback(raw.turnFeedback ?? {}),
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

    const data = await runGeminiJson<{ questions: Array<{ id: number; category: string; question: string; targetHint: string }> }>({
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

    const raw = await runGeminiJson<Record<string, unknown>>({
      label: 'rapid-fire evaluation',
      thinkingLevel: 'low',
      schema: FEEDBACK_SCHEMA,
      systemInstruction:
        'You are a candid, supportive native English coach who trains software engineers to speak naturally like senior staff engineers in US/UK tech teams. Grade honestly (do not inflate weak answers). Give a crisp nativeRewrite, concrete grammarFixes (empty array if spotless), detected fillerWords (like "actually", "basically", "like", "very good"), and 2 high-value IT engineering vocabulary suggestions that would elevate this exact answer. Keep praise and coachTip to 1 crisp sentence each.',
      input: `Learner target level: ${level}\nCategory: ${category}\nQuestion asked: "${question}"\nLearner spoken/typed answer: "${answer}"\n\nEvaluate this answer in detail.`,
    });

    res.json({ feedback: normalizeFeedback(raw) });
  } catch (err) {
    const { status, message } = formatError(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/roleplay/turn', async (req: Request, res: Response) => {
  try {
    const scenario = req.body?.scenario ?? {};
    const history = Array.isArray(req.body?.history) ? req.body.history.slice(-16) : [];
    const userMessage = String(req.body?.userMessage || '').trim().slice(0, 2000);
    const level = String(req.body?.level || 'B2').slice(0, 4);

    if (!userMessage) {
      res.status(400).json({ error: 'Message cannot be empty.' });
      return;
    }

    const transcript = history
      .map((m: { role?: string; text?: string }) =>
        `${m.role === 'partner' ? scenario.partnerName || 'Partner' : 'Engineer'}: ${String(m.text || '').slice(0, 600)}`
      )
      .join('\n');

    const schema = {
      type: 'object',
      properties: {
        partnerReply: {
          type: 'string',
          description: 'Natural, realistic 2-3 sentence spoken response staying strictly in character.',
        },
        quickHint: {
          type: 'string',
          description: 'Short optional clue (1 sentence) for what the engineer could say next.',
        },
        turnFeedback: FEEDBACK_SCHEMA,
      },
      required: ['partnerReply', 'quickHint', 'turnFeedback'],
    };

    const raw = await runGeminiJson<{
      partnerReply: string;
      quickHint: string;
      turnFeedback: Record<string, unknown>;
    }>({
      label: 'roleplay turn',
      thinkingLevel: 'low',
      schema,
      systemInstruction: `You play TWO roles simultaneously in JSON:
1. In-character native English conversation partner: ${scenario.partnerName || 'Alex'} (${scenario.partnerRole || 'Staff Engineer'}). Speak naturally with idioms, crisp workplace cadence, and realistic follow-up questions in 2-3 sentences. Keep the scenario moving forward.
2. Behind-the-scenes English coach evaluating ONLY the learner's latest message ("turnFeedback") with honest scores, a nativeRewrite, grammarFixes, fillerWords, and 2 relevant IT engineering vocabulary upgrades.
Learner CEFR level: ${level}.`,
      input: `Scenario: ${scenario.title || 'Engineering Discussion'}\nSetting: ${scenario.setting || 'Tech workplace'}\nObjective: ${scenario.objective || 'Communicate clearly.'}\n\nRecent transcript:\n${transcript}\n\nLearner's latest message: "${userMessage}"\n\nRespond in character and coach the learner's latest message.`,
    });

    res.json({
      partnerReply: String(raw.partnerReply || '').trim(),
      quickHint: String(raw.quickHint || '').trim(),
      turnFeedback: normalizeFeedback(raw.turnFeedback ?? {}),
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
    const level = String(req.body?.level || 'B2').slice(0, 4);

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
        'vocabSuggestions',
      ],
    };

    const raw = await runGeminiJson<Record<string, unknown>>({
      label: 'roleplay summary',
      thinkingLevel: 'low',
      schema,
      systemInstruction:
        'You are a native English coach wrapping up a workplace roleplay for an IT engineer. Provide an honest overall assessment, 2 strengths, 2 specific focus areas for next time, and 3 IT engineering vocabulary upgrades grounded in the conversation.',
      input: `Scenario: ${scenarioTitle}\nTarget CEFR: ${level}\nTranscript:\n${transcript}`,
    });

    res.json({
      summary: {
        overallScore: clampScore(raw.overallScore),
        cefrEstimate: ['A2', 'B1', 'B2', 'C1', 'C2'].includes(String(raw.cefrEstimate)) ? raw.cefrEstimate : 'B1',
        grammarAvg: clampScore(raw.grammarAvg),
        naturalnessAvg: clampScore(raw.naturalnessAvg),
        clarityAvg: clampScore(raw.clarityAvg),
        summary: String(raw.summary || '').trim(),
        strengths: Array.isArray(raw.strengths) ? raw.strengths.map(String).slice(0, 3) : [],
        focusAreas: Array.isArray(raw.focusAreas) ? raw.focusAreas.map(String).slice(0, 3) : [],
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

    const raw = await runGeminiJson<Record<string, unknown>>({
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

    const data = await runGeminiJson<{ terms: Array<Record<string, unknown>> }>({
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

    const result = await runGeminiJson<{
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
