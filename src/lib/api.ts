import type {
  AnswerFeedback,
  CEFRLevel,
  CoachChatResponse,
  CoachMessage,
  LearnerProfile,
  LevelCheckPrompt,
  LevelCheckResult,
  RapidFireQuestion,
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

export async function sendRoleplayTurn(params: {
  scenario: RoleplayScenario;
  history: RoleplayMessage[];
  userMessage: string;
  level: CEFRLevel;
}): Promise<RoleplayTurnResponse> {
  return postJson<RoleplayTurnResponse>('/api/roleplay/turn', params);
}

export async function finalizeRoleplaySummary(params: {
  scenarioTitle: string;
  history: RoleplayMessage[];
  level: CEFRLevel;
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
