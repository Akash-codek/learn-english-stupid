import { useCallback, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, BookmarkCheck, Loader2, Mic, MicOff, Plus, Send, Volume2 } from 'lucide-react';
import { ROLEPLAY_SCENARIOS } from '../data/scenarios';
import { finalizeRoleplaySummary, sendRoleplayTurn } from '../lib/api';
import { speakText, stopSpeaking, useSpeechInput } from '../lib/speech';
import { getLocalDateKey } from '../lib/storage';
import type {
  AnswerFeedback,
  CEFRLevel,
  FluencySession,
  RoleplayMessage,
  RoleplayScenario,
  RoleplaySummaryResponse,
  VocabSuggestion,
} from '../types';
import { FeedbackPanel } from './FeedbackPanel';

interface ScenariosViewProps {
  currentLevel: CEFRLevel | null;
  savedTerms: Set<string>;
  onSaveVocab: (term: VocabSuggestion, level: CEFRLevel, source: string) => void;
  onSessionComplete: (session: FluencySession) => void;
}

const FILTER_CATEGORIES = ['All', 'Workplace Sync', 'Architecture', 'Incident Response', 'Career & Hiring', 'Leadership', 'Everyday Fluency'];

export function ScenariosView({
  currentLevel,
  savedTerms,
  onSaveVocab,
  onSessionComplete,
}: ScenariosViewProps) {
  const effectiveLevel: CEFRLevel = currentLevel ?? 'B2';
  const [filter, setFilter] = useState<string>('All');
  const [activeScenario, setActiveScenario] = useState<RoleplayScenario | null>(null);
  const [customModalOpen, setCustomModalOpen] = useState<boolean>(false);
  const [customTitle, setCustomTitle] = useState('');
  const [customPartner, setCustomPartner] = useState('Alex Morgan, Tech Lead');
  const [customGoal, setCustomGoal] = useState('');

  const [messages, setMessages] = useState<RoleplayMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [latestFeedback, setLatestFeedback] = useState<AnswerFeedback | null>(null);
  const [quickHint, setQuickHint] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [summarizing, setSummarizing] = useState(false);
  const [summary, setSummary] = useState<RoleplaySummaryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sessionStartRef = useRef<number>(Date.now());
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  const handleTranscript = useCallback((chunk: string) => {
    setInputText((prev) => (prev.trim() ? `${prev.trim()} ${chunk}` : chunk));
  }, []);

  const speech = useSpeechInput(handleTranscript);

  const startScenario = (scenario: RoleplayScenario) => {
    stopSpeaking();
    setActiveScenario(scenario);
    setSummary(null);
    setLatestFeedback(null);
    setQuickHint(`Try using one of these naturally: ${scenario.keyVocabFocus.slice(0, 2).join(', ')}.`);
    setError(null);
    setInputText('');
    sessionStartRef.current = Date.now();
    const opening: RoleplayMessage = {
      id: `m-0`,
      role: 'partner',
      text: scenario.openingLine,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    setMessages([opening]);
    speakText(scenario.openingLine);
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
      openingLine: `Hey, thanks for making time to discuss "${customTitle.trim()}". How would you like to kick this off?`,
      keyVocabFocus: ['clarify', 'trade-off', 'align on next steps'],
      isCustom: true,
    };
    setCustomModalOpen(false);
    setCustomTitle('');
    setCustomGoal('');
    startScenario(scenario);
  };

  const sendMessage = async () => {
    if (!activeScenario || !inputText.trim() || sending) return;
    speech.stop();
    stopSpeaking();
    setError(null);
    const userText = inputText.trim();
    const userMsg: RoleplayMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: userText,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInputText('');
    setSending(true);

    try {
      const res = await sendRoleplayTurn({
        scenario: activeScenario,
        history: nextHistory,
        userMessage: userText,
        level: effectiveLevel,
      });

      const partnerMsg: RoleplayMessage = {
        id: `p-${Date.now()}`,
        role: 'partner',
        text: res.partnerReply,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      setMessages((prev) =>
        prev.map((m) => (m.id === userMsg.id ? { ...m, feedback: res.turnFeedback } : m)).concat(partnerMsg)
      );
      setLatestFeedback(res.turnFeedback);
      setQuickHint(res.quickHint);
      speakText(res.partnerReply);
      window.setTimeout(() => {
        transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send reply. Try again.');
    } finally {
      setSending(false);
    }
  };

  const finishRoleplay = async () => {
    if (!activeScenario || summarizing) return;
    speech.stop();
    stopSpeaking();
    const userTurns = messages.filter((m) => m.role === 'user').length;
    if (userTurns === 0) {
      setActiveScenario(null);
      return;
    }
    setSummarizing(true);
    setError(null);
    try {
      const result = await finalizeRoleplaySummary({
        scenarioTitle: activeScenario.title,
        history: messages,
        level: effectiveLevel,
      });
      setSummary(result);
      const durationMinutes = Math.max(2, Math.round((Date.now() - sessionStartRef.current) / 60000));
      onSessionComplete({
        id: `rp-${Date.now()}`,
        date: getLocalDateKey(),
        isoDate: new Date().toISOString(),
        type: 'roleplay',
        title: `Roleplay · ${activeScenario.title}`,
        score: result.overallScore,
        cefrEstimate: result.cefrEstimate,
        durationMinutes,
        itemsCompleted: userTurns,
        grammarScore: result.grammarAvg,
        naturalnessScore: result.naturalnessAvg,
        clarityScore: result.clarityAvg,
        topTakeaway: result.focusAreas[0] || result.summary,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate session report.');
    } finally {
      setSummarizing(false);
    }
  };

  // Summary screen after finishing a roleplay
  if (activeScenario && summary) {
    return (
      <div className="mx-auto max-w-[920px] px-6 py-10 lg:px-10 space-y-8">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E5E7EB] pb-6">
          <div>
            <p className="text-sm font-medium text-[#047857]">Roleplay scorecard</p>
            <h1 className="mt-1 font-display text-3xl font-semibold text-[#0F172A]">{activeScenario.title}</h1>
            <p className="mt-1 text-sm text-[#64748B]">with {activeScenario.partnerName} · {summary.cefrEstimate} band</p>
          </div>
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
                        {v.term} <span className="font-mono text-xs font-normal text-[#64748B]">{v.pronunciation}</span>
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

  // Active Roleplay Conversation Room
  if (activeScenario) {
    return (
      <div className="mx-auto max-w-[1280px] px-6 py-8 lg:px-10">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5E7EB] pb-5">
          <div>
            <button
              type="button"
              onClick={() => {
                speech.stop();
                stopSpeaking();
                setActiveScenario(null);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#64748B] hover:text-[#0F172A] cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Scenarios
            </button>
            <h1 className="mt-1 font-display text-2xl font-semibold text-[#0F172A]">{activeScenario.title}</h1>
            <p className="mt-0.5 text-xs text-[#64748B]">
              Partner: {activeScenario.partnerName}, {activeScenario.partnerRole} · {activeScenario.difficulty} level
            </p>
          </div>

          <button
            type="button"
            disabled={summarizing}
            onClick={finishRoleplay}
            className="inline-flex items-center gap-2 rounded-lg border border-[#CBD5E1] bg-white px-4 py-2 text-sm font-medium text-[#0F172A] hover:border-[#0F52BA] hover:text-[#0F52BA] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            {summarizing ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            End &amp; Score Session
          </button>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* Conversation Stage */}
          <div className="flex flex-col rounded-xl border border-[#E5E7EB] bg-white lg:col-span-7">
            <div className="border-b border-[#E5E7EB] px-6 py-4 text-xs text-[#475569]">
              <span className="font-semibold text-[#0F172A]">Goal:</span> {activeScenario.objective}
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto px-6 py-6 max-h-[520px] min-h-[340px]">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div className="flex items-center gap-2 text-[11px] text-[#64748B]">
                    <span>{msg.role === 'partner' ? activeScenario.partnerName : 'You'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{msg.timestamp}</span>
                    {msg.role === 'partner' && (
                      <button
                        type="button"
                        aria-label="Replay message"
                        onClick={() => speakText(msg.text)}
                        className="ml-1 text-[#0F52BA] hover:text-[#0A3D8F] cursor-pointer"
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <div
                    className={`mt-1.5 max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-[#0F52BA] text-white'
                        : 'bg-[#F1F5F9] text-[#0F172A]'
                    }`}
                  >
                    {msg.text}
                  </div>
                </div>
              ))}
              {sending && (
                <div className="flex items-center gap-2 text-xs text-[#64748B]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0F52BA]" />
                  {activeScenario.partnerName} is replying and scoring your phrasing…
                </div>
              )}
              <div ref={transcriptEndRef} />
            </div>

            {/* Reply Composer */}
            <div className="border-t border-[#E5E7EB] p-4 space-y-3">
              {quickHint && (
                <p className="text-xs text-[#475569]">
                  <span className="font-medium text-[#0F52BA]">Idea:</span> {quickHint}
                </p>
              )}
              {error && <p className="text-xs text-[#B91C1C]">{error}</p>}
              {speech.interimText && <p className="text-xs italic text-[#0F52BA]">Hearing: {speech.interimText}</p>}
              {speech.error && <p className="text-xs text-[#B45309]">{speech.error}</p>}

              <div className="flex items-end gap-2">
                <button
                  type="button"
                  onClick={speech.toggle}
                  aria-label={speech.isListening ? 'Stop voice input' : 'Start voice input'}
                  className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                    speech.isListening
                      ? 'border-[#DC2626] bg-[#FEF2F2] text-[#DC2626]'
                      : 'border-[#CBD5E1] bg-white text-[#334155] hover:border-[#0F52BA] hover:text-[#0F52BA]'
                  }`}
                >
                  {speech.isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                </button>
                <textarea
                  rows={2}
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void sendMessage();
                    }
                  }}
                  placeholder={`Reply to ${activeScenario.partnerName}…`}
                  className="flex-1 resize-none rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3.5 py-2.5 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0F52BA] focus:bg-white"
                />
                <button
                  type="button"
                  disabled={!inputText.trim() || sending}
                  onClick={sendMessage}
                  className="inline-flex h-11 items-center gap-1.5 rounded-lg bg-[#0F52BA] px-4 text-sm font-medium text-white hover:bg-[#0A3D8F] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Send className="h-4 w-4" />
                  Send
                </button>
              </div>
            </div>
          </div>

          {/* Live Feedback Side Deck */}
          <aside className="lg:col-span-5">
            <div className="rounded-xl border border-[#E5E7EB] bg-white p-6">
              {latestFeedback ? (
                <FeedbackPanel
                  feedback={latestFeedback}
                  savedTerms={savedTerms}
                  onSaveVocab={onSaveVocab}
                  sourceLabel={activeScenario.title}
                />
              ) : (
                <div className="py-10 text-center">
                  <p className="font-display text-lg font-semibold text-[#0F172A]">Live coaching deck</p>
                  <p className="mx-auto mt-2 max-w-[34ch] text-sm leading-relaxed text-[#64748B]">
                    Send your first reply to receive instant feedback on naturalness, grammar, and stronger IT engineering phrasing.
                  </p>
                  <div className="mt-6 border-t border-[#E5E7EB] pt-5 text-left">
                    <p className="text-xs font-medium text-[#64748B]">Target vocabulary for this scene</p>
                    <p className="mt-1.5 text-sm text-[#0F172A]">{activeScenario.keyVocabFocus.join(' · ')}</p>
                  </div>
                </div>
              )}
            </div>
          </aside>
        </div>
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
          <p className="text-sm font-medium text-[#0F52BA]">Interactive Roleplay Studio</p>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-[#0F172A] sm:text-4xl">
            Practice real conversations before they happen.
          </h1>
          <p className="mt-2 max-w-[60ch] text-base text-[#475569]">
            Speak with realistic native engineering partners while receiving turn-by-turn phrasing upgrades on the side.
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
              <p className="mt-4 text-xs text-[#64748B]">
                With {scenario.partnerName}
              </p>
              <button
                type="button"
                onClick={() => startScenario(scenario)}
                className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-4 py-2 text-sm font-medium text-[#0F172A] transition-colors hover:border-[#0F52BA] hover:bg-[#EFF6FF] hover:text-[#0F52BA] whitespace-nowrap shrink-0 cursor-pointer"
              >
                Start Roleplay
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </article>
        ))}
      </div>

      {/* Custom Scenario Modal */}
      {customModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 p-4">
          <div className="w-full max-w-md rounded-xl border border-[#E5E7EB] bg-white p-6 shadow-xl">
            <h2 className="font-display text-xl font-semibold text-[#0F172A]">Create a custom roleplay</h2>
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
                  placeholder="What do you want to achieve calmly and clearly in this conversation?"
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
                  Launch Scene
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
