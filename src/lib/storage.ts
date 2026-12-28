import { INITIAL_VOCAB_BANK } from '../data/scenarios';
import type {
  CEFRLevel,
  FluencySession,
  LearnerProfile,
  LevelCheckResult,
  UserState,
  VocabItem,
  VocabSuggestion,
} from '../types';

const PROFILES_KEY = 'cadence_personal_profiles_v2';
const ACTIVE_PROFILE_KEY = 'cadence_active_profile_id_v2';
const STATE_PREFIX = 'cadence_profile_state_v2_';

export function createEmptyState(profile: LearnerProfile | null): UserState {
  return {
    profile,
    cefrLevel: null,
    lastLevelCheck: null,
    sessions: [],
    vocabBank: INITIAL_VOCAB_BANK,
    coachChat: [],
    memoryNotes: [],
    dailyGoalMinutes: profile?.dailyGoalMinutes ?? 15,
  };
}

export function listProfiles(): LearnerProfile[] {
  try {
    const raw = localStorage.getItem(PROFILES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as LearnerProfile[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveProfiles(profiles: LearnerProfile[]): void {
  try {
    localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles));
  } catch {
    // Ignore storage quota issues
  }
}

export function getActiveProfileId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_PROFILE_KEY);
  } catch {
    return null;
  }
}

export function setActiveProfileId(id: string | null): void {
  try {
    if (id) {
      localStorage.setItem(ACTIVE_PROFILE_KEY, id);
    } else {
      localStorage.removeItem(ACTIVE_PROFILE_KEY);
    }
  } catch {
    // Ignore storage issues
  }
}

export function loadProfileState(profileId: string): UserState {
  const profiles = listProfiles();
  const profile = profiles.find((p) => p.id === profileId) ?? null;
  try {
    const raw = localStorage.getItem(`${STATE_PREFIX}${profileId}`);
    if (!raw) return createEmptyState(profile);
    const parsed = JSON.parse(raw) as Partial<UserState>;
    return {
      profile: parsed.profile ?? profile,
      cefrLevel: parsed.cefrLevel ?? null,
      lastLevelCheck: parsed.lastLevelCheck ?? null,
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      vocabBank:
        Array.isArray(parsed.vocabBank) && parsed.vocabBank.length > 0
          ? parsed.vocabBank
          : INITIAL_VOCAB_BANK,
      coachChat: Array.isArray(parsed.coachChat) ? parsed.coachChat.slice(-60) : [],
      memoryNotes: Array.isArray(parsed.memoryNotes) ? parsed.memoryNotes.slice(-12) : [],
      dailyGoalMinutes:
        typeof parsed.dailyGoalMinutes === 'number'
          ? parsed.dailyGoalMinutes
          : profile?.dailyGoalMinutes ?? 15,
    };
  } catch {
    return createEmptyState(profile);
  }
}

export function saveProfileState(profileId: string, state: UserState): void {
  try {
    localStorage.setItem(`${STATE_PREFIX}${profileId}`, JSON.stringify(state));
    if (state.profile) {
      const profiles = listProfiles();
      const idx = profiles.findIndex((p) => p.id === profileId);
      if (idx >= 0) {
        profiles[idx] = state.profile;
      } else {
        profiles.push(state.profile);
      }
      saveProfiles(profiles);
    }
  } catch {
    // Ignore storage quota issues
  }
}

export function deleteProfile(profileId: string): void {
  try {
    const remaining = listProfiles().filter((p) => p.id !== profileId);
    saveProfiles(remaining);
    localStorage.removeItem(`${STATE_PREFIX}${profileId}`);
    if (getActiveProfileId() === profileId) {
      setActiveProfileId(remaining[0]?.id ?? null);
    }
  } catch {
    // Ignore
  }
}

