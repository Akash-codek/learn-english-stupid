import type {
  AnswerFeedback,
  AudioClipPayload,
  CEFRLevel,
  CoachChatResponse,
  CoachMessage,
  FluencyMetrics,
  LearnerProfile,
  LevelCheckPrompt,
  LevelCheckResult,
  RapidFireAdaptiveTurnResponse,
  RapidFireQuestion,
  RapidFireSummaryPlan,
  RapidFireTopic,
  RoleplayMessage,
  RoleplayScenario,
  RoleplaySummaryResponse,
  RoleplayTurnResponse,
  SentenceCheckResult,
  VocabCategory,
  VocabSuggestion,
} from '../types';

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status}).`);
  }
  return data;
}

export async function sendCoachMessage(params: {
  profile: LearnerProfile & { cefrLevel: CEFRLevel | null };
  history: CoachMessage[];
  userMessage: string;
  recentWeaknesses: string[];
  targetVocab: string[];
  mode?: 'call' | 'practice';
  audioClip?: AudioClipPayload;
  fluencyMetrics?: FluencyMetrics;
}): Promise<CoachChatResponse> {
  return postJson<CoachChatResponse>('/api/coach/chat', params);
}

export async function fetchRapidFireQuestions(
  count: number,
  topic: RapidFireTopic,
  level: CEFRLevel
): Promise<RapidFireQuestion[]> {
  const data = await postJson<{ questions: RapidFireQuestion[] }>('/api/rapid-fire/questions', {
    count,
    topic,
    level,
  });
  return data.questions;
}

export async function evaluateRapidFireAnswer(params: {
  question: string;
  answer: string;
  category: string;
  level: CEFRLevel;
}): Promise<AnswerFeedback> {
  const data = await postJson<{ feedback: AnswerFeedback }>('/api/rapid-fire/evaluate', params);
  return data.feedback;
}

export async function sendAdaptiveRapidFireTurn(params: {
  topic: RapidFireTopic;
  currentQuestion: RapidFireQuestion;
  answer: string;
  currentLevel: CEFRLevel;
  currentStage: number;
  questionNumber: number;
  totalQuestions: number;
  recentScores: number[];
  historySummary: string[];
  recentWeaknesses: string[];
  targetVocab: string[];
  audioClip?: AudioClipPayload;
  fluencyMetrics?: FluencyMetrics;
}): Promise<RapidFireAdaptiveTurnResponse> {
  return postJson<RapidFireAdaptiveTurnResponse>('/api/rapid-fire/adaptive-turn', params);
}

export async function fetchRapidFireSummaryPlan(params: {
  topic: RapidFireTopic;
  startLevel: CEFRLevel;
  endLevel: CEFRLevel;
  overallScore: number;
  grammarAvg: number;
  naturalnessAvg: number;
  clarityAvg: number;
  concisenessAvg: number;
  topFillers: string[];
  turns: Array<{ question: string; answer: string; score: number; stage: number; tip: string }>;
}): Promise<RapidFireSummaryPlan> {
  const data = await postJson<{ plan: RapidFireSummaryPlan }>('/api/rapid-fire/summary-plan', params);
  return data.plan;
}

export async function sendRoleplayTurn(params: {
  scenario: RoleplayScenario;
  history: RoleplayMessage[];
  userMessage: string;
  level: CEFRLevel;
  callMode?: boolean;
  currentStage?: number;
  userTurnNumber?: number;
  recentScores?: number[];
  recentWeaknesses?: string[];
  targetVocab?: string[];
  audioClip?: AudioClipPayload;
  fluencyMetrics?: FluencyMetrics;
}): Promise<RoleplayTurnResponse> {
  return postJson<RoleplayTurnResponse>('/api/roleplay/turn', params);
}

export async function finalizeRoleplaySummary(params: {
  scenarioTitle: string;
  history: RoleplayMessage[];
  level: CEFRLevel;
  startLevel?: CEFRLevel;
  finalStage?: number;
}): Promise<RoleplaySummaryResponse> {
  const data = await postJson<{ summary: RoleplaySummaryResponse }>('/api/roleplay/summary', params);
  return data.summary;
}

export async function evaluateLevelCheck(
  responses: Array<LevelCheckPrompt & { answer: string }>
): Promise<LevelCheckResult> {
  const data = await postJson<{ result: LevelCheckResult }>('/api/level-check/evaluate', { responses });
  return data.result;
}

export async function fetchVocabSuggestions(params: {
  level: CEFRLevel;
  category: VocabCategory;
  existingTerms: string[];
}): Promise<VocabSuggestion[]> {
  const data = await postJson<{ terms: VocabSuggestion[] }>('/api/vocab/suggest', params);
  return data.terms;
}

export async function checkVocabSentence(params: {
  term: string;
  definition: string;
  sentence: string;
}): Promise<SentenceCheckResult> {
  const data = await postJson<{ result: SentenceCheckResult }>('/api/vocab/check-sentence', params);
  return data.result;
}
