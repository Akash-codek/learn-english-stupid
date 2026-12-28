import { useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  BookmarkCheck,
  Loader2,
  Phone,
  Plus,
} from 'lucide-react';
import { ROLEPLAY_SCENARIOS } from '../data/scenarios';
import { finalizeRoleplaySummary } from '../lib/api';
import { stopSpeaking } from '../lib/speech';
import { getLocalDateKey } from '../lib/storage';
import type {
  AccentCode,
  ActiveView,
  CEFRLevel,
  FluencySession,
  RoleplayMessage,
  RoleplayScenario,
  RoleplaySummaryResponse,
  StageEvent,
  VocabSuggestion,
} from '../types';
import { ScenarioCallView } from './ScenarioCallView';

interface ScenariosViewProps {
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

const FILTER_CATEGORIES = [
  'All',
  'Workplace Sync',
  'Architecture',
  'Incident Response',
  'Career & Hiring',
  'Leadership',
  'Everyday Fluency',
];

export function ScenariosView({
  currentLevel,
  accent,
  recentWeaknesses,
  targetVocab,
  savedTerms,
  onSaveVocab,
  onSessionComplete,
  onAddMemoryNote,
  onNavigate,
}: ScenariosViewProps) {
  const effectiveLevel: CEFRLevel = currentLevel ?? 'B2';
  const [filter, setFilter] = useState<string>('All');
  const [activeScenario, setActiveScenario] = useState<RoleplayScenario | null>(null);
  const [inCall, setInCall] = useState(false);
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [customTitle, setCustomTitle] = useState('');
  const [customPartner, setCustomPartner] = useState('Alex Morgan, Tech Lead');
  const [customGoal, setCustomGoal] = useState('');

  const [summarizing, setSummarizing] = useState(false);
  const [summary, setSummary] = useState<RoleplaySummaryResponse | null>(null);
  const [stageHistory, setStageHistory] = useState<StageEvent[]>([]);
  const [levelJourney, setLevelJourney] = useState<{ start: CEFRLevel; end: CEFRLevel }>({
    start: effectiveLevel,
    end: effectiveLevel,
  });
  const [error, setError] = useState<string | null>(null);

  const startScenario = (scenario: RoleplayScenario) => {
    stopSpeaking();
    setError(null);
    setSummary(null);
    setStageHistory([]);
    setActiveScenario(scenario);
    setLevelJourney({ start: effectiveLevel, end: effectiveLevel });
    setInCall(true);
  };

  const handleCreateCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customTitle.trim() || !customGoal.trim()) return;
    const [pName, pRole] = customPartner.split(',').map((s) => s.trim());
    const scenario: RoleplayScenario = {
      id: `custom-${Date.now()}`,
      title: customTitle.trim(),
      category: 'Custom',
      difficulty: effectiveLevel,
      partnerName: pName || 'Alex Morgan',
      partnerRole: pRole || 'Engineering Partner',
      setting: customGoal.trim(),
      objective: customGoal.trim(),
      openingLine: `Hey, thanks for hopping on a call to discuss "${customTitle.trim()}". How would you like to kick this off?`,
      keyVocabFocus: ['clarify', 'trade-off', 'align on next steps'],
      isCustom: true,
    };
    setCustomModalOpen(false);
    setCustomTitle('');
    setCustomGoal('');
    startScenario(scenario);
  };

  const handleCallFinish = async (result: {
    messages: RoleplayMessage[];
    stageHistory: StageEvent[];
    startLevel: CEFRLevel;
    endLevel: CEFRLevel;
    finalStage: number;
    durationMinutes: number;
  }) => {
    setInCall(false);
    setStageHistory(result.stageHistory);
    setLevelJourney({ start: result.startLevel, end: result.endLevel });

    const userTurns = result.messages.filter((m) => m.role === 'user').length;
    if (!activeScenario || userTurns === 0) {
      setActiveScenario(null);
      return;
    }

    setSummarizing(true);
    setError(null);
    try {
      const report = await finalizeRoleplaySummary({
        scenarioTitle: activeScenario.title,
        history: result.messages,
        level: result.endLevel,
        startLevel: result.startLevel,
        finalStage: result.finalStage,
      });
      setSummary(report);
      if (report.memoryNote) {
        onAddMemoryNote(report.memoryNote);
      }
      onSessionComplete({
        id: `rp-${Date.now()}`,
        date: getLocalDateKey(),
        isoDate: new Date().toISOString(),
        type: 'roleplay',
        title: `Roleplay Call · ${activeScenario.title} (${result.startLevel}→${result.endLevel})`,
        score: report.overallScore,
        cefrEstimate: report.cefrEstimate,
        durationMinutes: result.durationMinutes,
        itemsCompleted: userTurns,
        grammarScore: report.grammarAvg,
        naturalnessScore: report.naturalnessAvg,
        clarityScore: report.clarityAvg,
        topTakeaway: report.focusAreas[0] || report.summary,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate adaptive call report.');
    } finally {
      setSummarizing(false);
    }
  };

  if (activeScenario && inCall) {
    return (
      <ScenarioCallView
        scenario={activeScenario}
        startLevel={effectiveLevel}
        accent={accent}
        recentWeaknesses={recentWeaknesses}
        targetVocab={targetVocab}
        onFinish={handleCallFinish}
      />
    );
  }

  if (summarizing) {
    return (
      <div className="mx-auto flex min-h-[60vh] max-w-[600px] flex-col items-center justify-center px-6 text-center">
        <Loader2 className="h-7 w-7 animate-spin text-[#0F52BA]" />
        <h2 className="mt-4 font-display text-xl font-semibold text-[#0F172A]">
          Calculating your roleplay report &amp; next steps
        </h2>
        <p className="mt-2 text-sm text-[#64748B]">
          Reviewing how you handled each stage and adapting your upcoming recommendations…
        </p>
      </div>
    );
  }

  // Adaptive Summary Scorecard
  if (activeScenario && summary) {
    return (
      <div className="mx-auto max-w-[960px] px-6 py-10 lg:px-10 space-y-8">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E5E7EB] pb-6">
          <div>
            <p className="text-sm font-medium text-[#047857]">Adaptive roleplay call scorecard</p>
            <h1 className="mt-1 font-display text-3xl font-semibold text-[#0F172A]">{activeScenario.title}</h1>
            <p className="mt-1 text-sm text-[#64748B]">
              with {activeScenario.partnerName} · Level journey:{' '}
              <span className="font-mono font-medium text-[#0F172A]">
                {levelJourney.start} → {levelJourney.end}
              </span>
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => startScenario(activeScenario)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F52BA] px-4 py-2 text-sm font-medium text-white hover:bg-[#0A3D8F] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Phone className="h-4 w-4" />
              Call Again
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveScenario(null);
                setSummary(null);
              }}
              className="inline-flex items-center gap-2 rounded-lg border border-[#CBD5E1] bg-white px-4 py-2 text-sm font-medium text-[#0F172A] hover:border-[#0F52BA] hover:text-[#0F52BA] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
              All Scenarios
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-6 sm:grid-cols-4 border-b border-[#E5E7EB] pb-8">
          <div>
            <p className="text-xs text-[#64748B]">Overall</p>
            <p className="mt-1 font-display text-3xl font-semibold tabular-nums text-[#0F172A]">{summary.overallScore}</p>
          </div>
          <div>
            <p className="text-xs text-[#64748B]">Grammar</p>
            <p className="mt-1 font-mono text-2xl font-medium tabular-nums text-[#0F172A]">{summary.grammarAvg}</p>
          </div>
          <div>
            <p className="text-xs text-[#64748B]">Naturalness</p>
            <p className="mt-1 font-mono text-2xl font-medium tabular-nums text-[#0F172A]">{summary.naturalnessAvg}</p>
          </div>
          <div>
            <p className="text-xs text-[#64748B]">Clarity</p>
            <p className="mt-1 font-mono text-2xl font-medium tabular-nums text-[#0F172A]">{summary.clarityAvg}</p>
          </div>
        </div>

        <p className="text-base leading-relaxed text-[#334155]">{summary.summary}</p>

        {stageHistory.length > 0 && (
          <div className="rounded-xl border border-[#E5E7EB] bg-white p-6">
            <h2 className="font-display text-base font-semibold text-[#0F172A]">Stage progression during your call</h2>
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
                    Turn {ev.turnNumber} · {ev.level}
                    {ev.change === 'up' ? ' ↑' : ev.change === 'down' ? ' ↓' : ''}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
          <div className="rounded-xl border border-[#E5E7EB] bg-white p-6">
            <h2 className="font-display text-base font-semibold text-[#047857]">What you did well</h2>
            <ul className="mt-3 space-y-2 text-sm text-[#334155]">
              {summary.strengths.map((s, i) => (
                <li key={i}>• {s}</li>
              ))}
            </ul>
          </div>
          <div className="rounded-xl border border-[#E5E7EB] bg-white p-6">
            <h2 className="font-display text-base font-semibold text-[#B45309]">Focus next time</h2>
            <ul className="mt-3 space-y-2 text-sm text-[#334155]">
              {summary.focusAreas.map((f, i) => (
                <li key={i}>• {f}</li>
              ))}
            </ul>
          </div>
        </div>

        {(summary.whatToAdd.length > 0 || summary.nextSteps.length > 0) && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {summary.whatToAdd.length > 0 && (
              <div className="rounded-xl border border-[#E5E7EB] bg-white p-6">
                <h2 className="font-display text-base font-semibold text-[#0F172A]">What to add to your speaking</h2>
                <ul className="mt-3 space-y-2 text-sm text-[#334155]">
                  {summary.whatToAdd.map((item, i) => (
                    <li key={i}>• {item}</li>
                  ))}
                </ul>
              </div>
            )}

            {summary.nextSteps.length > 0 && (
              <div className="rounded-xl border border-[#E5E7EB] bg-white p-6">
                <h2 className="font-display text-base font-semibold text-[#0F172A]">
                  Calculated next steps (target {summary.recommendedNextLevel})
                </h2>
                <div className="mt-3 divide-y divide-[#E5E7EB]">
                  {summary.nextSteps.map((step, i) => (
                    <div key={i} className="flex items-start justify-between gap-4 py-3">
                      <div>
                        <p className="text-sm font-semibold text-[#0F172A]">{step.title}</p>
                        <p className="mt-0.5 text-xs text-[#475569]">{step.reason}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (step.targetType === 'scenarios') {
                            setActiveScenario(null);
                            setSummary(null);
                          } else {
                            onNavigate(step.targetType);
                          }
                        }}
                        className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[#0F52BA] hover:text-[#0A3D8F] cursor-pointer"
                      >
                        Go
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {summary.vocabSuggestions.length > 0 && (
          <div className="rounded-xl border border-[#E5E7EB] bg-white p-6">
            <div className="flex items-center justify-between gap-4 border-b border-[#E5E7EB] pb-4">
              <h2 className="font-display text-lg font-semibold text-[#0F172A]">Recommended vocabulary</h2>
              <button
                type="button"
                onClick={() => {
                  for (const v of summary.vocabSuggestions) {
                    onSaveVocab(v, summary.cefrEstimate, activeScenario.title);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F52BA] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#0A3D8F] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <BookmarkCheck className="h-3.5 w-3.5" />
                Save All
              </button>
            </div>
            <div className="mt-4 divide-y divide-[#E5E7EB]">
              {summary.vocabSuggestions.map((v) => {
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
                      onClick={() => onSaveVocab(v, summary.cefrEstimate, activeScenario.title)}
                      className={`text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                        saved ? 'text-[#047857]' : 'text-[#0F52BA]'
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
      </div>
    );
  }

  // Scenario Directory View
  const filtered =
    filter === 'All'
      ? ROLEPLAY_SCENARIOS
      : ROLEPLAY_SCENARIOS.filter((s) => s.category === filter);

  return (
    <div className="mx-auto max-w-[1280px] px-6 py-10 lg:px-10 lg:py-12 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-[#0F52BA]">Live Adaptive Roleplay Calls</p>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-[#0F172A] sm:text-4xl">
            Practice real conversations in call mode.
          </h1>
          <p className="mt-2 max-w-[60ch] text-base text-[#475569]">
            Every scenario opens as a live voice call. Your partner talks back, raises the stage and difficulty as you improve, and calculates concrete next steps when you hang up.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setCustomModalOpen(true)}
          className="inline-flex items-center gap-2 rounded-lg border border-[#CBD5E1] bg-white px-4 py-2 text-sm font-medium text-[#0F172A] hover:border-[#0F52BA] hover:text-[#0F52BA] whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          Custom Scenario
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]">
          {error}
        </div>
      )}

      {/* Category Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#F1F5F9] p-1 w-fit">
        {FILTER_CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setFilter(cat)}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              filter === cat
                ? 'bg-white text-[#0F172A] shadow-sm'
                : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Scenario Grid */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-4">
        {filtered.map((scenario) => (
          <article
            key={scenario.id}
            className="flex flex-col overflow-hidden rounded-xl border border-[#E5E7EB] bg-white transition-colors hover:border-[#94A3B8]"
          >
            {scenario.imagePath ? (
              <div className="aspect-[4/3] w-full overflow-hidden bg-[#E2E8F0]">
                <img
                  src={scenario.imagePath}
                  alt={scenario.title}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              </div>
            ) : (
              <div
                className="flex aspect-[4/3] w-full flex-col justify-between p-5 text-white"
                style={{ backgroundColor: scenario.accentTone || '#1E293B' }}
              >
                <p className="font-mono text-xs text-white/75">{scenario.difficulty} level</p>
                <p className="font-display text-xl font-semibold leading-snug">{scenario.category}</p>
              </div>
            )}

            <div className="flex flex-1 flex-col p-5">
              <p className="text-xs text-[#64748B]">
                {scenario.category} · {scenario.difficulty}
              </p>
              <h2 className="mt-1.5 font-display text-lg font-semibold leading-snug text-[#0F172A]">
                {scenario.title}
              </h2>
              <p className="mt-2 flex-1 text-xs leading-relaxed text-[#475569]">
                {scenario.objective}
              </p>
              <p className="mt-4 text-xs text-[#64748B]">With {scenario.partnerName}</p>
              <button
                type="button"
                onClick={() => startScenario(scenario)}
                className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F52BA] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#0A3D8F] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Phone className="h-3.5 w-3.5" />
                Start Roleplay Call
              </button>
            </div>
          </article>
        ))}
      </div>

      {/* Custom Scenario Modal */}
      {customModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 p-4">
          <div className="w-full max-w-md rounded-xl border border-[#E5E7EB] bg-white p-6 shadow-xl">
            <h2 className="font-display text-xl font-semibold text-[#0F172A]">Create a custom roleplay call</h2>
            <p className="mt-1 text-xs text-[#64748B]">Practice an upcoming meeting, client call, or interview.</p>

            <form onSubmit={handleCreateCustom} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#334155]">Scenario title</label>
                <input
                  required
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  placeholder="e.g. Explaining a database migration delay"
                  className="mt-1.5 w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2 text-sm text-[#0F172A] focus:border-[#0F52BA]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#334155]">Partner name and role</label>
                <input
                  value={customPartner}
                  onChange={(e) => setCustomPartner(e.target.value)}
                  placeholder="e.g. Sarah Chen, Director of Engineering"
                  className="mt-1.5 w-full rounded-lg border border-[#CBD5E1] px-3.5 py-2 text-sm text-[#0F172A] focus:border-[#0F52BA]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#334155]">Context &amp; your goal</label>
                <textarea
                  required
                  rows={3}
                  value={customGoal}
                  onChange={(e) => setCustomGoal(e.target.value)}
                  placeholder="What do you want to achieve calmly and clearly on this call?"
                  className="mt-1.5 w-full resize-none rounded-lg border border-[#CBD5E1] px-3.5 py-2 text-sm text-[#0F172A] focus:border-[#0F52BA]"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCustomModalOpen(false)}
                  className="rounded-lg px-4 py-2 text-sm font-medium text-[#475569] hover:text-[#0F172A] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#0F52BA] px-4 py-2 text-sm font-medium text-white hover:bg-[#0A3D8F] cursor-pointer"
                >
                  Launch Call
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