export function exportProfileBackup(state: UserState): void {
  const safeName = (state.profile?.name || 'cadence-profile')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-');
  const blob = new Blob([JSON.stringify({ version: 2, exportedAt: new Date().toISOString(), state }, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `cadence-${safeName}-backup.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function parseImportedBackup(rawText: string): UserState {
  const parsed = JSON.parse(rawText) as { state?: Partial<UserState>; profile?: LearnerProfile };
  const s = parsed.state ?? (parsed as Partial<UserState>);
  if (!s.profile || !s.profile.name) {
    throw new Error('This file does not look like a valid Cadence personal backup.');
  }
  const id = `p-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const importedProfile: LearnerProfile = {
    ...s.profile,
    id,
  };
  return {
    profile: importedProfile,
    cefrLevel: s.cefrLevel ?? null,
    lastLevelCheck: s.lastLevelCheck ?? null,
    sessions: Array.isArray(s.sessions) ? s.sessions : [],
    vocabBank: Array.isArray(s.vocabBank) && s.vocabBank.length > 0 ? s.vocabBank : INITIAL_VOCAB_BANK,
    coachChat: Array.isArray(s.coachChat) ? s.coachChat.slice(-60) : [],
    memoryNotes: Array.isArray(s.memoryNotes) ? s.memoryNotes.slice(-12) : [],
    dailyGoalMinutes: typeof s.dailyGoalMinutes === 'number' ? s.dailyGoalMinutes : importedProfile.dailyGoalMinutes,
  };
}

export function getLocalDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function computeStreak(sessions: FluencySession[]): number {
  if (sessions.length === 0) return 0;
  const uniqueDays = new Set(sessions.map((s) => s.date));
  let streak = 0;
  const cursor = new Date();

  if (!uniqueDays.has(getLocalDateKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
    if (!uniqueDays.has(getLocalDateKey(cursor))) {
      return 0;
    }
  }

  while (uniqueDays.has(getLocalDateKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function computeDailyMinutesToday(sessions: FluencySession[]): number {
  const today = getLocalDateKey();
  return sessions.filter((s) => s.date === today).reduce((sum, s) => sum + s.durationMinutes, 0);
}

export function computeAverageScore(sessions: FluencySession[]): number | null {
  if (sessions.length === 0) return null;
  const recent = sessions.slice(0, 7);
  const sum = recent.reduce((acc, s) => acc + s.score, 0);
  return Math.round(sum / recent.length);
}

export interface DailyTrendPoint {
  date: string;
  label: string;
  score: number | null;
  sessionsCount: number;
}

export function computeFourteenDayTrend(sessions: FluencySession[]): DailyTrendPoint[] {
  const grouped = new Map<string, number[]>();
  for (const s of sessions) {
    const arr = grouped.get(s.date) ?? [];
    arr.push(s.score);
    grouped.set(s.date, arr);
  }

  const points: DailyTrendPoint[] = [];
  const today = new Date();
  for (let i = 13; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const key = getLocalDateKey(d);
    const scores = grouped.get(key) ?? [];
    const avg = scores.length > 0 ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
    points.push({
      date: key,
      label: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      score: avg,
      sessionsCount: scores.length,
    });
  }
  return points;
}

export function addVocabItem(
  current: VocabItem[],
  suggestion: VocabSuggestion,
  level: CEFRLevel,
  source: string
): VocabItem[] {
  const exists = current.some((v) => v.term.toLowerCase() === suggestion.term.toLowerCase());
  if (exists) return current;
  const newItem: VocabItem = {
    ...suggestion,
    id: `v-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    level,
    mastered: false,
    savedAt: new Date().toISOString(),
    source,
    practiceCount: 0,
  };
  return [newItem, ...current];
}

export function mergeLevelCheck(state: UserState, result: LevelCheckResult): UserState {
  const session: FluencySession = {
    id: `s-${Date.now()}`,
    date: getLocalDateKey(),
    isoDate: result.assessedAt,
    type: 'level-check',
    title: `CEFR Level Check (${result.cefrLevel})`,
    score: result.fluencyScore,
    cefrEstimate: result.cefrLevel,
    durationMinutes: 8,
    itemsCompleted: 5,
    grammarScore: result.grammarScore,
    naturalnessScore: result.naturalnessScore,
    clarityScore: result.clarityScore,
    topTakeaway: result.headline,
  };

  let nextVocab = state.vocabBank;
  for (const term of result.recommendedVocab) {
    nextVocab = addVocabItem(nextVocab, term, result.cefrLevel, 'Level Check');
  }

  return {
    ...state,
    cefrLevel: result.cefrLevel,
    lastLevelCheck: result,
    sessions: [session, ...state.sessions].slice(0, 100),
    vocabBank: nextVocab,
    memoryNotes: Array.from(new Set([...state.memoryNotes, ...result.blindSpots.slice(0, 2)])).slice(-12),
  };
}
