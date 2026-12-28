import { useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  BookmarkCheck,
  Loader2,
  Phone,
  RotateCcw,
} from 'lucide-react';
import { fetchRapidFireQuestions, fetchRapidFireSummaryPlan } from '../lib/api';
import { stopSpeaking } from '../lib/speech';
import { getLocalDateKey } from '../lib/storage';
import type {
  AccentCode,
  ActiveView,
  AnswerFeedback,
  CEFRLevel,
  FluencySession,
  RapidFireQuestion,
  RapidFireSummaryPlan,
  RapidFireTopic,
  RapidFireTurnRecord,
  StageEvent,
  VocabSuggestion,
} from '../types';
import { RapidFireCallView } from './RapidFireCallView';

interface RapidFireViewProps {
  currentLevel: CEFRLevel | null;
  accent: AccentCode;
  recentWeaknesses: string[];
  targetVocab: string[];
  savedTerms: Set<string>;
  onSaveVocab: (term: VocabSuggestion, level: CEFRLevel, source: string) => void;
  onSessionComplete: (session: FluencySession) => void;
  onAddMemoryNote: (note: string) => void;
  onNavigate: (view: ActiveView) => void;
}

const QUESTION_COUNTS = [10, 15, 20] as const;
const TOPICS: RapidFireTopic[] = [
  'Mixed IT & Everyday',
  'System Design',
  'Behavioral & Leadership',
  'Daily Standup',
  'Debugging & Incidents',
];
const PACE_OPTIONS = [
  { label: 'Relaxed', seconds: 0, desc: 'No countdown' },
  { label: '25s Sprint', seconds: 25, desc: 'Interview pace' },
  { label: '15s Lightning', seconds: 15, desc: 'Instant reflex' },
] as const;

type AdaptiveRecord = RapidFireTurnRecord & { stage: number; level: CEFRLevel };

