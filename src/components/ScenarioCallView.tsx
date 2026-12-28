import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Captions,
  CaptionsOff,
  Mic,
  MicOff,
  PhoneOff,
  Send,
  Volume2,
} from 'lucide-react';
import { sendRoleplayTurn } from '../lib/api';
import { getSmartSilenceMs, TurnAudioCapture } from '../lib/audioSession';
import { isSpeechRecognitionSupported, speakText, stopSpeaking } from '../lib/speech';
import type {
  AccentCode,
  CEFRLevel,
  FluencyMetrics,
  RoleplayMessage,
  RoleplayScenario,
  StageEvent,
} from '../types';

interface ScenarioCallViewProps {
  scenario: RoleplayScenario;
  startLevel: CEFRLevel;
  accent: AccentCode;
  recentWeaknesses: string[];
  targetVocab: string[];
  onFinish: (result: {
    messages: RoleplayMessage[];
    stageHistory: StageEvent[];
    startLevel: CEFRLevel;
    endLevel: CEFRLevel;
    finalStage: number;
    durationMinutes: number;
  }) => void;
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

export function ScenarioCallView({
  scenario,
  startLevel,
  accent,
  recentWeaknesses,
  targetVocab,
  onFinish,
}: ScenarioCallViewProps) {
  const [phase, setPhase] = useState<CallPhase>('greeting');
  const [seconds, setSeconds] = useState(0);
  const [muted, setMuted] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);

  const [currentStage, setCurrentStage] = useState(1);
  const [stageTitle, setStageTitle] = useState('Opening & Context');
  const [currentLevel, setCurrentLevel] = useState<CEFRLevel>(startLevel);
  const [levelDelta, setLevelDelta] = useState<'up' | 'down' | 'same'>('same');
  const [stageBanner, setStageBanner] = useState<string | null>(null);
  const [partnerCaption, setPartnerCaption] = useState(scenario.openingLine);
  const [userCaption, setUserCaption] = useState('');
  const [quickHint, setQuickHint] = useState<string>(
    `Try weaving in: ${scenario.keyVocabFocus.slice(0, 2).join(', ')}.`
  );
  const [lastRewrite, setLastRewrite] = useState<string | null>(null);
  const [lastScore, setLastScore] = useState<number | null>(null);
  const [lastMetrics, setLastMetrics] = useState<FluencyMetrics | null>(null);
  const [lastVoiceNote, setLastVoiceNote] = useState<string | null>(null);
  const [lastVoiceHeard, setLastVoiceHeard] = useState(false);
  const [turnsCompleted, setTurnsCompleted] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const callActiveRef = useRef(true);
  const mutedRef = useRef(false);
  const phaseRef = useRef<CallPhase>('greeting');
  const recRef = useRef<SpeechRecLike | null>(null);
  const captureRef = useRef<TurnAudioCapture>(new TurnAudioCapture());
  const silenceTimerRef = useRef<number | null>(null);
  const bufferFinalRef = useRef('');
  const bufferInterimRef = useRef('');
  const processingRef = useRef(false);
  const speakTokenRef = useRef(0);
  const callStartedAtRef = useRef(Date.now());

  const messagesRef = useRef<RoleplayMessage[]>([
    {
      id: 'm-0',
      role: 'partner',
      text: scenario.openingLine,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);
  const stageRef = useRef(1);
  const levelRef = useRef<CEFRLevel>(startLevel);
  const scoresRef = useRef<number[]>([]);
  const stageHistoryRef = useRef<StageEvent[]>([
    {
      turnNumber: 1,
      stage: 1,
      stageTitle: 'Opening & Context',
      level: startLevel,
      change: 'same',
      reason: 'Opening conversation context.',
    },
  ]);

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

  const finishCall = useCallback(() => {
    callActiveRef.current = false;
    speakTokenRef.current += 1;
    stopMic();
    captureRef.current.dispose();
    stopSpeaking();
    const durationMinutes = Math.max(1, Math.round((Date.now() - callStartedAtRef.current) / 60000));
    onFinish({
      messages: messagesRef.current,
      stageHistory: stageHistoryRef.current,
      startLevel,
      endLevel: levelRef.current,
      finalStage: stageRef.current,
      durationMinutes,
    });
  }, [onFinish, startLevel, stopMic]);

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
    rec.lang = accent;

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
  }, [accent, clearSilenceTimer, stopMic, updatePhase]);

  startListeningRef.current = startListening;

  const speakPartnerReply = useCallback(
    (text: string) => {
      if (!callActiveRef.current) return;
      const token = ++speakTokenRef.current;
      setPartnerCaption(text);
      updatePhase('speaking');
      speakText(
        text,
        () => {
          if (!callActiveRef.current || speakTokenRef.current !== token) return;
          processingRef.current = false;
          startListeningRef.current();
        },
        accent
      );
    },
    [accent, updatePhase]
  );

