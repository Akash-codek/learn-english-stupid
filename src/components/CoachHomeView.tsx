import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Phone, RotateCcw, Volume2 } from 'lucide-react';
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
import { LiveCallView } from './LiveCallView';
import { VoiceControl } from './VoiceControl';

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
  onLogSession: (session: FluencySession) => void;
  onSaveVocab: (term: VocabSuggestion, level: CEFRLevel, source: string) => void;
}

export function CoachHomeView({
  state,
  savedTerms,
  onNavigate,
  onCoachTurnComplete,
  onClearCoachChat,
  onLogSession,
  onSaveVocab,
}: CoachHomeViewProps) {
  const profile = state.profile!;
  const [spokenText, setSpokenText] = useState('');
  const [sending, setSending] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [handsFree, setHandsFree] = useState(false);
  const [inCall, setInCall] = useState(false);
  const [showMobileFeedback, setShowMobileFeedback] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const streak = computeStreak(state.sessions);
  const minutesToday = computeDailyMinutesToday(state.sessions);

  const greetingMessage = useMemo<CoachMessage>(
    () => ({
      id: 'greeting',
      role: 'coach',
      text: `Hey ${profile.name} — good to hear from you. How's your day going as a ${profile.role}? Tap the microphone and tell me one thing you worked on today, and we'll sharpen your English as we talk.`,
      timestamp: 'Now',
      suggestedReplies: [
        'I spent the morning debugging a tricky backend issue.',
        'Pretty busy day — I have a big meeting coming up.',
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
    setSpokenText((prev) => (prev.trim() ? `${prev.trim()} ${chunk}` : chunk));
  }, []);

  const speech = useSpeechInput(handleTranscript, profile.accent);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [displayMessages.length, sending]);

  const submitVoiceTurn = async () => {
    const trailing = speech.stop();
    const finalText = `${spokenText.trim()}${trailing.trim() ? ` ${trailing.trim()}` : ''}`.trim();
    if (!finalText || sending) return;

    stopSpeaking();
    setError(null);

    const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const userMsg: CoachMessage = {
      id: `cu-${Date.now()}`,
      role: 'user',
      text: finalText,
      timestamp,
    };

    const targetVocab = state.vocabBank
      .filter((v) => !v.mastered)
      .slice(0, 6)
      .map((v) => v.term);

    setSpokenText('');
    setSending(true);
    try {
      const historyForApi = state.coachChat.length > 0 ? state.coachChat : [greetingMessage];
      const res = await sendCoachMessage({
        profile: { ...profile, cefrLevel: state.cefrLevel },
        history: historyForApi,
        userMessage: finalText,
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
            title: `1-on-1 Voice Chat with ${profile.coachName}`,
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
        speakText(
          res.coachReply,
          handsFree ? () => speech.start() : undefined,
          profile.accent
        );
      } else if (handsFree) {
        speech.start();
      }
    } catch (err) {
      setSpokenText(finalText);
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
            Voice-only 1-on-1 · {state.cefrLevel ? `Level ${state.cefrLevel}` : 'Level unrated'} · {minutesToday}/{profile.dailyGoalMinutes} min today · {streak} {streak === 1 ? 'day' : 'days'} streak
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              speech.stop();
              stopSpeaking();
              setInCall(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F52BA] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#0A3D8F] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Phone className="h-3.5 w-3.5" />
            Call {profile.coachName}
          </button>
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

      {/* Main 1-on-1 Voice Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="flex flex-col rounded-2xl border border-[#E5E7EB] bg-white lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB] px-5 py-3">
            <p className="text-xs font-medium text-[#475569]">
              Full memory active ({state.coachChat.length} turns) · Voice {profile.accent}
            </p>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-1.5 text-xs text-[#475569] cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoSpeak}
                  onChange={(e) => setAutoSpeak(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#0F52BA]"
                />
                Speak replies
              </label>
              <label className="flex items-center gap-1.5 text-xs text-[#475569] cursor-pointer">
                <input
                  type="checkbox"
                  checked={handsFree}
                  onChange={(e) => setHandsFree(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#0F52BA]"
                />
                Auto-listen
              </label>
              {state.coachChat.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    speech.stop();
                    stopSpeaking();
                    setSpokenText('');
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

          {/* Conversation Transcript */}
          <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5 min-h-[290px] max-h-[48vh] lg:max-h-[460px]">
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
                      aria-label="Replay coach voice"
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
                {profile.coachName} is preparing a spoken reply and feedback…
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Mobile Feedback Toggle */}
          {latestFeedback && (
            <div className="border-t border-[#E5E7EB] px-5 py-2.5 lg:hidden">
              <button
                type="button"
                onClick={() => setShowMobileFeedback((v) => !v)}
                className="flex w-full items-center justify-between text-xs font-medium text-[#0F52BA] cursor-pointer"
              >
                <span>
                  {showMobileFeedback ? 'Hide' : 'View'} feedback on your last turn ({latestFeedback.overallScore}/100)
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

          {/* Read-aloud idea cues (no click-to-type bypass) */}
          {lastCoachMsg?.suggestedReplies && lastCoachMsg.suggestedReplies.length > 0 && !sending && (
            <div className="border-t border-[#E5E7EB] px-5 py-3 space-y-1.5">
              <p className="text-[11px] font-medium text-[#64748B]">Need an idea? Try saying aloud:</p>
              <div className="flex flex-col gap-1 sm:flex-row sm:flex-wrap sm:gap-x-4">
                {lastCoachMsg.suggestedReplies.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onClick={() => speakText(suggestion, undefined, profile.accent)}
                    className="inline-flex items-center gap-1.5 text-left text-xs text-[#334155] hover:text-[#0F52BA] cursor-pointer"
                  >
                    <Volume2 className="h-3 w-3 shrink-0 text-[#0F52BA]" />
                    “{suggestion}”
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Voice-Only Studio Control */}
          <div className="border-t border-[#E5E7EB] p-4 sm:p-5 space-y-2">
            {error && <p className="text-xs text-[#B91C1C]">{error}</p>}
            <VoiceControl
              transcript={spokenText}
              interimText={speech.interimText}
              isListening={speech.isListening}
              supported={speech.supported}
              busy={sending}
              busyLabel={`${profile.coachName} is replying…`}
              error={speech.error}
              idleLabel={`Talk to ${profile.coachName}`}
              submitLabel="Send Voice"
              onStart={speech.start}
              onStop={() => {
                const trailing = speech.stop();
                if (trailing) {
                  setSpokenText((prev) => (prev.trim() ? `${prev.trim()} ${trailing}` : trailing));
                }
              }}
              onClear={() => {
                speech.stop();
                setSpokenText('');
              }}
              onSubmit={submitVoiceTurn}
              compact
            />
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
                  Speak your first reply aloud to get instant spoken coaching, native rewrites, and IT vocabulary upgrades.
                </p>
              </div>
            )}
          </div>
        </aside>
      </div>

      {inCall && (
        <LiveCallView
          state={state}
          initialHistory={state.coachChat}
          onTurnComplete={(params) => onCoachTurnComplete(params)}
          onEndCall={(session) => {
            if (session) onLogSession(session);
            setInCall(false);
          }}
        />
      )}
    </div>
  );
}