export function RapidFireView({
  currentLevel,
  accent,
  recentWeaknesses,
  targetVocab,
  savedTerms,
  onSaveVocab,
  onSessionComplete,
  onAddMemoryNote,
  onNavigate,
}: RapidFireViewProps) {
  const effectiveLevel: CEFRLevel = currentLevel ?? 'B2';
  const [stage, setStage] = useState<'setup' | 'loading' | 'call' | 'calculating' | 'summary'>('setup');
  const [questionCount, setQuestionCount] = useState<number>(10);
  const [topic, setTopic] = useState<RapidFireTopic>('Mixed IT & Everyday');
  const [paceSeconds, setPaceSeconds] = useState<number>(25);

  const [initialQuestion, setInitialQuestion] = useState<RapidFireQuestion | null>(null);
  const [records, setRecords] = useState<AdaptiveRecord[]>([]);
  const [stageHistory, setStageHistory] = useState<StageEvent[]>([]);
  const [startLevel, setStartLevel] = useState<CEFRLevel>(effectiveLevel);
  const [endLevel, setEndLevel] = useState<CEFRLevel>(effectiveLevel);
  const [summaryPlan, setSummaryPlan] = useState<RapidFireSummaryPlan | null>(null);
  const [error, setError] = useState<string | null>(null);

  const startCallDrill = async () => {
    stopSpeaking();
    setError(null);
    setStage('loading');
    try {
      const qs = await fetchRapidFireQuestions(10, topic, effectiveLevel);
      if (!qs.length) {
        throw new Error('Could not start rapid-fire call. Please try again.');
      }
      setInitialQuestion(qs[0]);
      setRecords([]);
      setStageHistory([]);
      setSummaryPlan(null);
      setStartLevel(effectiveLevel);
      setEndLevel(effectiveLevel);
      setStage('call');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start rapid-fire call.');
      setStage('setup');
    }
  };

  const handleCallFinish = async (result: {
    records: AdaptiveRecord[];
    stageHistory: StageEvent[];
    startLevel: CEFRLevel;
    endLevel: CEFRLevel;
    durationMinutes: number;
  }) => {
    setRecords(result.records);
    setStageHistory(result.stageHistory);
    setStartLevel(result.startLevel);
    setEndLevel(result.endLevel);

    const scored = result.records.filter(
      (r): r is AdaptiveRecord & { feedback: AnswerFeedback } => !r.skipped && r.feedback !== null
    );
    if (scored.length === 0) {
      setStage('summary');
      return;
    }

    const avg = (fn: (f: AnswerFeedback) => number) =>
      Math.round(scored.reduce((acc, r) => acc + fn(r.feedback), 0) / scored.length);

    const overall = avg((f) => f.overallScore);
    const grammar = avg((f) => f.grammarScore);
    const naturalness = avg((f) => f.naturalnessScore);
    const clarity = avg((f) => f.clarityScore);
    const conciseness = avg((f) => f.concisenessScore);
    const band: CEFRLevel =
      overall >= 88 ? 'C2' : overall >= 78 ? 'C1' : overall >= 65 ? 'B2' : overall >= 50 ? 'B1' : 'A2';

    const fillerCounts = new Map<string, number>();
    for (const r of scored) {
      for (const w of r.feedback.fillerWords) {
        const key = w.toLowerCase();
        fillerCounts.set(key, (fillerCounts.get(key) ?? 0) + 1);
      }
    }
    const topFillers = Array.from(fillerCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([w]) => w);

    onSessionComplete({
      id: `rf-${Date.now()}`,
      date: getLocalDateKey(),
      isoDate: new Date().toISOString(),
      type: 'rapid-fire',
      title: `Adaptive Rapid Fire Call · ${topic} (${result.startLevel}→${result.endLevel})`,
      score: overall,
      cefrEstimate: band,
      durationMinutes: result.durationMinutes,
      itemsCompleted: scored.length,
      grammarScore: grammar,
      naturalnessScore: naturalness,
      clarityScore: clarity,
      topTakeaway: scored[scored.length - 1]?.feedback.coachTip || 'Completed adaptive rapid-fire voice call.',
    });

    setStage('calculating');
    try {
      const plan = await fetchRapidFireSummaryPlan({
        topic,
        startLevel: result.startLevel,
        endLevel: result.endLevel,
        overallScore: overall,
        grammarAvg: grammar,
        naturalnessAvg: naturalness,
        clarityAvg: clarity,
        concisenessAvg: conciseness,
        topFillers,
        turns: scored.map((r) => ({
          question: r.question.question,
          answer: r.answer,
          score: r.feedback.overallScore,
          stage: r.stage,
          tip: r.feedback.coachTip,
        })),
      });
      setSummaryPlan(plan);
      if (plan.memoryNote) {
        onAddMemoryNote(plan.memoryNote);
      }
    } catch {
      // Summary stats still render even if next-step generation hiccups
    } finally {
      setStage('summary');
    }
  };

  const summaryStats = useMemo(() => {
    const scored = records.filter(
      (r): r is AdaptiveRecord & { feedback: AnswerFeedback } => !r.skipped && r.feedback !== null
    );
    if (scored.length === 0) return null;
    const avg = (fn: (f: AnswerFeedback) => number) =>
      Math.round(scored.reduce((acc, r) => acc + fn(r.feedback), 0) / scored.length);

    const allVocabMap = new Map<string, VocabSuggestion>();
    for (const r of scored) {
      for (const v of r.feedback.vocabSuggestions) {
        allVocabMap.set(v.term.toLowerCase(), v);
      }
    }

    const fillerCounts = new Map<string, number>();
    for (const r of scored) {
      for (const w of r.feedback.fillerWords) {
        const key = w.toLowerCase();
        fillerCounts.set(key, (fillerCounts.get(key) ?? 0) + 1);
      }
    }
    const topFillers = Array.from(fillerCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);

    const overall = avg((f) => f.overallScore);
    const band: CEFRLevel =
      overall >= 88 ? 'C2' : overall >= 78 ? 'C1' : overall >= 65 ? 'B2' : overall >= 50 ? 'B1' : 'A2';

    return {
      answeredCount: scored.length,
      skippedCount: records.filter((r) => r.skipped).length,
      overall,
      grammar: avg((f) => f.grammarScore),
      naturalness: avg((f) => f.naturalnessScore),
      clarity: avg((f) => f.clarityScore),
      conciseness: avg((f) => f.concisenessScore),
      band,
      vocab: Array.from(allVocabMap.values()),
      topFillers,
      avgWords: Math.round(
        scored.reduce((acc, r) => acc + r.answer.split(/\s+/).filter(Boolean).length, 0) / scored.length
      ),
    };
  }, [records]);

  const handleNextStepClick = (targetType: 'rapid-fire' | 'scenarios' | 'vocabulary' | 'coach') => {
    if (targetType === 'rapid-fire') {
      setStage('setup');
      return;
    }
    onNavigate(targetType);
  };

  if (stage === 'call' && initialQuestion) {
    return (
      <RapidFireCallView
        topic={topic}
        totalQuestions={questionCount}
        startLevel={startLevel}
        paceSeconds={paceSeconds}
        accent={accent}
        initialQuestion={initialQuestion}
        recentWeaknesses={recentWeaknesses}
        targetVocab={targetVocab}
        onFinish={handleCallFinish}
      />
    );
  }

  if (stage === 'loading' || stage === 'calculating') {
    return (
      <div className="mx-auto flex min-h-[60vh] max-w-[600px] flex-col items-center justify-center px-6 text-center">
        <Loader2 className="h-7 w-7 animate-spin text-[#0F52BA]" />
        <h2 className="mt-4 font-display text-xl font-semibold text-[#0F172A]">
          {stage === 'loading'
            ? 'Connecting your live rapid-fire call'
            : 'Calculating your adaptive next steps'}
        </h2>
        <p className="mt-2 text-sm text-[#64748B]">
          {stage === 'loading'
            ? `Calibrating ${topic} at CEFR ${effectiveLevel}…`
            : 'Analyzing your stage shifts, fillers, and phrasing gaps…'}
        </p>
      </div>
    );
  }

  if (stage === 'summary') {
    return (
      <div className="mx-auto max-w-[960px] px-6 py-10 lg:px-10 lg:py-12 space-y-8">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E5E7EB] pb-6">
          <div>
            <p className="text-sm font-medium text-[#047857]">Adaptive call complete</p>
            <h1 className="mt-1 font-display text-3xl font-semibold text-[#0F172A]">{topic}</h1>
            <p className="mt-1 text-sm text-[#64748B]">
              Level journey: <span className="font-mono font-medium text-[#0F172A]">{startLevel} → {endLevel}</span>
              {summaryStats ? ` · ${summaryStats.answeredCount} answered · ${summaryStats.skippedCount} skipped` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setStage('setup')}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0F52BA] px-4 py-2 text-sm font-medium text-white hover:bg-[#0A3D8F] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" />
            New Rapid Fire Call
          </button>
        </div>

        {summaryStats ? (
          <>
            <div className="grid grid-cols-2 gap-6 sm:grid-cols-4 border-b border-[#E5E7EB] pb-8">
              <div>
                <p className="text-xs text-[#64748B]">Overall score</p>
                <p className="mt-1 font-display text-3xl font-semibold tabular-nums text-[#0F172A]">
                  {summaryStats.overall}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#64748B]">Ended at level</p>
                <p className="mt-1 font-display text-3xl font-semibold text-[#0F52BA]">{endLevel}</p>
              </div>
              <div>
                <p className="text-xs text-[#64748B]">Grammar / Natural</p>
                <p className="mt-1 font-mono text-2xl font-medium tabular-nums text-[#0F172A]">
                  {summaryStats.grammar} / {summaryStats.naturalness}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#64748B]">Clarity / Words</p>
                <p className="mt-1 font-mono text-2xl font-medium tabular-nums text-[#0F172A]">
                  {summaryStats.clarity} / {summaryStats.avgWords}
                </p>
              </div>
            </div>

            {stageHistory.length > 0 && (
              <div className="rounded-xl border border-[#E5E7EB] bg-white p-6">
                <h2 className="font-display text-base font-semibold text-[#0F172A]">Ongoing stage progression</h2>
                <div className="mt-4 divide-y divide-[#E5E7EB]">
                  {stageHistory.map((ev, idx) => (
                    <div key={idx} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                      <div>
                        <span className="font-medium text-[#0F172A]">
                          Stage {ev.stage}: {ev.stageTitle}
                        </span>
                        <span className="ml-2 text-xs text-[#64748B]">{ev.reason}</span>
                      </div>
                      <span className="font-mono text-xs font-medium text-[#0F52BA]">
                        Q{ev.turnNumber} · {ev.level}
                        {ev.change === 'up' ? ' ↑' : ev.change === 'down' ? ' ↓' : ''}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {summaryPlan && (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div className="rounded-xl border border-[#E5E7EB] bg-white p-6 space-y-3">
                  <p className="text-xs font-medium text-[#0F52BA]">Top lever: {summaryPlan.focusSkill}</p>
                  <h2 className="font-display text-lg font-semibold text-[#0F172A]">What to add next</h2>
                  <p className="text-sm text-[#475569]">{summaryPlan.headline}</p>
                  <ul className="space-y-2 pt-2 text-sm text-[#0F172A]">
                    {summaryPlan.whatToAdd.map((item, idx) => (
                      <li key={idx}>• {item}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl border border-[#E5E7EB] bg-white p-6 space-y-3">
                  <h2 className="font-display text-lg font-semibold text-[#0F172A]">
                    Calculated next steps (target {summaryPlan.nextLevel})
                  </h2>
                  <div className="divide-y divide-[#E5E7EB]">
                    {summaryPlan.nextSteps.map((step, idx) => (
                      <div key={idx} className="flex items-start justify-between gap-4 py-3">
                        <div>
                          <p className="text-sm font-semibold text-[#0F172A]">{step.title}</p>
                          <p className="mt-0.5 text-xs text-[#475569]">{step.reason}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleNextStepClick(step.targetType)}
                          className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[#0F52BA] hover:text-[#0A3D8F] cursor-pointer"
                        >
                          Go
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {summaryStats.topFillers.length > 0 && (
              <div className="rounded-xl border border-[#E5E7EB] bg-white p-6">
                <h2 className="font-display text-base font-semibold text-[#0F172A]">Filler words to trim</h2>
                <p className="mt-2 text-sm text-[#475569]">
                  {summaryStats.topFillers.map(([word, count]) => `${word} (${count}×)`).join(' · ')}
                </p>
              </div>
            )}

            {summaryStats.vocab.length > 0 && (
              <div className="rounded-xl border border-[#E5E7EB] bg-white p-6">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5E7EB] pb-4">
                  <div>
                    <h2 className="font-display text-lg font-semibold text-[#0F172A]">
                      IT vocabulary collected ({summaryStats.vocab.length})
                    </h2>
                    <p className="text-xs text-[#64748B]">Save terms to reinforce them in future voice calls.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      for (const v of summaryStats.vocab) {
                        onSaveVocab(v, summaryStats.band, `Rapid Fire · ${topic}`);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F52BA] px-4 py-2 text-xs font-medium text-white hover:bg-[#0A3D8F] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <BookmarkCheck className="h-3.5 w-3.5" />
                    Save All Terms
                  </button>
                </div>
                <div className="mt-4 divide-y divide-[#E5E7EB]">
                  {summaryStats.vocab.map((v) => {
                    const saved = savedTerms.has(v.term.toLowerCase());
                    return (
                      <div key={v.term} className="flex items-start justify-between gap-4 py-3.5">
                        <div>
                          <p className="text-sm font-semibold text-[#0F172A]">
                            {v.term}{' '}
                            <span className="font-mono text-xs font-normal text-[#64748B]">{v.pronunciation}</span>
                          </p>
                          <p className="mt-0.5 text-xs text-[#475569]">{v.definition}</p>
                        </div>
                        <button
                          type="button"
                          disabled={saved}
                          onClick={() => onSaveVocab(v, summaryStats.band, `Rapid Fire · ${topic}`)}
                          className={`text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                            saved ? 'text-[#047857]' : 'text-[#0F52BA] hover:text-[#0A3D8F]'
                          }`}
                        >
                          {saved ? 'Saved' : 'Save'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        ) : (
          <p className="text-sm text-[#475569]">
            Answer at least one question aloud during the call to unlock your adaptive progression report and next steps.
          </p>
        )}
      </div>
    );
  }

  // Setup Screen
  return (
    <div className="mx-auto max-w-[960px] px-6 py-10 lg:px-10 lg:py-12">
      <div>
        <p className="text-sm font-medium text-[#0F52BA]">Live Adaptive Rapid Fire Call</p>
        <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-[#0F172A] sm:text-4xl">
          Think fast aloud as the call levels you up.
        </h1>
        <p className="mt-3 max-w-[60ch] text-base leading-relaxed text-[#475569]">
          Opens straight into a live voice call. Your coach asks questions aloud, automatically hears when you pause, shifts stages and CEFR level mid-call based on how you speak, and calculates exact next steps when you hang up.
        </p>
      </div>

      <div className="mt-10 rounded-xl border border-[#E5E7EB] bg-white p-6 sm:p-8 space-y-8">
        <div>
          <p className="text-sm font-semibold text-[#0F172A]">How many questions?</p>
          <div className="mt-3 inline-flex rounded-lg bg-[#F1F5F9] p-1">
            {QUESTION_COUNTS.map((cnt) => (
              <button
                key={cnt}
                type="button"
                onClick={() => setQuestionCount(cnt)}
                className={`rounded-md px-5 py-2 text-sm font-medium tabular-nums transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  questionCount === cnt
                    ? 'bg-white text-[#0F172A] shadow-sm'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {cnt} questions
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className="text-sm font-semibold text-[#0F172A]">Topic focus</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {TOPICS.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTopic(t)}
                className={`rounded-lg border px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  topic === t
                    ? 'border-[#0F52BA] bg-[#EFF6FF] text-[#0F52BA]'
                    : 'border-[#E5E7EB] bg-white text-[#334155] hover:border-[#94A3B8]'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className="text-sm font-semibold text-[#0F172A]">Response pace</p>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {PACE_OPTIONS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => setPaceSeconds(p.seconds)}
                className={`rounded-lg border p-4 text-left transition-colors cursor-pointer ${
                  paceSeconds === p.seconds
                    ? 'border-[#0F52BA] bg-[#EFF6FF]'
                    : 'border-[#E5E7EB] bg-white hover:border-[#94A3B8]'
                }`}
              >
                <p className="text-sm font-semibold text-[#0F172A]">{p.label}</p>
                <p className="mt-1 text-xs text-[#64748B]">{p.desc}</p>
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#E5E7EB] pt-6">
          <p className="text-xs text-[#64748B]">
            Starts at <span className="font-mono font-medium text-[#0F172A]">{effectiveLevel}</span> · Adapts across 4 live stages
          </p>
          <button
            type="button"
            onClick={startCallDrill}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0F52BA] px-6 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#0A3D8F] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Phone className="h-4 w-4" />
            Start Live Rapid Fire Call
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]">
            {error}
          </div>
        )}
      </div>
    </div>
  );
}
