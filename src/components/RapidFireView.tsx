import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, BookmarkCheck, Clock, Loader2, Mic, MicOff, RotateCcw, SkipForward, Volume2 } from 'lucide-react';
import { evaluateRapidFireAnswer, fetchRapidFireQuestions } from '../lib/api';
import { speakText, stopSpeaking, useSpeechInput } from '../lib/speech';
import { getLocalDateKey } from '../lib/storage';
import type {
  AnswerFeedback,
  CEFRLevel,
  FluencySession,
  RapidFireQuestion,
  RapidFireTopic,
  RapidFireTurnRecord,
  VocabSuggestion,
} from '../types';
import { FeedbackPanel } from './FeedbackPanel';

interface RapidFireViewProps {
  currentLevel: CEFRLevel | null;
  savedTerms: Set<string>;
  onSaveVocab: (term: VocabSuggestion, level: CEFRLevel, source: string) => void;
  onSessionComplete: (session: FluencySession) => void;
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

export function RapidFireView({
  currentLevel,
  savedTerms,
  onSaveVocab,
  onSessionComplete,
}: RapidFireViewProps) {
  const effectiveLevel: CEFRLevel = currentLevel ?? 'B2';
  const [stage, setStage] = useState<'setup' | 'loading' | 'active' | 'summary'>('setup');
  const [questionCount, setQuestionCount] = useState<number>(10);
  const [topic, setTopic] = useState<RapidFireTopic>('Mixed IT & Everyday');
  const [paceSeconds, setPaceSeconds] = useState<number>(25);
  const [autoSpeak, setAutoSpeak] = useState<boolean>(true);

  const [questions, setQuestions] = useState<RapidFireQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [answer, setAnswer] = useState<string>('');
  const [evaluating, setEvaluating] = useState<boolean>(false);
  const [currentFeedback, setCurrentFeedback] = useState<AnswerFeedback | null>(null);
  const [records, setRecords] = useState<RapidFireTurnRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(25);
  const [elapsedForQuestion, setElapsedForQuestion] = useState<number>(0);
  const sessionStartRef = useRef<number>(Date.now());
  const sessionSavedRef = useRef<boolean>(false);

  const handleTranscriptAppend = useCallback((chunk: string) => {
    setAnswer((prev) => (prev.trim() ? `${prev.trim()} ${chunk}` : chunk));
  }, []);

  const speech = useSpeechInput(handleTranscriptAppend);
  const activeQuestion = questions[currentIndex] ?? null;

  useEffect(() => {
    if (stage !== 'active' || currentFeedback || evaluating || !activeQuestion) return;
    if (autoSpeak) {
      speakText(activeQuestion.question);
    }
    return () => {
      stopSpeaking();
    };
  }, [stage, currentIndex, activeQuestion, autoSpeak, currentFeedback, evaluating]);

  useEffect(() => {
    if (stage !== 'active' || currentFeedback || evaluating) return;
    const interval = window.setInterval(() => {
      setElapsedForQuestion((prev) => prev + 1);
      if (paceSeconds > 0) {
        setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [stage, currentFeedback, evaluating, paceSeconds]);

  const startDrill = async () => {
    setError(null);
    setStage('loading');
    try {
      const qs = await fetchRapidFireQuestions(questionCount, topic, effectiveLevel);
      if (!qs.length) {
        throw new Error('Could not generate questions. Please try again.');
      }
      setQuestions(qs);
      setCurrentIndex(0);
      setRecords([]);
      setAnswer('');
      setCurrentFeedback(null);
      setSecondsLeft(paceSeconds);
      setElapsedForQuestion(0);
      sessionStartRef.current = Date.now();
      sessionSavedRef.current = false;
      setStage('active');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start rapid-fire drill.');
      setStage('setup');
    }
  };

  const submitAnswer = async () => {
    if (!activeQuestion || !answer.trim() || evaluating) return;
    speech.stop();
    stopSpeaking();
    setError(null);
    setEvaluating(true);
    try {
      const feedback = await evaluateRapidFireAnswer({
        question: activeQuestion.question,
        answer: answer.trim(),
        category: activeQuestion.category,
        level: effectiveLevel,
      });
      setCurrentFeedback(feedback);
      setRecords((prev) => [
        ...prev,
        {
          question: activeQuestion,
          answer: answer.trim(),
          skipped: false,
          elapsedSeconds: elapsedForQuestion,
          feedback,
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not evaluate your answer. Try again.');
    } finally {
      setEvaluating(false);
    }
  };

  const advance = (skipped = false) => {
    speech.stop();
    stopSpeaking();
    setError(null);

    let nextRecords = records;
    if (skipped && activeQuestion) {
      const skipRecord: RapidFireTurnRecord = {
        question: activeQuestion,
        answer: '',
        skipped: true,
        elapsedSeconds: elapsedForQuestion,
        feedback: null,
      };
      nextRecords = [...records, skipRecord];
      setRecords(nextRecords);
    }

    if (currentIndex + 1 >= questions.length) {
      finalizeSession(nextRecords);
      setStage('summary');
      return;
    }

    setCurrentIndex((prev) => prev + 1);
    setAnswer('');
    setCurrentFeedback(null);
    setSecondsLeft(paceSeconds);
    setElapsedForQuestion(0);
  };

  const finalizeSession = (allRecords: RapidFireTurnRecord[]) => {
    if (sessionSavedRef.current) return;
    const scored = allRecords.filter((r): r is RapidFireTurnRecord & { feedback: AnswerFeedback } => r.feedback !== null);
    if (scored.length === 0) return;

    sessionSavedRef.current = true;
    const avg = (fn: (f: AnswerFeedback) => number) =>
      Math.round(scored.reduce((acc, r) => acc + fn(r.feedback), 0) / scored.length);

    const overall = avg((f) => f.overallScore);
    const grammar = avg((f) => f.grammarScore);
    const naturalness = avg((f) => f.naturalnessScore);
    const clarity = avg((f) => f.clarityScore);
    const durationMinutes = Math.max(1, Math.round((Date.now() - sessionStartRef.current) / 60000));
    const band: CEFRLevel =
      overall >= 88 ? 'C2' : overall >= 78 ? 'C1' : overall >= 65 ? 'B2' : overall >= 50 ? 'B1' : 'A2';

    onSessionComplete({
      id: `rf-${Date.now()}`,
      date: getLocalDateKey(),
      isoDate: new Date().toISOString(),
      type: 'rapid-fire',
      title: `Rapid Fire · ${topic} (${scored.length}/${questions.length})`,
      score: overall,
      cefrEstimate: band,
      durationMinutes,
      itemsCompleted: scored.length,
      grammarScore: grammar,
      naturalnessScore: naturalness,
      clarityScore: clarity,
      topTakeaway: scored[scored.length - 1]?.feedback.coachTip || 'Completed rapid-fire speaking set.',
    });
  };

  const summaryStats = useMemo(() => {
    const scored = records.filter((r): r is RapidFireTurnRecord & { feedback: AnswerFeedback } => r.feedback !== null);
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

  const saveAllVocab = () => {
    if (!summaryStats) return;
    for (const v of summaryStats.vocab) {
      onSaveVocab(v, summaryStats.band, `Rapid Fire · ${topic}`);
    }
  };

  if (stage === 'setup') {
    return (
      <div className="mx-auto max-w-[960px] px-6 py-10 lg:px-10 lg:py-12">
        <div>
          <p className="text-sm font-medium text-[#0F52BA]">Rapid Fire Speaking Drill</p>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-[#0F172A] sm:text-4xl">
            Train fast, clear answers under pressure.
          </h1>
          <p className="mt-3 max-w-[60ch] text-base leading-relaxed text-[#475569]">
            Answer 10 to 20 back-to-back questions by voice or keyboard. After every answer, you get an instant native engineer rewrite, phrasing fixes, and upgraded IT vocabulary.
          </p>
        </div>

        <div className="mt-10 rounded-xl border border-[#E5E7EB] bg-white p-6 sm:p-8 space-y-8">
          {/* Question Count */}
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

          {/* Topic Focus */}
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

          {/* Pacing */}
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

          {/* Voice toggle & Level note */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#E5E7EB] pt-6">
            <label className="flex items-center gap-2.5 text-sm text-[#334155] cursor-pointer">
              <input
                type="checkbox"
                checked={autoSpeak}
                onChange={(e) => setAutoSpeak(e.target.checked)}
                className="h-4 w-4 rounded border-[#CBD5E1] accent-[#0F52BA]"
              />
              Read each question aloud automatically
            </label>
            <p className="text-xs text-[#64748B]">
              Calibrated for level <span className="font-mono font-medium text-[#0F172A]">{effectiveLevel}</span>
            </p>
          </div>

          {error && (
            <div className="rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={startDrill}
              className="inline-flex items-center gap-2 rounded-lg bg-[#0F52BA] px-6 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#0A3D8F] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Begin {questionCount}-Question Set
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (stage === 'loading') {
    return (
      <div className="mx-auto flex min-h-[60vh] max-w-[600px] flex-col items-center justify-center px-6 text-center">
        <Loader2 className="h-7 w-7 animate-spin text-[#0F52BA]" />
        <h2 className="mt-4 font-display text-xl font-semibold text-[#0F172A]">
          Preparing {questionCount} rapid-fire questions
        </h2>
        <p className="mt-2 text-sm text-[#64748B]">
          Tuning prompts for {topic} at CEFR {effectiveLevel}…
        </p>
      </div>
    );
  }

  if (stage === 'summary') {
    return (
      <div className="mx-auto max-w-[960px] px-6 py-10 lg:px-10 lg:py-12 space-y-8">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E5E7EB] pb-6">
          <div>
            <p className="text-sm font-medium text-[#047857]">Rapid Fire complete</p>
            <h1 className="mt-1 font-display text-3xl font-semibold text-[#0F172A]">{topic}</h1>
            <p className="mt-1 text-sm text-[#64748B]">
              {records.filter((r) => !r.skipped).length} answered · {records.filter((r) => r.skipped).length} skipped
            </p>
          </div>
          <button
            type="button"
            onClick={() => setStage('setup')}
            className="inline-flex items-center gap-2 rounded-lg border border-[#CBD5E1] bg-white px-4 py-2 text-sm font-medium text-[#0F172A] hover:border-[#0F52BA] hover:text-[#0F52BA] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" />
            New Drill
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
                <p className="text-xs text-[#64748B]">Drill CEFR band</p>
                <p className="mt-1 font-display text-3xl font-semibold text-[#0F52BA]">{summaryStats.band}</p>
              </div>
              <div>
                <p className="text-xs text-[#64748B]">Grammar / Clarity</p>
                <p className="mt-1 font-mono text-2xl font-medium tabular-nums text-[#0F172A]">
                  {summaryStats.grammar} / {summaryStats.clarity}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#64748B]">Avg words / answer</p>
                <p className="mt-1 font-mono text-2xl font-medium tabular-nums text-[#0F172A]">
                  {summaryStats.avgWords}
                </p>
              </div>
            </div>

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
                    <p className="text-xs text-[#64748B]">Save terms into your bank to practice in sentences later.</p>
                  </div>
                  <button
                    type="button"
                    onClick={saveAllVocab}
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
          <p className="text-sm text-[#475569]">You skipped every question in this set. Try answering even 1–2 sentences to generate fluency scores.</p>
        )}
      </div>
    );
  }

  // Active Rapid Fire Two-Zone Stage
  const progressPct = Math.round(((currentIndex + (currentFeedback ? 1 : 0)) / questions.length) * 100);
  const timerUrgent = paceSeconds > 0 && secondsLeft <= 5 && !currentFeedback;

  return (
    <div className="mx-auto max-w-[1280px] px-6 py-8 lg:px-10">
      {/* Progress strip */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 text-sm">
          <span className="font-semibold text-[#0F172A] tabular-nums">
            Question {currentIndex + 1} of {questions.length}
          </span>
          <span className="text-[#CBD5E1]" aria-hidden="true">·</span>
          <span className="text-[#64748B]">{activeQuestion?.category}</span>
        </div>

        <div className="flex items-center gap-4">
          {paceSeconds > 0 && (
            <span
              className={`inline-flex items-center gap-1.5 font-mono text-sm font-medium tabular-nums ${
                timerUrgent ? 'text-[#DC2626]' : 'text-[#334155]'
              }`}
            >
              <Clock className="h-4 w-4" />
              {secondsLeft === 0 ? 'Time up — wrap up' : `${secondsLeft}s`}
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              speech.stop();
              stopSpeaking();
              if (records.some((r) => r.feedback !== null)) {
                finalizeSession(records);
                setStage('summary');
              } else {
                setStage('setup');
              }
            }}
            className="text-xs font-medium text-[#64748B] hover:text-[#0F172A] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Finish Early
          </button>
        </div>
      </div>

      <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[#E5E7EB]">
        <div
          className="h-full rounded-full bg-[#0F52BA] transition-all duration-300"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Two-Zone Layout */}
      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Left Stage (7 cols) */}
        <div className="lg:col-span-7 space-y-6">
          <div className="rounded-xl border border-[#E5E7EB] bg-white p-6 sm:p-8">
            <div className="flex items-start justify-between gap-4">
              <h2 className="font-display text-2xl font-semibold leading-snug text-[#0F172A] sm:text-[26px]">
                {activeQuestion?.question}
              </h2>
              <button
                type="button"
                aria-label="Read question aloud"
                onClick={() => activeQuestion && speakText(activeQuestion.question)}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#E5E7EB] text-[#334155] hover:border-[#0F52BA] hover:text-[#0F52BA] cursor-pointer"
              >
                <Volume2 className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-3 text-xs text-[#64748B]">Coach cue: {activeQuestion?.targetHint}</p>

            <div className="mt-6">
              <label htmlFor="rf-answer" className="sr-only">
                Your spoken or typed answer
              </label>
              <textarea
                id="rf-answer"
                rows={5}
                value={answer}
                disabled={Boolean(currentFeedback) || evaluating}
                onChange={(e) => setAnswer(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !currentFeedback) {
                    void submitAnswer();
                  }
                }}
                placeholder="Click Speak to answer with your microphone, or type your response naturally as you would say it out loud…"
                className="w-full resize-none rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] p-4 text-base leading-relaxed text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0F52BA] focus:bg-white disabled:opacity-75"
              />
              {speech.interimText && (
                <p className="mt-2 text-xs italic text-[#0F52BA]">Hearing: {speech.interimText}</p>
              )}
              {speech.error && <p className="mt-2 text-xs text-[#B45309]">{speech.error}</p>}
            </div>

            {error && (
              <div className="mt-4 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]">
                {error}
              </div>
            )}

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={Boolean(currentFeedback) || evaluating}
                  onClick={speech.toggle}
                  className={`inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                    speech.isListening
                      ? 'border-[#DC2626] bg-[#FEF2F2] text-[#DC2626]'
                      : 'border-[#CBD5E1] bg-white text-[#0F172A] hover:border-[#0F52BA] hover:text-[#0F52BA]'
                  }`}
                >
                  {speech.isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                  {speech.isListening ? 'Stop Mic' : 'Speak'}
                </button>

                {!currentFeedback && (
                  <button
                    type="button"
                    disabled={evaluating}
                    onClick={() => advance(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-[#64748B] hover:text-[#0F172A] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <SkipForward className="h-4 w-4" />
                    Skip
                  </button>
                )}
              </div>

              {!currentFeedback ? (
                <button
                  type="button"
                  disabled={!answer.trim() || evaluating}
                  onClick={submitAnswer}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#0F52BA] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#0A3D8F] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {evaluating ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Analyzing…
                    </>
                  ) : (
                    'Submit Answer'
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => advance(false)}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#0F52BA] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#0A3D8F] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {currentIndex + 1 >= questions.length ? 'View Drill Report' : 'Next Question'}
                  <ArrowRight className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Right Coaching Deck (5 cols) */}
        <aside className="lg:col-span-5">
          <div className="rounded-xl border border-[#E5E7EB] bg-white p-6">
            {currentFeedback ? (
              <FeedbackPanel
                feedback={currentFeedback}
                savedTerms={savedTerms}
                onSaveVocab={onSaveVocab}
                sourceLabel={`Rapid Fire · ${topic}`}
              />
            ) : (
              <div className="py-12 text-center">
                <p className="font-display text-lg font-semibold text-[#0F172A]">Real-time feedback ready</p>
                <p className="mx-auto mt-2 max-w-[34ch] text-sm leading-relaxed text-[#64748B]">
                  Speak or type your answer and submit to see a native rewrite, phrasing fixes, and IT engineering word upgrades.
                </p>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