  const sendUtterance = useCallback(
    async (spokenText: string) => {
      if (!callActiveRef.current || processingRef.current || !spokenText.trim()) return;
      processingRef.current = true;
      updatePhase('thinking');
      setUserCaption(spokenText);

      const captured = await captureRef.current.finish(spokenText);
      if (!callActiveRef.current) return;

      const userMsg: RoleplayMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        text: spokenText,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      const nextHistory = [...messagesRef.current, userMsg];
      messagesRef.current = nextHistory;
      const userTurnNum = nextHistory.filter((m) => m.role === 'user').length;

      try {
        const res = await sendRoleplayTurn({
          scenario,
          history: nextHistory,
          userMessage: spokenText,
          level: levelRef.current,
          callMode: true,
          currentStage: stageRef.current,
          userTurnNumber: userTurnNum,
          recentScores: scoresRef.current,
          recentWeaknesses,
          targetVocab,
          audioClip: captured.audioClip,
          fluencyMetrics: captured.fluencyMetrics,
        });

        if (!callActiveRef.current) return;

        const partnerMsg: RoleplayMessage = {
          id: `p-${Date.now()}`,
          role: 'partner',
          text: res.partnerReply,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        };

        messagesRef.current = messagesRef.current
          .map((m) => (m.id === userMsg.id ? { ...m, feedback: res.turnFeedback } : m))
          .concat(partnerMsg);

        scoresRef.current = [...scoresRef.current, res.turnFeedback.overallScore];
        setTurnsCompleted(userTurnNum);
        setLastScore(res.turnFeedback.overallScore);
        setLastRewrite(res.turnFeedback.nativeRewrite);
        setLastMetrics(res.turnFeedback.fluencyMetrics ?? captured.fluencyMetrics);
        setLastVoiceHeard(Boolean(res.turnFeedback.voiceAnalyzed));
        setLastVoiceNote(res.turnFeedback.pronunciationNote || res.turnFeedback.toneAndPaceNote || null);
        setQuickHint(res.quickHint);
        setLevelDelta(res.levelChanged);

        const changed = res.stage !== stageRef.current || res.levelChanged !== 'same';
        if (changed) {
          stageHistoryRef.current = [
            ...stageHistoryRef.current,
            {
              turnNumber: userTurnNum + 1,
              stage: res.stage,
              stageTitle: res.stageTitle,
              level: res.adaptedLevel,
              change: res.levelChanged,
              reason: res.stageAnnouncement || `Advanced to Stage ${res.stage}.`,
            },
          ];
          setStageBanner(res.stageAnnouncement || `Stage ${res.stage}: ${res.stageTitle}`);
        } else {
          setStageBanner(null);
        }

        stageRef.current = res.stage;
        levelRef.current = res.adaptedLevel;
        setCurrentStage(res.stage);
        setStageTitle(res.stageTitle);
        setCurrentLevel(res.adaptedLevel);

        speakPartnerReply(res.partnerReply);
      } catch (err) {
        processingRef.current = false;
        if (!callActiveRef.current) return;
        setErrorMsg(err instanceof Error ? err.message : 'Connection hiccup — keep speaking to retry.');
        window.setTimeout(() => {
          if (callActiveRef.current && !mutedRef.current) {
            startListeningRef.current();
          }
        }, 1200);
      }
    },
    [recentWeaknesses, scenario, speakPartnerReply, targetVocab, updatePhase]
  );

  sendUtteranceRef.current = sendUtterance;

