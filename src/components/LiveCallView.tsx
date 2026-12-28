import { useCallback, useEffect, useRef, useState } from 'react';
import { Captions, CaptionsOff, Mic, MicOff, PhoneOff, Send, Volume2 } from 'lucide-react';
import { sendCoachMessage } from '../lib/api';
import { getSmartSilenceMs, TurnAudioCapture } from '../lib/audioSession';
import { isSpeechRecognitionSupported, speakText, stopSpeaking } from '../lib/speech';
import { getLocalDateKey } from '../lib/storage';
import type { AnswerFeedback, CoachMessage, FluencyMetrics, FluencySession, UserState } from '../types';

interface LiveCallViewProps {
  state: UserState;
  initialHistory: CoachMessage[];
  onTurnComplete: (params: {
    userMessage: CoachMessage;
    coachMessage: CoachMessage;
    memoryNote: string;
  }) => void;
  onEndCall: (session?: FluencySession) => void;
}

type CallPhase = 'greeting' | 'listening' | 'thinking' | 'speaking' | 'muted' | 'error';

interface SpeechRecLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: {
    resultIndex: number;
    results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
  }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecCtor = new () => SpeechRecLike;

function getSpeechCtor(): SpeechRecCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecCtor;
    webkitSpeechRecognition?: SpeechRecCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function formatTimer(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function LiveCallView({ state, initialHistory, onTurnComplete, onEndCall }: LiveCallViewProps) {
  const profile = state.profile!;
  const [phase, setPhase] = useState<CallPhase>('greeting');
  const [seconds, setSeconds] = useState(0);
  const [muted, setMuted] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);
  const [coachCaption, setCoachCaption] = useState('');
  const [userCaption, setUserCaption] = useState('');
  const [quickRewrite, setQuickRewrite] = useState<string | null>(null);
  const [lastVoiceNote, setLastVoiceNote] = useState<string | null>(null);
  const [lastMetrics, setLastMetrics] = useState<FluencyMetrics | null>(null);
  const [lastVoiceHeard, setLastVoiceHeard] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [turnsCompleted, setTurnsCompleted] = useState(0);

  const callActiveRef = useRef(true);
  const mutedRef = useRef(false);
  const phaseRef = useRef<CallPhase>('greeting');
  const recRef = useRef<SpeechRecLike | null>(null);
  const captureRef = useRef<TurnAudioCapture>(new TurnAudioCapture());
  const silenceTimerRef = useRef<number | null>(null);
  const bufferFinalRef = useRef('');
  const bufferInterimRef = useRef('');
  const historyRef = useRef<CoachMessage[]>(initialHistory);
  const memoryRef = useRef<string[]>(state.memoryNotes);
  const scoresRef = useRef<AnswerFeedback[]>([]);
  const callStartedAtRef = useRef(Date.now());
  const processingRef = useRef(false);
  const speakTokenRef = useRef(0);

  const updatePhase = useCallback((p: CallPhase) => {
    phaseRef.current = p;
    setPhase(p);
  }, []);

  const clearSilenceTimer = useCallback(() => {
    if (silenceTimerRef.current !== null) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
  }, []);

  const stopMic = useCallback(() => {
    clearSilenceTimer();
    const rec = recRef.current;
    recRef.current = null;
    if (rec) {
      try {
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        rec.stop();
      } catch {
        // Ignore already stopped
      }
    }
  }, [clearSilenceTimer]);

  const sendUtteranceRef = useRef<(text: string) => void>(() => {});
  const startListeningRef = useRef<() => void>(() => {});

  const startListening = useCallback(() => {
    if (!callActiveRef.current || processingRef.current) return;
    if (mutedRef.current) {
      updatePhase('muted');
      return;
    }
    const Ctor = getSpeechCtor();
    if (!Ctor) {
      setErrorMsg('Live voice calls need Chrome, Edge, or Safari with microphone access.');
      updatePhase('error');
      return;
    }

    stopMic();
    bufferFinalRef.current = '';
    bufferInterimRef.current = '';
    setUserCaption('');
    setErrorMsg(null);

    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = profile.accent;

    // Start noise-suppressed audio + local WPM/pause capture in parallel
    void captureRef.current.start();

    rec.onresult = (event) => {
      if (!callActiveRef.current || mutedRef.current || processingRef.current) return;
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const text = res[0]?.transcript ?? '';
        if (res.isFinal) {
          bufferFinalRef.current = `${bufferFinalRef.current} ${text}`.trim();
        } else {
          interim += text;
        }
      }
      bufferInterimRef.current = interim.trim();
      const combined = `${bufferFinalRef.current} ${bufferInterimRef.current}`.trim();
      setUserCaption(combined);

      // Smart adaptive end-of-turn pause detection (waits longer on connectors like "because...")
      clearSilenceTimer();
      if (combined.length > 0) {
        const waitMs = getSmartSilenceMs(combined);
        silenceTimerRef.current = window.setTimeout(() => {
          const spoken = `${bufferFinalRef.current} ${bufferInterimRef.current}`.trim();
          if (spoken && callActiveRef.current && !processingRef.current) {
            stopMic();
            sendUtteranceRef.current(spoken);
          }
        }, waitMs);
      }
    };

    rec.onerror = (evt) => {
      if (!callActiveRef.current) return;
      if (evt.error === 'not-allowed' || evt.error === 'service-not-allowed') {
        setErrorMsg('Microphone permission is blocked. Allow mic access and restart the call.');
        updatePhase('error');
        return;
      }
      // Transient silence/no-speech errors simply restart listening on a call
      if (evt.error === 'no-speech' || evt.error === 'aborted') {
        return;
      }
    };

    rec.onend = () => {
      recRef.current = null;
      if (!callActiveRef.current || processingRef.current || mutedRef.current) return;
      if (phaseRef.current !== 'listening') return;
      const pending = `${bufferFinalRef.current} ${bufferInterimRef.current}`.trim();
      if (pending) {
        sendUtteranceRef.current(pending);
      } else {
        // Keep call ear open automatically
        window.setTimeout(() => {
          if (callActiveRef.current && !processingRef.current && !mutedRef.current && phaseRef.current === 'listening') {
            startListeningRef.current();
          }
        }, 250);
      }
    };

    recRef.current = rec;
    try {
      rec.start();
      updatePhase('listening');
    } catch {
      window.setTimeout(() => {
        if (callActiveRef.current && !mutedRef.current && !processingRef.current) {
          startListeningRef.current();
        }
      }, 400);
    }
  }, [clearSilenceTimer, profile.accent, stopMic, updatePhase]);

  startListeningRef.current = startListening;

  const speakCoachReply = useCallback(
    (text: string) => {
      if (!callActiveRef.current) return;
      const token = ++speakTokenRef.current;
      setCoachCaption(text);
      updatePhase('speaking');
      speakText(
        text,
        () => {
          if (!callActiveRef.current || speakTokenRef.current !== token) return;
          processingRef.current = false;
          startListeningRef.current();
        },
        profile.accent
      );
    },
    [profile.accent, updatePhase]
  );

  const sendUtterance = useCallback(
    async (spokenText: string) => {
      if (!callActiveRef.current || processingRef.current || !spokenText.trim()) return;
      processingRef.current = true;
      updatePhase('thinking');
      setUserCaption(spokenText);

      const captured = await captureRef.current.finish(spokenText);
      if (!callActiveRef.current) return;

      const userMsg: CoachMessage = {
        id: `cu-${Date.now()}`,
        role: 'user',
        text: spokenText,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      const targetVocab = state.vocabBank
        .filter((v) => !v.mastered)
        .slice(0, 6)
        .map((v) => v.term);

      try {
        const res = await sendCoachMessage({
          profile: { ...profile, cefrLevel: state.cefrLevel },
          history: historyRef.current,
          userMessage: spokenText,
          recentWeaknesses: memoryRef.current,
          targetVocab,
          mode: 'call',
          audioClip: captured.audioClip,
          fluencyMetrics: captured.fluencyMetrics,
        });

        if (!callActiveRef.current) return;

        const coachedUserMsg: CoachMessage = { ...userMsg, feedback: res.turnFeedback };
        const coachMsg: CoachMessage = {
          id: `cc-${Date.now()}`,
          role: 'coach',
          text: res.coachReply,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          suggestedReplies: res.suggestedReplies,
        };

        historyRef.current = [...historyRef.current, coachedUserMsg, coachMsg].slice(-60);
        if (res.memoryNote && !memoryRef.current.includes(res.memoryNote)) {
          memoryRef.current = [...memoryRef.current, res.memoryNote].slice(-12);
        }
        scoresRef.current = [...scoresRef.current, res.turnFeedback];
        setTurnsCompleted((n) => n + 1);
        setQuickRewrite(res.turnFeedback.nativeRewrite);
        setLastMetrics(res.turnFeedback.fluencyMetrics ?? captured.fluencyMetrics);
        setLastVoiceHeard(Boolean(res.turnFeedback.voiceAnalyzed));
        setLastVoiceNote(res.turnFeedback.pronunciationNote || res.turnFeedback.toneAndPaceNote || null);

        onTurnComplete({
          userMessage: coachedUserMsg,
          coachMessage: coachMsg,
          memoryNote: res.memoryNote,
        });

        speakCoachReply(res.coachReply);
      } catch (err) {
        processingRef.current = false;
        if (!callActiveRef.current) return;
        setErrorMsg(err instanceof Error ? err.message : 'Connection hiccup — keep speaking to try again.');
        window.setTimeout(() => {
          if (callActiveRef.current && !mutedRef.current) {
            startListeningRef.current();
          }
        }, 1200);
      }
    },
    [onTurnComplete, profile, speakCoachReply, state.cefrLevel, state.vocabBank, updatePhase]
  );

  sendUtteranceRef.current = sendUtterance;

  // Boot call timer + opening spoken greeting
  useEffect(() => {
    callActiveRef.current = true;
    callStartedAtRef.current = Date.now();
    const timer = window.setInterval(() => {
      setSeconds((s) => s + 1);
    }, 1000);

    if (!isSpeechRecognitionSupported()) {
      setErrorMsg('Live voice calls need Chrome, Edge, or Safari with microphone permission.');
      updatePhase('error');
      return () => {
        window.clearInterval(timer);
      };
    }

    const openingLine =
      historyRef.current.length > 0
        ? `Hey ${profile.name}, I'm on the line! Ready to pick up where we left off?`
        : `Hey ${profile.name}! Good to talk to you. Tell me how your day is going so far.`;

    speakCoachReply(openingLine);

    return () => {
      callActiveRef.current = false;
      speakTokenRef.current += 1;
      window.clearInterval(timer);
      stopMic();
      captureRef.current.dispose();
      stopSpeaking();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    mutedRef.current = next;
    if (next) {
      stopMic();
      captureRef.current.dispose();
      if (phase === 'listening') updatePhase('muted');
    } else if (phase !== 'speaking' && phase !== 'thinking') {
      startListening();
    }
  };

  const handleSendNow = () => {
    const spoken = `${bufferFinalRef.current} ${bufferInterimRef.current}`.trim();
    if (!spoken || processingRef.current) return;
    stopMic();
    sendUtteranceRef.current(spoken);
  };

  const handleInterrupt = () => {
    speakTokenRef.current += 1;
    stopSpeaking();
    processingRef.current = false;
    mutedRef.current = false;
    setMuted(false);
    startListening();
  };

  const handleHangUp = () => {
    callActiveRef.current = false;
    speakTokenRef.current += 1;
    stopMic();
    captureRef.current.dispose();
    stopSpeaking();

    const list = scoresRef.current;
    if (list.length === 0) {
      onEndCall();
      return;
    }

    const avg = (fn: (f: AnswerFeedback) => number) =>
      Math.round(list.reduce((acc, f) => acc + fn(f), 0) / list.length);
    const overall = avg((f) => f.overallScore);
    const durationMinutes = Math.max(1, Math.round((Date.now() - callStartedAtRef.current) / 60000));
    const band = overall >= 88 ? 'C2' : overall >= 78 ? 'C1' : overall >= 65 ? 'B2' : overall >= 50 ? 'B1' : 'A2';

    onEndCall({
      id: `call-${Date.now()}`,
      date: getLocalDateKey(),
      isoDate: new Date().toISOString(),
      type: 'roleplay',
      title: `Voice Call with ${profile.coachName} (${list.length} turns)`,
      score: overall,
      cefrEstimate: band,
      durationMinutes,
      itemsCompleted: list.length,
      grammarScore: avg((f) => f.grammarScore),
      naturalnessScore: avg((f) => f.naturalnessScore),
      clarityScore: avg((f) => f.clarityScore),
      topTakeaway: list[list.length - 1]?.coachTip || 'Completed live voice call.',
    });
  };

  const phaseLabel =
    phase === 'listening'
      ? 'Listening — just talk'
      : phase === 'thinking'
      ? `${profile.coachName} is thinking…`
      : phase === 'speaking'
      ? `${profile.coachName} is speaking`
      : phase === 'muted'
      ? 'Microphone muted'
      : phase === 'error'
      ? 'Microphone unavailable'
      : 'Connecting…';

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-between bg-[#0F172A] px-6 py-8 text-white">
      {/* Top Call Bar */}
      <div className="mx-auto flex w-full max-w-xl items-center justify-between">
        <div>
          <p className="text-xs text-white/60">Live voice call · {profile.accent}</p>
          <p className="mt-0.5 font-mono text-sm tabular-nums text-white/85">
            {formatTimer(seconds)} · {turnsCompleted} {turnsCompleted === 1 ? 'turn' : 'turns'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCaptions((v) => !v)}
          className="inline-flex h-10 items-center gap-1.5 rounded-full bg-white/10 px-4 text-xs font-medium text-white hover:bg-white/20 cursor-pointer"
        >
          {showCaptions ? <Captions className="h-4 w-4" /> : <CaptionsOff className="h-4 w-4" />}
          {showCaptions ? 'Captions On' : 'Captions Off'}
        </button>
      </div>

      {/* Center Avatar & Live State */}
      <div className="mx-auto flex w-full max-w-xl flex-col items-center text-center">
        <div
          className={`flex h-32 w-32 items-center justify-center rounded-full border-2 transition-transform duration-300 ${
            phase === 'speaking'
              ? 'scale-105 border-[#60A5FA] bg-[#0F52BA]/40'
              : phase === 'listening'
              ? 'border-[#34D399] bg-[#047857]/25'
              : 'border-white/20 bg-white/10'
          }`}
        >
          <span className="font-display text-4xl font-semibold text-white">
            {profile.coachName.charAt(0)}
          </span>
        </div>

        <h1 className="mt-6 font-display text-3xl font-semibold text-white">{profile.coachName}</h1>
        <p className="mt-2 inline-flex items-center gap-2 text-sm text-white/80">
          {phase === 'speaking' && <Volume2 className="h-4 w-4 text-[#60A5FA]" />}
          {phaseLabel}
        </p>

        {phase === 'speaking' && (
          <button
            type="button"
            onClick={handleInterrupt}
            className="mt-4 rounded-full border border-white/25 bg-white/10 px-4 py-1.5 text-xs font-medium text-white hover:bg-white/20 cursor-pointer"
          >
            Tap to interrupt &amp; speak
          </button>
        )}

        {errorMsg && (
          <p className="mt-4 max-w-sm rounded-lg bg-[#7F1D1D]/70 px-4 py-2 text-xs text-white">
            {errorMsg}
          </p>
        )}

        {/* Live Subtitles */}
        {showCaptions && (
          <div className="mt-8 w-full space-y-3 text-left">
            {coachCaption && (
              <div className="rounded-xl bg-white/10 px-4 py-3 text-sm leading-relaxed text-white/95">
                <span className="text-[11px] font-medium text-[#93C5FD]">{profile.coachName}</span>
                <p className="mt-1">{coachCaption}</p>
              </div>
            )}
            {userCaption && (
              <div className="rounded-xl bg-[#0F52BA]/40 px-4 py-3 text-sm leading-relaxed text-white">
                <span className="text-[11px] font-medium text-white/75">{profile.name}</span>
                <p className="mt-1">{userCaption}</p>
              </div>
            )}
            {quickRewrite && (
              <p className="px-1 text-xs leading-relaxed text-white/65">
                <span className="font-medium text-[#6EE7B7]">More native way:</span> “{quickRewrite}”
              </p>
            )}
            {lastMetrics && (
              <p className="px-1 font-mono text-[11px] text-white/55">
                {lastMetrics.wpm} WPM ({lastMetrics.paceLabel}) · {lastMetrics.pauseCount} pauses
                {lastMetrics.longestPauseSec > 0 ? ` (max ${lastMetrics.longestPauseSec}s)` : ''}
                {lastVoiceHeard ? ' · Voice audio heard' : ''}
              </p>
            )}
            {lastVoiceNote && (
              <p className="px-1 text-xs leading-relaxed text-[#BFDBFE]/90">{lastVoiceNote}</p>
            )}
          </div>
        )}
      </div>

      {/* Bottom Call Controls */}
      <div className="mx-auto flex w-full max-w-sm items-center justify-center gap-5 pb-4">
        <button
          type="button"
          onClick={handleToggleMute}
          aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
          className={`flex h-16 w-16 items-center justify-center rounded-full transition-colors cursor-pointer ${
            muted ? 'bg-white text-[#0F172A]' : 'bg-white/15 text-white hover:bg-white/25'
          }`}
        >
          {muted ? <MicOff className="h-6 w-6" /> : <Mic className="h-6 w-6" />}
        </button>

        {phase === 'listening' && userCaption.trim().length > 0 && (
          <button
            type="button"
            onClick={handleSendNow}
            aria-label="Finish speaking and send turn now"
            className="flex h-16 w-16 items-center justify-center rounded-full bg-[#0F52BA] text-white shadow-lg transition-transform active:scale-95 hover:bg-[#1D4ED8] cursor-pointer"
          >
            <Send className="h-5 w-5" />
          </button>
        )}

        <button
          type="button"
          onClick={handleHangUp}
          aria-label="End voice call"
          className="flex h-16 w-16 items-center justify-center rounded-full bg-[#DC2626] text-white shadow-lg transition-transform active:scale-95 hover:bg-[#B91C1C] cursor-pointer"
        >
          <PhoneOff className="h-6 w-6" />
        </button>
      </div>
    </div>
  );
}
