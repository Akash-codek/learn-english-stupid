export type CEFRLevel = 'A2' | 'B1' | 'B2' | 'C1' | 'C2';

export type AccentCode = 'en-US' | 'en-GB' | 'en-AU' | 'en-IN';

export type ActiveView = 'coach' | 'rapid-fire' | 'scenarios' | 'vocabulary' | 'progress' | 'level-check';

export interface LearnerProfile {
  id: string;
  name: string;
  role: string;
  nativeLanguage: string;
  goal: string;
  coachName: 'Maya' | 'Daniel';
  accent: AccentCode;
  dailyGoalMinutes: number;
  createdAt: string;
}

export interface CoachMessage {
  id: string;
  role: 'coach' | 'user';
  text: string;
  timestamp: string;
  feedback?: AnswerFeedback;
  suggestedReplies?: string[];
}

export interface CoachChatResponse {
  coachReply: string;
  suggestedReplies: string[];
  memoryNote: string;
  turnFeedback: AnswerFeedback;
}

export type VocabCategory =
  | 'Architecture'
  | 'Incident'
  | 'Leadership'
  | 'Code Review'
  | 'Daily Standup'
  | 'Everyday Idioms';

export interface VocabSuggestion {
  term: string;
  pronunciation: string;
  category: VocabCategory;
  definition: string;
  weakAlternative: string;
  nativeExample: string;
}

export interface VocabItem extends VocabSuggestion {
  id: string;
  level: CEFRLevel;
  mastered: boolean;
  savedAt: string;
  source: string;
  practiceCount: number;
}

export interface RapidFireQuestion {
  id: number;
  category: string;
  question: string;
  targetHint: string;
}

export interface GrammarFix {
  original: string;
  improved: string;
  reason: string;
}

export interface AudioClipPayload {
  mimeType: string;
  data: string;
}

export interface FluencyMetrics {
  wpm: number;
  durationSec: number;
  wordCount: number;
  pauseCount: number;
  longestPauseSec: number;
  speakingRatio: number;
  volumeConsistency: 'steady' | 'soft' | 'uneven';
  paceLabel: 'Slow & hesitant' | 'Natural pace' | 'Fast' | 'Rushed';
}

export interface AnswerFeedback {
  overallScore: number;
  grammarScore: number;
  naturalnessScore: number;
  clarityScore: number;
  concisenessScore: number;
  cefrEstimate: CEFRLevel;
  nativeRewrite: string;
  praise: string;
  coachTip: string;
  grammarFixes: GrammarFix[];
  fillerWords: string[];
  vocabSuggestions: VocabSuggestion[];
  pronunciationNote?: string;
  toneAndPaceNote?: string;
  fluencyMetrics?: FluencyMetrics;
  voiceAnalyzed?: boolean;
}

export interface RapidFireTurnRecord {
  question: RapidFireQuestion;
  answer: string;
  skipped: boolean;
  elapsedSeconds: number;
  feedback: AnswerFeedback | null;
}

export type RapidFireTopic =
  | 'Mixed IT & Everyday'
  | 'System Design'
  | 'Behavioral & Leadership'
  | 'Daily Standup'
  | 'Debugging & Incidents';

export interface AdaptiveNextStep {
  title: string;
  reason: string;
  targetType: 'rapid-fire' | 'scenarios' | 'vocabulary' | 'coach';
  recommendedLevel: CEFRLevel;
}

export interface StageEvent {
  turnNumber: number;
  stage: number;
  stageTitle: string;
  level: CEFRLevel;
  change: 'up' | 'down' | 'same';
  reason: string;
}

export interface RapidFireAdaptiveTurnResponse {
  feedback: AnswerFeedback;
  spokenCoachLine: string;
  nextQuestion: RapidFireQuestion | null;
  nextStage: number;
  stageTitle: string;
  adaptedLevel: CEFRLevel;
  levelChanged: 'up' | 'down' | 'same';
  stageAnnouncement: string;
  adaptationNote: string;
}

export interface RapidFireSummaryPlan {
  nextLevel: CEFRLevel;
  focusSkill: string;
  headline: string;
  whatToAdd: string[];
  nextSteps: AdaptiveNextStep[];
  memoryNote: string;
}

export interface RoleplayScenario {
  id: string;
  title: string;
  category: string;
  difficulty: CEFRLevel;
  partnerName: string;
  partnerRole: string;
  setting: string;
  objective: string;
  openingLine: string;
  keyVocabFocus: string[];
  imagePath?: string;
  accentTone?: string;
  isCustom?: boolean;
}

export interface RoleplayMessage {
  id: string;
  role: 'partner' | 'user';
  text: string;
  timestamp: string;
  feedback?: AnswerFeedback;
}

export interface RoleplayTurnResponse {
  partnerReply: string;
  quickHint: string;
  turnFeedback: AnswerFeedback;
  stage: number;
  stageTitle: string;
  adaptedLevel: CEFRLevel;
  levelChanged: 'up' | 'down' | 'same';
  stageAnnouncement: string;
}

export interface RoleplaySummaryResponse {
  overallScore: number;
  cefrEstimate: CEFRLevel;
  grammarAvg: number;
  naturalnessAvg: number;
  clarityAvg: number;
  summary: string;
  strengths: string[];
  focusAreas: string[];
  recommendedNextLevel: CEFRLevel;
  whatToAdd: string[];
  nextSteps: AdaptiveNextStep[];
  memoryNote: string;
  vocabSuggestions: VocabSuggestion[];
}

export interface LevelCheckPrompt {
  id: string;
  stage: string;
  question: string;
  guidance: string;
}

export interface DailyPlanItem {
  day: number;
  title: string;
  focus: string;
  durationMinutes: number;
  exerciseType: 'rapid-fire' | 'roleplay' | 'vocabulary';
}

export interface LevelCheckResult {
  assessedAt: string;
  cefrLevel: CEFRLevel;
  fluencyScore: number;
  grammarScore: number;
  vocabularyScore: number;
  technicalPrecisionScore: number;
  naturalnessScore: number;
  clarityScore: number;
  headline: string;
  strengths: string[];
  blindSpots: string[];
  sevenDayPlan: DailyPlanItem[];
  recommendedVocab: VocabSuggestion[];
}

export interface FluencySession {
  id: string;
  date: string;
  isoDate: string;
  type: 'rapid-fire' | 'roleplay' | 'level-check';
  title: string;
  score: number;
  cefrEstimate: CEFRLevel;
  durationMinutes: number;
  itemsCompleted: number;
  grammarScore: number;
  naturalnessScore: number;
  clarityScore: number;
  topTakeaway: string;
}

export interface SentenceCheckResult {
  score: number;
  usedCorrectly: boolean;
  polishedSentence: string;
  feedback: string;
}

export interface UserState {
  profile: LearnerProfile | null;
  cefrLevel: CEFRLevel | null;
  lastLevelCheck: LevelCheckResult | null;
  sessions: FluencySession[];
  vocabBank: VocabItem[];
  coachChat: CoachMessage[];
  memoryNotes: string[];
  dailyGoalMinutes: number;
}
