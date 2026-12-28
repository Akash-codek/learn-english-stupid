import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Mic, MicOff, RotateCcw, Send, Volume2 } from 'lucide-react';
import { sendCoachMessage } from '../lib/api';
import { speakText, stopSpeaking, useSpeechInput } from '../lib/speech';
import { computeDailyMinutesToday, computeStreak, getLocalDateKey } from '../lib/storage';
import type {
  ActiveView,
  AnswerFeedback,
  CEFRLevel,
  CoachMessage,
  FluencySession,
  UserState,
  VocabSuggestion,
} from '../types';
import { FeedbackPanel } from './FeedbackPanel';

interface CoachHomeViewProps {
  state: UserState;
  savedTerms: Set<string>;
  onNavigate: (view: ActiveView) => void;
  onCoachTurnComplete: (params: {
    userMessage: CoachMessage;
    coachMessage: CoachMessage;
    memoryNote: string;
    sessionDelta?: FluencySession;
  }) => void;
  onClearCoachChat: () => void;
  onSaveVocab: (term: VocabSuggestion, level: CEFRLevel, source: string) => void;
}

export function CoachHomeView({
  state,
  savedTerms,
  onNavigate,
  onCoachTurnComplete,
  onClearCoachChat,
  onSaveVocab,
}: CoachHomeViewProps) {
  const profile = state.profile!;
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [showMobileFeedback, setShowMobileFeedback] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const streak = computeStreak(state.sessions);
  const minutesToday = computeDailyMinutesToday(state.sessions);

  const greetingMessage = useMemo<CoachMessage>(
    () => ({
      id: 'greeting',
      role: 'coach',
      text: `Hey ${profile.name} — good to have you here. How's your day going as a ${profile.role}? Tell me one thing you worked on or thought about today, and we'll sharpen your English as we talk.`,
      timestamp: 'Now',
      suggestedReplies: [
        'I spent most of the morning debugging a tricky API issue.',
        'Pretty busy day — I have a big meeting coming up soon.',
      ],
    }),
    [profile.name, profile.role]
  );

  const displayMessages = state.coachChat.length > 0 ? state.coachChat : [greetingMessage];
  const lastCoachMsg = [...displayMessages].reverse().find((m) => m.role === 'coach');
  const latestFeedback: AnswerFeedback | null = useMemo(() => {
    const rev = [...state.coachChat].reverse().find((m) => m.role === 'user' && m.feedback);
    return rev?.feedback ?? null;
  }, [state.coachChat]);

  const handleTranscript = useCallback((chunk: string) => {
    setInputText((prev) => (prev.trim() ? `${prev.trim()} ${chunk}` : chunk));
  }, []);

  const speech = useSpeechInput(handleTranscript);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [displayMessages.length, sending]);

  const sendMessage = async (textOverride?: string) => {
    const text = (textOverride ?? inputText).trim();
    if (!text || sending) return;
    speech.stop();
    stopSpeaking();
    setError(null);

    const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const userMsg: CoachMessage = {
      id: `cu-${Date.now()}`,
      role: 'user',
      text,
      timestamp,
    };

    const targetVocab = state.vocabBank
      .filter((v) => !v.mastered)
      .slice(0, 6)
      .map((v) => v.term);

    setInputText('');
    setSending(true);
    try {
      const historyForApi = state.coachChat.length > 0 ? state.coachChat : [greetingMessage];
      const res = await sendCoachMessage({
        profile: { ...profile, cefrLevel: state.cefrLevel },
        history: historyForApi,
        userMessage: text,
        recentWeaknesses: state.memoryNotes,
        targetVocab,
      });

      const coachedUserMsg: CoachMessage = { ...userMsg, feedback: res.turnFeedback };
      const coachMsg: CoachMessage = {
        id: `cc-${Date.now()}`,
        role: 'coach',
        text: res.coachReply,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        suggestedReplies: res.suggestedReplies,
      };

      const userTurnCount = state.coachChat.filter((m) => m.role === 'user').length + 1;
      const shouldLogSession = userTurnCount % 3 === 0;
      const sessionDelta: FluencySession | undefined = shouldLogSession
        ? {
            id: `chat-${Date.now()}`,
            date: getLocalDateKey(),
            isoDate: new Date().toISOString(),
            type: 'roleplay',
            title: `1-on-1 Chat with ${profile.coachName}`,
            score: res.turnFeedback.overallScore,
            cefrEstimate: res.turnFeedback.cefrEstimate,
            durationMinutes: 5,
            itemsCompleted: 3,
            grammarScore: res.turnFeedback.grammarScore,
            naturalnessScore: res.turnFeedback.naturalnessScore,
            clarityScore: res.turnFeedback.clarityScore,
            topTakeaway: res.turnFeedback.coachTip,
          }
        : undefined;

      onCoachTurnComplete({
        userMessage: coachedUserMsg,
        coachMessage: coachMsg,
        memoryNote: res.memoryNote,
        sessionDelta,
      });

      if (autoSpeak) {
        speakText(res.coachReply, undefined, profile.accent);
      }
    } catch (err) {
      setInputText(text);
      setError(err instanceof Error ? err.message : 'Could not reach your coach right now.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-5 sm:px-6 lg:px-10 lg:py-7 space-y-5">
      {/* Quiet Personal Context Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E7EB] pb-4">
        <div>
          <h1 className="font-display text-xl font-semibold text-[#0F172A] sm:text-2xl">
            {profile.name} &amp; {profile.coachName}
          </h1>
          <p className="mt-0.5 text-xs text-[#64748B]">
            {state.cefrLevel ? `Level ${state.cefrLevel}` : 'Level unrated'} · {minutesToday}/{profile.dailyGoalMinutes} min today · {streak} {streak === 1 ? 'day' : 'days'} streak
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('rapid-fire')}
            className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#0F172A] hover:border-[#0F52BA] hover:text-[#0F52BA] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Rapid Fire (10–20 Qs)
          </button>
          <button
            type="button"
            onClick={() => onNavigate('scenarios')}
            className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#0F172A] hover:border-[#0F52BA] hover:text-[#0F52BA] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Roleplays
          </button>
          {!state.cefrLevel && (
            <button
              type="button"
              onClick={() => onNavigate('level-check')}
              className="rounded-lg bg-[#EFF6FF] px-3 py-1.5 text-xs font-medium text-[#0F52BA] hover:bg-[#DBEAFE] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Check Level
            </button>
          )}
        </div>
      </div>

      {/* Main 1-on-1 Two-Zone Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Conversation Column */}
        <section className="flex flex-col rounded-2xl border border-[#E5E7EB] bg-white lg:col-span-7">
          <div className="flex items-center justify-between border-b border-[#E5E7EB] px-5 py-3">
            <p className="text-xs font-medium text-[#475569]">
              Private 1-on-1 session · Voice {profile.accent}
            </p>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-1.5 text-xs text-[#475569] cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoSpeak}
                  onChange={(e) => setAutoSpeak(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#0F52BA]"
                />
                Auto-speak
              </label>
              {state.coachChat.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    stopSpeaking();
                    onClearCoachChat();
                  }}
                  className="inline-flex items-center gap-1 text-xs text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  Fresh talk
                </button>
              )}
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5 min-h-[340px] max-h-[54vh] lg:max-h-[520px]">
            {displayMessages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div className="flex items-center gap-2 text-[11px] text-[#64748B]">
                  <span>{msg.role === 'coach' ? profile.coachName : profile.name}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{msg.timestamp}</span>
                  {msg.role === 'coach' && (
                    <button
                      type="button"
                      aria-label="Play coach reply"
                      onClick={() => speakText(msg.text, undefined, profile.accent)}
                      className="ml-1 text-[#0F52BA] hover:text-[#0A3D8F] cursor-pointer"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <div
                  className={`mt-1.5 max-w-[88%] rounded-2xl px-4 py-3 text-[15px] leading-relaxed ${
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
                {profile.coachName} is listening and preparing feedback…
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Mobile inline feedback toggle */}
          {latestFeedback && (
            <div className="border-t border-[#E5E7EB] px-5 py-2.5 lg:hidden">
              <button
                type="button"
                onClick={() => setShowMobileFeedback((v) => !v)}
                className="flex w-full items-center justify-between text-xs font-medium text-[#0F52BA] cursor-pointer"
              >
                <span>
                  {showMobileFeedback ? 'Hide' : 'View'} feedback on your last message ({latestFeedback.overallScore}/100)
                </span>
                <span>{showMobileFeedback ? '−' : '+'}</span>
              </button>
              {showMobileFeedback && (
                <div className="mt-4 pb-2">
                  <FeedbackPanel
                    feedback={latestFeedback}
                    savedTerms={savedTerms}
                    onSaveVocab={onSaveVocab}
                    sourceLabel={`1-on-1 with ${profile.coachName}`}
                  />
                </div>
              )}
            </div>
          )}

          {/* Quick reply nudges */}
          {lastCoachMsg?.suggestedReplies && lastCoachMsg.suggestedReplies.length > 0 && !sending && (
            <div className="flex flex-wrap gap-2 border-t border-[#E5E7EB] px-5 py-3">
              {lastCoachMsg.suggestedReplies.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => sendMessage(suggestion)}
                  className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-3 py-1.5 text-left text-xs text-[#334155] hover:border-[#0F52BA] hover:text-[#0F52BA] cursor-pointer"
                >
                  “{suggestion}”
                </button>
              ))}
            </div>
          )}

          {/* Composer */}
          <div className="border-t border-[#E5E7EB] p-4 space-y-2">
            {error && <p className="text-xs text-[#B91C1C]">{error}</p>}
            {speech.interimText && <p className="text-xs italic text-[#0F52BA]">Hearing: {speech.interimText}</p>}
            {speech.error && <p className="text-xs text-[#B45309]">{speech.error}</p>}

            <div className="flex items-end gap-2">
              <button
                type="button"
                onClick={speech.toggle}
                aria-label={speech.isListening ? 'Stop microphone' : 'Speak to coach'}
                className={`inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                  speech.isListening
                    ? 'border-[#DC2626] bg-[#FEF2F2] text-[#DC2626]'
                    : 'border-[#CBD5E1] bg-white text-[#334155] hover:border-[#0F52BA] hover:text-[#0F52BA]'
                }`}
              >
                {speech.isListening ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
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
                placeholder={`Speak or reply to ${profile.coachName}…`}
                className="flex-1 resize-none rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] px-3.5 py-2.5 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0F52BA] focus:bg-white"
              />
              <button
                type="button"
                disabled={!inputText.trim() || sending}
                onClick={() => sendMessage()}
                className="inline-flex h-12 items-center gap-1.5 rounded-xl bg-[#0F52BA] px-4 text-sm font-medium text-white hover:bg-[#0A3D8F] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Send className="h-4 w-4" />
                <span className="hidden sm:inline">Send</span>
              </button>
            </div>
          </div>
        </section>

        {/* Desktop Coaching & Memory Side Deck */}
        <aside className="hidden space-y-6 lg:col-span-5 lg:block">
          <div className="rounded-2xl border border-[#E5E7EB] bg-white p-6">
            {latestFeedback ? (
              <FeedbackPanel
                feedback={latestFeedback}
                savedTerms={savedTerms}
                onSaveVocab={onSaveVocab}
                sourceLabel={`1-on-1 with ${profile.coachName}`}
              />
            ) : (
              <div className="space-y-5 py-6">
                <h2 className="font-display text-lg font-semibold text-[#0F172A]">
                  What {profile.coachName} remembers about you
                </h2>
                <div className="space-y-2 text-sm text-[#475569]">
                  <p><span className="font-medium text-[#0F172A]">Role:</span> {profile.role}</p>
                  <p><span className="font-medium text-[#0F172A]">Goal:</span> {profile.goal}</p>
                  {profile.nativeLanguage && (
                    <p><span className="font-medium text-[#0F172A]">Native language:</span> {profile.nativeLanguage}</p>
                  )}
                </div>

                {state.memoryNotes.length > 0 && (
                  <div className="border-t border-[#E5E7EB] pt-4">
                    <p className="text-xs font-medium text-[#64748B]">Personal focus notes</p>
                    <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-[#334155]">
                      {state.memoryNotes.slice(-4).map((note, idx) => (
                        <li key={idx}>• {note}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <p className="border-t border-[#E5E7EB] pt-4 text-xs leading-relaxed text-[#64748B]">
                  Send a message to see a native rewrite, phrasing fixes, and IT vocabulary tailored directly to what you just said.
                </p>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