  // Boot call timer + opening line
  useEffect(() => {
    callActiveRef.current = true;
    callStartedAtRef.current = Date.now();
    const timer = window.setInterval(() => {
      setSeconds((s) => s + 1);
    }, 1000);

    if (!isSpeechRecognitionSupported()) {
      setErrorMsg('Live voice calls need Chrome, Edge, or Safari with microphone permission.');
      updatePhase('error');
      return () => window.clearInterval(timer);
    }

    speakPartnerReply(scenario.openingLine);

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

  const phaseLabel =
    phase === 'listening'
      ? 'Listening — speak in character'
      : phase === 'thinking'
      ? `${scenario.partnerName} is responding & adapting…`
      : phase === 'speaking'
      ? `${scenario.partnerName} is speaking`
      : phase === 'muted'
      ? 'Microphone muted'
      : phase === 'error'
      ? 'Microphone unavailable'
      : 'Connecting call…';

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-between overflow-y-auto bg-[#0F172A] px-5 py-6 text-white sm:px-8 sm:py-8">
      {/* Top Bar */}
      <div className="mx-auto w-full max-w-2xl space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-xs text-white/60">{scenario.title}</p>
            <p className="mt-0.5 font-mono text-sm tabular-nums text-white/90">
              {formatTimer(seconds)} · {turnsCompleted} {turnsCompleted === 1 ? 'turn' : 'turns'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowCaptions((v) => !v)}
            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-white/10 px-4 text-xs font-medium text-white hover:bg-white/20 cursor-pointer"
          >
            {showCaptions ? <Captions className="h-4 w-4" /> : <CaptionsOff className="h-4 w-4" />}
            {showCaptions ? 'Captions' : 'Hidden'}
          </button>
        </div>

        {/* Live Adaptive Stage Meter */}
        <div className="rounded-xl border border-white/10 bg-white/5 px-4 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-white/90">
              Stage {currentStage}/4 · {stageTitle}
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-white/90">
              Level {currentLevel}
              {levelDelta === 'up' && <ArrowUpRight className="h-3.5 w-3.5 text-[#34D399]" />}
              {levelDelta === 'down' && <ArrowDownRight className="h-3.5 w-3.5 text-[#FBBF24]" />}
              {lastScore !== null && <span className="ml-2 text-white/60">Last {lastScore}</span>}
            </span>
          </div>
          <div className="mt-2 grid grid-cols-4 gap-1.5">
            {[1, 2, 3, 4].map((s) => (
              <div
                key={s}
                className={`h-1 rounded-full transition-colors ${
                  s <= currentStage ? 'bg-[#3B82F6]' : 'bg-white/15'
                }`}
              />
            ))}
          </div>
        </div>

        {stageBanner && (
          <div className="rounded-lg bg-[#0F52BA]/40 px-3.5 py-2 text-center text-xs font-medium text-[#BFDBFE]">
            {stageBanner}
          </div>
        )}
      </div>

      {/* Center Live Avatar */}
      <div className="mx-auto my-6 flex w-full max-w-2xl flex-col items-center text-center">
        <div
          className={`flex h-28 w-28 items-center justify-center rounded-full border-2 transition-transform duration-300 ${
            phase === 'speaking'
              ? 'scale-105 border-[#60A5FA] bg-[#0F52BA]/40'
              : phase === 'listening'
              ? 'border-[#34D399] bg-[#047857]/25'
              : 'border-white/20 bg-white/10'
          }`}
        >
          <span className="font-display text-4xl font-semibold text-white">
            {scenario.partnerName.charAt(0)}
          </span>
        </div>

        <h1 className="mt-4 font-display text-2xl font-semibold text-white sm:text-3xl">
          {scenario.partnerName}
        </h1>
        <p className="text-xs text-white/60">{scenario.partnerRole}</p>

        <p className="mt-2 inline-flex items-center gap-2 text-sm text-white/80">
          {phase === 'speaking' && <Volume2 className="h-4 w-4 text-[#60A5FA]" />}
          {phaseLabel}
        </p>

        {phase === 'speaking' && (
          <button
            type="button"
            onClick={handleInterrupt}
            className="mt-3 rounded-full border border-white/25 bg-white/10 px-4 py-1.5 text-xs font-medium text-white hover:bg-white/20 cursor-pointer"
          >
            Tap to interrupt &amp; speak
          </button>
        )}

        {errorMsg && (
          <p className="mt-3 max-w-md rounded-lg bg-[#7F1D1D]/70 px-4 py-2 text-xs text-white">
            {errorMsg}
          </p>
        )}

        {showCaptions && (
          <div className="mt-6 w-full space-y-3 text-left">
            <div className="rounded-xl bg-white/10 px-4 py-3 text-sm leading-relaxed text-white/95">
              <span className="text-[11px] font-medium text-[#93C5FD]">{scenario.partnerName}</span>
              <p className="mt-1">{partnerCaption}</p>
            </div>

            {userCaption && (
              <div className="rounded-xl bg-[#0F52BA]/40 px-4 py-3 text-sm leading-relaxed text-white">
                <span className="text-[11px] font-medium text-white/75">You</span>
                <p className="mt-1">{userCaption}</p>
              </div>
            )}

            {quickHint && !userCaption && (
              <p className="px-1 text-xs leading-relaxed text-white/60">
                <span className="font-medium text-white/80">Cue:</span> {quickHint}
              </p>
            )}

            {lastRewrite && (
              <p className="px-1 text-xs leading-relaxed text-white/70">
                <span className="font-medium text-[#6EE7B7]">Native phrasing:</span> “{lastRewrite}”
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

      {/* Bottom Controls */}
      <div className="mx-auto flex w-full max-w-sm items-center justify-center gap-5 pb-2">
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
          onClick={finishCall}
          aria-label="End roleplay call and score session"
          className="flex h-16 w-16 items-center justify-center rounded-full bg-[#DC2626] text-white shadow-lg transition-transform active:scale-95 hover:bg-[#B91C1C] cursor-pointer"
        >
          <PhoneOff className="h-6 w-6" />
        </button>
      </div>
    </div>
  );
}
