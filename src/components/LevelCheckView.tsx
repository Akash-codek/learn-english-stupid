import { useCallback, useState } from 'react';
import { ArrowLeft, ArrowRight, Loader2, Mic, MicOff, RotateCcw, Volume2 } from 'lucide-react';
import { LEVEL_CHECK_PROMPTS } from '../data/scenarios';
import { evaluateLevelCheck } from '../lib/api';
import { speakText, stopSpeaking, useSpeechInput } from '../lib/speech';
import type { ActiveView, LevelCheckResult } from '../types';

interface LevelCheckViewProps {
  lastResult: LevelCheckResult | null;
  onComplete: (result: LevelCheckResult) => void;
  onNavigate: (view: ActiveView) => void;
}

const CEFR_LABELS: Record<string, string> = {
  A2: 'Elementary Workplace',
  B1: 'Intermediate Conversational',
  B2: 'Upper-Intermediate Professional',
  C1: 'Advanced Technical Fluency',
  C2: 'Near-Native Mastery',
};

export function LevelCheckView({ lastResult, onComplete, onNavigate }: LevelCheckViewProps) {
  const [mode, setMode] = useState<'overview' | 'running' | 'evaluating'>(
    lastResult ? 'overview' : 'overview'
  );
  const [promptIndex, setPromptIndex] = useState(0);
  const [answers, setAnswers] = useState<string[]>(() => LEVEL_CHECK_PROMPTS.map(() => ''));
  const [error, setError] = useState<string | null>(null);

  const handleTranscript = useCallback(
    (chunk: string) => {
      setAnswers((prev) => {
        const next = [...prev];
        const curr = next[promptIndex] ?? '';
        next[promptIndex] = curr.trim() ? `${curr.trim()} ${chunk}` : chunk;
        return next;
      });
    },
    [promptIndex]
  );

  const speech = useSpeechInput(handleTranscript);
  const currentPrompt = LEVEL_CHECK_PROMPTS[promptIndex];
  const currentAnswer = answers[promptIndex] ?? '';

  const startTest = () => {
    setAnswers(LEVEL_CHECK_PROMPTS.map(() => ''));
    setPromptIndex(0);
    setError(null);
    setMode('running');
  };

  const handleSubmitAll = async () => {
    speech.stop();
    stopSpeaking();
    setError(null);
    const payload = LEVEL_CHECK_PROMPTS.map((p, i) => ({ ...p, answer: (answers[i] ?? '').trim() })).filter(
      (r) => r.answer.length > 0
    );
    if (payload.length < 3) {
      setError('Please answer at least 3 prompts so your CEFR score is accurate.');
      return;
    }

    setMode('evaluating');
    try {
      const result = await evaluateLevelCheck(payload);
      onComplete(result);
      setMode('overview');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to calculate your level right now.');
      setMode('running');
    }
  };

  if (mode === 'evaluating') {
    return (
      <div className="mx-auto flex min-h-[60vh] max-w-[600px] flex-col items-center justify-center px-6 text-center">
        <Loader2 className="h-7 w-7 animate-spin text-[#0F52BA]" />
        <h2 className="mt-4 font-display text-2xl font-semibold text-[#0F172A]">
          Calculating your CEFR speaking level
        </h2>
        <p className="mt-2 text-sm text-[#64748B]">
          Evaluating grammar accuracy, technical phrasing, clarity, and naturalness across your responses…
        </p>
      </div>
    );
  }

  if (mode === 'running' && currentPrompt) {
    const isLast = promptIndex === LEVEL_CHECK_PROMPTS.length - 1;
    const pct = Math.round(((promptIndex + 1) / LEVEL_CHECK_PROMPTS.length) * 100);

    return (
      <div className="mx-auto max-w-[820px] px-6 py-10 lg:px-10">
        <div className="flex items-center justify-between gap-4">
          <p className="text-sm font-medium text-[#0F52BA]">
            {currentPrompt.stage} · Prompt {promptIndex + 1} of {LEVEL_CHECK_PROMPTS.length}
          </p>
          <button
            type="button"
            onClick={() => {
              speech.stop();
              stopSpeaking();
              setMode('overview');
            }}
            className="text-xs font-medium text-[#64748B] hover:text-[#0F172A] cursor-pointer"
          >
            Cancel
          </button>
        </div>

        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[#E5E7EB]">
          <div className="h-full rounded-full bg-[#0F52BA] transition-all duration-300" style={{ width: `${pct}%` }} />
        </div>

        <div className="mt-8 rounded-xl border border-[#E5E7EB] bg-white p-6 sm:p-8">
          <div className="flex items-start justify-between gap-4">
            <h1 className="font-display text-2xl font-semibold leading-snug text-[#0F172A]">
              {currentPrompt.question}
            </h1>
            <button
              type="button"
              aria-label="Read prompt aloud"
              onClick={() => speakText(currentPrompt.question)}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#E5E7EB] text-[#334155] hover:border-[#0F52BA] hover:text-[#0F52BA] cursor-pointer"
            >
              <Volume2 className="h-4 w-4" />
            </button>
          </div>
          <p className="mt-2 text-xs text-[#64748B]">{currentPrompt.guidance}</p>

          <textarea
            rows={5}
            value={currentAnswer}
            onChange={(e) => {
              const val = e.target.value;
              setAnswers((prev) => {
                const next = [...prev];
                next[promptIndex] = val;
                return next;
              });
            }}
            placeholder="Speak with your microphone or type 2–4 natural sentences…"
            className="mt-6 w-full resize-none rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] p-4 text-base leading-relaxed text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0F52BA] focus:bg-white"
          />

          {speech.interimText && <p className="mt-2 text-xs italic text-[#0F52BA]">Hearing: {speech.interimText}</p>}
          {speech.error && <p className="mt-2 text-xs text-[#B45309]">{speech.error}</p>}
          {error && (
            <div className="mt-4 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]">
              {error}
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={speech.toggle}
                className={`inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  speech.isListening
                    ? 'border-[#DC2626] bg-[#FEF2F2] text-[#DC2626]'
                    : 'border-[#CBD5E1] bg-white text-[#0F172A] hover:border-[#0F52BA] hover:text-[#0F52BA]'
                }`}
              >
                {speech.isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                {speech.isListening ? 'Stop Mic' : 'Speak'}
              </button>
              {promptIndex > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    speech.stop();
                    setPromptIndex((i) => i - 1);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-medium text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Back
                </button>
              )}
            </div>

            {isLast ? (
              <button
                type="button"
                onClick={handleSubmitAll}
                className="inline-flex items-center gap-2 rounded-lg bg-[#0F52BA] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#0A3D8F] whitespace-nowrap shrink-0 cursor-pointer"
              >
                Calculate My Level
                <ArrowRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                disabled={!currentAnswer.trim()}
                onClick={() => {
                  speech.stop();
                  stopSpeaking();
                  setPromptIndex((i) => i + 1);
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-[#0F52BA] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#0A3D8F] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Next Prompt
                <ArrowRight className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Overview or Latest Result View
  return (
    <div className="mx-auto max-w-[1040px] px-6 py-10 lg:px-10 lg:py-12 space-y-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-[#0F52BA]">CEFR Fluency Assessment</p>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-[#0F172A] sm:text-4xl">
            {lastResult ? `Current level: ${lastResult.cefrLevel}` : 'Measure your current English level.'}
          </h1>
          <p className="mt-2 max-w-[60ch] text-base text-[#475569]">
            {lastResult
              ? `${CEFR_LABELS[lastResult.cefrLevel] ?? ''} · Assessed ${new Date(lastResult.assessedAt).toLocaleDateString()}`
              : 'Answer five realistic workplace prompts to calibrate your CEFR level (A2–C2), spot blind spots, and generate a personalized 7-day improvement plan.'}
          </p>
        </div>

        <button
          type="button"
          onClick={startTest}
          className="inline-flex items-center gap-2 rounded-lg bg-[#0F52BA] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#0A3D8F] whitespace-nowrap shrink-0 cursor-pointer"
        >
          {lastResult ? <RotateCcw className="h-4 w-4" /> : null}
          {lastResult ? 'Retake Assessment' : 'Start 5-Prompt Check'}
        </button>
      </div>

      {lastResult ? (
        <div className="space-y-8">
          <div className="rounded-xl border border-[#E5E7EB] bg-white p-6 sm:p-8">
            <div className="grid grid-cols-1 gap-8 md:grid-cols-12">
              <div className="md:col-span-4 md:border-r md:border-[#E5E7EB] md:pr-6">
                <p className="text-xs font-medium text-[#64748B]">Overall fluency score</p>
                <p className="mt-2 font-display text-5xl font-semibold tabular-nums text-[#0F172A]">
                  {lastResult.fluencyScore}
                  <span className="ml-1.5 text-lg font-normal text-[#64748B]">/ 100</span>
                </p>
                <p className="mt-3 text-sm leading-relaxed text-[#334155]">{lastResult.headline}</p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:col-span-8">
                {[
                  { label: 'Grammar & syntax', value: lastResult.grammarScore },
                  { label: 'Vocabulary range', value: lastResult.vocabularyScore },
                  { label: 'Technical precision', value: lastResult.technicalPrecisionScore },
                  { label: 'Native naturalness', value: lastResult.naturalnessScore },
                  { label: 'Clarity & structure', value: lastResult.clarityScore },
                ].map((metric) => (
                  <div key={metric.label}>
                    <div className="flex items-baseline justify-between text-xs">
                      <span className="text-[#475569]">{metric.label}</span>
                      <span className="font-mono font-medium tabular-nums text-[#0F172A]">{metric.value}</span>
                    </div>
                    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#E5E7EB]">
                      <div
                        className="h-full rounded-full bg-[#0F52BA]"
                        style={{ width: `${metric.value}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <div className="rounded-xl border border-[#E5E7EB] bg-white p-6">
              <h2 className="font-display text-lg font-semibold text-[#047857]">Strengths</h2>
              <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-[#334155]">
                {lastResult.strengths.map((s, i) => (
                  <li key={i}>• {s}</li>
                ))}
              </ul>
            </div>

            <div className="rounded-xl border border-[#E5E7EB] bg-white p-6">
              <h2 className="font-display text-lg font-semibold text-[#B45309]">Priority blind spots</h2>
              <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-[#334155]">
                {lastResult.blindSpots.map((b, i) => (
                  <li key={i}>• {b}</li>
                ))}
              </ul>
            </div>
          </div>

          {/* 7-Day Roadmap */}
          <div className="rounded-xl border border-[#E5E7EB] bg-white p-6 sm:p-8">
            <h2 className="font-display text-xl font-semibold text-[#0F172A]">Your 7-day fluency plan</h2>
            <p className="mt-1 text-xs text-[#64748B]">Daily 10–15 minute routines calibrated for {lastResult.cefrLevel}</p>
            <div className="mt-6 divide-y divide-[#E5E7EB]">
              {lastResult.sevenDayPlan.map((item) => (
                <div key={item.day} className="flex flex-wrap items-center justify-between gap-4 py-4">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[#0F52BA]">
                      Day {item.day} · {item.durationMinutes} min · {item.exerciseType}
                    </p>
                    <p className="mt-0.5 text-sm font-semibold text-[#0F172A]">{item.title}</p>
                    <p className="mt-0.5 text-xs text-[#475569]">{item.focus}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onNavigate(
                        item.exerciseType === 'roleplay'
                          ? 'scenarios'
                          : item.exerciseType === 'vocabulary'
                          ? 'vocabulary'
                          : 'rapid-fire'
                      )
                    }
                    className="rounded-lg border border-[#CBD5E1] px-3.5 py-1.5 text-xs font-medium text-[#0F172A] hover:border-[#0F52BA] hover:text-[#0F52BA] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Open
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-[#E5E7EB] bg-white p-6 sm:p-8">
          <h2 className="font-display text-lg font-semibold text-[#0F172A]">What the check measures</h2>
          <div className="mt-5 grid grid-cols-1 gap-6 sm:grid-cols-3">
            {[
              {
                num: '01',
                title: 'Real workplace prompts',
                desc: 'Five short scenarios spanning introductions, technical analogies, trade-offs, and calm disagreement.',
              },
              {
                num: '02',
                title: 'Calibrated CEFR band',
                desc: 'Scored across grammar, vocabulary range, technical precision, clarity, and native naturalness.',
              },
              {
                num: '03',
                title: 'Daily improvement plan',
                desc: 'Builds a tailored 7-day roadmap and auto-tunes Rapid Fire and Roleplay difficulty to match you.',
              },
            ].map((item) => (
              <div key={item.num}>
                <p className="font-mono text-xs text-[#0F52BA]">{item.num}</p>
                <p className="mt-1.5 text-sm font-semibold text-[#0F172A]">{item.title}</p>
                <p className="mt-1 text-xs leading-relaxed text-[#475569]">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
