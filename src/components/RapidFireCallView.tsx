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
  SkipForward,
  Volume2,
} from 'lucide-react';
import { sendAdaptiveRapidFireTurn } from '../lib/api';
import { getSmartSilenceMs, TurnAudioCapture } from '../lib/audioSession';
import { isSpeechRecognitionSupported, speakText, stopSpeaking } from '../lib/speech';
import type {
  AccentCode,
  CEFRLevel,
  FluencyMetrics,
  RapidFireQuestion,
  RapidFireTopic,
  RapidFireTurnRecord,
  StageEvent,
} from '../types';

interface RapidFireCallViewProps {
  topic: RapidFireTopic;
  totalQuestions: number;
  startLevel: CEFRLevel;
  paceSeconds: number;
  accent: AccentCode;
  initialQuestion: RapidFireQuestion;
  recentWeaknesses: string[];
  targetVocab: string[];
  onFinish: (result: {
    records: Array<RapidFireTurnRecord & { stage: number; level: CEFRLevel }>;
    stageHistory: StageEvent[];
    startLevel: CEFRLevel;
    endLevel: CEFRLevel;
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

export function RapidFireCallView({
  topic,
  totalQuestions,
  startLevel,
  paceSeconds,
  accent,
  initialQuestion,
  recentWeaknesses,
  targetVocab,
  onFinish,
}: RapidFireCallViewProps) {
  const [phase, setPhase] = useState<CallPhase>('greeting');
  const [seconds, setSeconds] = useState(0);
  const [paceLeft, setPaceLeft] = useState(paceSeconds);
  const [muted, setMuted] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);

  const [questionNumber, setQuestionNumber] = useState(1);
  const [currentQuestion, setCurrentQuestion] = useState<RapidFireQuestion>(initialQuestion);
  const [currentStage, setCurrentStage] = useState(1);
  const [stageTitle, setStageTitle] = useState('Warm-up & Clarity');
  const [currentLevel, setCurrentLevel] = useState<CEFRLevel>(startLevel);
  const [stageBanner, setStageBanner] = useState<string | null>(null);
  const [levelDelta, setLevelDelta] = useState<'up' | 'down' | 'same'>('same');
  const [coachNote, setCoachNote] = useState<string>(initialQuestion.targetHint);
  const [lastRewrite, setLastRewrite] = useState<string | null>(null);
  const [lastScore, setLastScore] = useState<number | null>(null);
  const [lastMetrics, setLastMetrics] = useState<FluencyMetrics | null>(null);
  const [lastVoiceNote, setLastVoiceNote] = useState<string | null>(null);
  const [lastVoiceHeard, setLastVoiceHeard] = useState(false);
  const [userCaption, setUserCaption] = useState('');
  const [spokenSubtitle, setSpokenSubtitle] = useState(initialQuestion.question);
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
  const qStartedAtRef = useRef(Date.now());
  const isSkipRef = useRef(false);

  const qNumRef = useRef(1);
  const currentQRef = useRef<RapidFireQuestion>(initialQuestion);
  const stageRef = useRef(1);
  const levelRef = useRef<CEFRLevel>(startLevel);
  const recordsRef = useRef<Array<RapidFireTurnRecord & { stage: number; level: CEFRLevel }>>([]);
  const stageHistoryRef = useRef<StageEvent[]>([
    {
      turnNumber: 1,
      stage: 1,
      stageTitle: 'Warm-up & Clarity',
      level: startLevel,
      change: 'same',
      reason: 'Starting baseline calibration.',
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
      records: recordsRef.current,
      stageHistory: stageHistoryRef.current,
      startLevel,
      endLevel: levelRef.current,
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
    qStartedAtRef.current = Date.now();
    if (paceSeconds > 0) setPaceLeft(paceSeconds);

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
  }, [accent, clearSilenceTimer, paceSeconds, stopMic, updatePhase]);

  startListeningRef.current = startListening;

  const speakLine = useCallback(
    (text: string, onDone?: () => void) => {
      if (!callActiveRef.current) return;
      const token = ++speakTokenRef.current;
      setSpokenSubtitle(text);
      updatePhase('speaking');
      speakText(
        text,
        () => {
          if (!callActiveRef.current || speakTokenRef.current !== token) return;
          if (onDone) {
            onDone();
          } else {
            processingRef.current = false;
            startListeningRef.current();
          }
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
      const elapsed = Math.max(1, Math.round((Date.now() - qStartedAtRef.current) / 1000));

      const captured = isSkipRef.current
        ? { audioClip: undefined, fluencyMetrics: undefined }
        : await captureRef.current.finish(spokenText);
      if (!callActiveRef.current) return;

      const recentScores = recordsRef.current
        .filter((r) => r.feedback)
        .map((r) => r.feedback!.overallScore);
      const historySummary = recordsRef.current
        .slice(-6)
        .map((r, i) => `Q${i + 1}: ${r.question.question}`);

      try {
        const res = await sendAdaptiveRapidFireTurn({
          topic,
          currentQuestion: currentQRef.current,
          answer: spokenText,
          currentLevel: levelRef.current,
          currentStage: stageRef.current,
          questionNumber: qNumRef.current,
          totalQuestions,
          recentScores,
          historySummary,
          recentWeaknesses,
          targetVocab,
          audioClip: captured.audioClip,
          fluencyMetrics: captured.fluencyMetrics,
        });

        if (!callActiveRef.current) return;

        if (!isSkipRef.current) {
          recordsRef.current = [
            ...recordsRef.current,
            {
              question: currentQRef.current,
              answer: spokenText,
              skipped: false,
              elapsedSeconds: elapsed,
              feedback: res.feedback,
              stage: stageRef.current,
              level: levelRef.current,
            },
          ];

          setLastScore(res.feedback.overallScore);
          setLastRewrite(res.feedback.nativeRewrite);
          setLevelDelta(res.levelChanged);
          setLastMetrics(res.feedback.fluencyMetrics ?? captured.fluencyMetrics ?? null);
          setLastVoiceHeard(Boolean(res.feedback.voiceAnalyzed));
          setLastVoiceNote(res.feedback.pronunciationNote || res.feedback.toneAndPaceNote || null);
        } else {
          isSkipRef.current = false;
        }

        const stageChanged = res.nextStage !== stageRef.current || res.levelChanged !== 'same';
        if (stageChanged) {
          stageHistoryRef.current = [
            ...stageHistoryRef.current,
            {
              turnNumber: qNumRef.current + 1,
              stage: res.nextStage,
              stageTitle: res.stageTitle,
              level: res.adaptedLevel,
              change: res.levelChanged,
              reason: res.adaptationNote,
            },
          ];
          setStageBanner(res.stageAnnouncement || `Stage ${res.nextStage}: ${res.stageTitle}`);
        } else {
          setStageBanner(null);
        }

        if (!res.nextQuestion || qNumRef.current >= totalQuestions) {
          speakLine(`${res.spokenCoachLine} Wrapping up your call and calculating your next steps.`, () => {
            finishCall();
          });
          return;
        }

        qNumRef.current += 1;
        stageRef.current = res.nextStage;
        levelRef.current = res.adaptedLevel;
        currentQRef.current = res.nextQuestion;

        setQuestionNumber(qNumRef.current);
        setCurrentStage(res.nextStage);
        setStageTitle(res.stageTitle);
        setCurrentLevel(res.adaptedLevel);
        setCurrentQuestion(res.nextQuestion);
        setCoachNote(res.adaptationNote || res.nextQuestion.targetHint);

        speakLine(`${res.spokenCoachLine} ${res.nextQuestion.question}`);
      } catch (err) {
        isSkipRef.current = false;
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
    [finishCall, recentWeaknesses, speakLine, targetVocab, topic, totalQuestions, updatePhase]
  );

  sendUtteranceRef.current = sendUtterance;

  // Boot timers + speak Question 1 aloud
  useEffect(() => {
    callActiveRef.current = true;
    callStartedAtRef.current = Date.now();
    const timer = window.setInterval(() => {
      setSeconds((s) => s + 1);
      if (paceSeconds > 0 && phaseRef.current === 'listening') {
        setPaceLeft((p) => (p > 0 ? p - 1 : 0));
      }
    }, 1000);

    if (!isSpeechRecognitionSupported()) {
      setErrorMsg('Live voice calls need Chrome, Edge, or Safari with microphone permission.');
      updatePhase('error');
      return () => window.clearInterval(timer);
    }

    const intro = `Welcome to your live ${topic} rapid fire call. Stage one, level ${startLevel}. Here is your first question: ${initialQuestion.question}`;
    speakLine(intro);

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

  const handleSkipQuestion = () => {
    if (processingRef.current) return;
    stopMic();
    captureRef.current.dispose();
    speakTokenRef.current += 1;
    stopSpeaking();
    recordsRef.current = [
      ...recordsRef.current,
      {
        question: currentQRef.current,
        answer: '',
        skipped: true,
        elapsedSeconds: Math.max(1, Math.round((Date.now() - qStartedAtRef.current) / 1000)),
        feedback: null,
        stage: stageRef.current,
        level: levelRef.current,
      },
    ];
    if (qNumRef.current >= totalQuestions) {
      finishCall();
      return;
    }
    isSkipRef.current = true;
    sendUtterance('I would like to skip this question and try an easier angle.');
  };

  const phaseLabel =
    phase === 'listening'
      ? paceSeconds > 0 && paceLeft === 0
        ? 'Time up — wrap up your thought'
        : 'Listening — just answer aloud'
      : phase === 'thinking'
      ? 'Scoring & adapting your next stage…'
      : phase === 'speaking'
      ? 'Coach is speaking'
      : phase === 'muted'
      ? 'Microphone muted'
      : phase === 'error'
      ? 'Microphone unavailable'
      : 'Connecting…';

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-between overflow-y-auto bg-[#0F172A] px-5 py-6 text-white sm:px-8 sm:py-8">
      {/* Top Call Bar */}
      <div className="mx-auto w-full max-w-2xl space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs text-white/60">
              Rapid Fire Call · Q{questionNumber}/{totalQuestions}
            </p>
            <p className="mt-0.5 font-mono text-sm tabular-nums text-white/90">
              {formatTimer(seconds)}
              {paceSeconds > 0 && phase === 'listening' ? ` · ${paceLeft}s left` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowCaptions((v) => !v)}
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-white/10 px-4 text-xs font-medium text-white hover:bg-white/20 cursor-pointer"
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

      {/* Center Live Stage */}
      <div className="mx-auto my-6 flex w-full max-w-2xl flex-col items-center text-center">
        <div
          className={`flex h-24 w-24 items-center justify-center rounded-full border-2 transition-transform duration-300 sm:h-28 sm:w-28 ${
            phase === 'speaking'
              ? 'scale-105 border-[#60A5FA] bg-[#0F52BA]/40'
              : phase === 'listening'
              ? 'border-[#34D399] bg-[#047857]/25'
              : 'border-white/20 bg-white/10'
          }`}
        >
          <span className="font-mono text-2xl font-semibold text-white">{currentLevel}</span>
        </div>

        <p className="mt-4 inline-flex items-center gap-2 text-sm text-white/80">
          {phase === 'speaking' && <Volume2 className="h-4 w-4 text-[#60A5FA]" />}
          {phaseLabel}
        </p>

        {phase === 'speaking' && (
          <button
            type="button"
            onClick={handleInterrupt}
            className="mt-3 rounded-full border border-white/25 bg-white/10 px-4 py-1.5 text-xs font-medium text-white hover:bg-white/20 cursor-pointer"
          >
            Tap to interrupt &amp; answer
          </button>
        )}

        {errorMsg && (
          <p className="mt-3 max-w-md rounded-lg bg-[#7F1D1D]/70 px-4 py-2 text-xs text-white">
            {errorMsg}
          </p>
        )}

        {showCaptions && (
          <div className="mt-6 w-full space-y-3 text-left">
            <div className="rounded-xl bg-white/10 px-4 py-3.5 text-sm leading-relaxed text-white/95">
              <p className="text-[11px] font-medium text-[#93C5FD]">
                {currentQuestion.category} · Current Question
              </p>
              <p className="mt-1 text-[15px] font-medium text-white">{currentQuestion.question}</p>
              <p className="mt-1.5 text-[11px] text-white/60">Cue: {coachNote}</p>
            </div>

            {phase === 'speaking' && spokenSubtitle !== currentQuestion.question && (
              <p className="px-1 text-xs italic leading-relaxed text-white/70">{spokenSubtitle}</p>
            )}

            {userCaption && (
              <div className="rounded-xl bg-[#0F52BA]/40 px-4 py-3 text-sm leading-relaxed text-white">
                <span className="text-[11px] font-medium text-white/75">You</span>
                <p className="mt-1">{userCaption}</p>
              </div>
            )}

            {lastRewrite && (
              <p className="px-1 text-xs leading-relaxed text-white/70">
                <span className="font-medium text-[#6EE7B7]">Sharper native phrasing:</span> “{lastRewrite}”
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
      <div className="mx-auto flex w-full max-w-sm items-center justify-center gap-4 pb-2">
        <button
          type="button"
          onClick={handleToggleMute}
          aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
          className={`flex h-14 w-14 items-center justify-center rounded-full transition-colors cursor-pointer sm:h-16 sm:w-16 ${
            muted ? 'bg-white text-[#0F172A]' : 'bg-white/15 text-white hover:bg-white/25'
          }`}
        >
          {muted ? <MicOff className="h-6 w-6" /> : <Mic className="h-6 w-6" />}
        </button>

        {phase === 'listening' && userCaption.trim().length > 0 && (
          <button
            type="button"
            onClick={handleSendNow}
            aria-label="Submit spoken answer now"
            className="flex h-14 w-14 items-center justify-center rounded-full bg-[#0F52BA] text-white shadow-lg transition-transform active:scale-95 hover:bg-[#1D4ED8] cursor-pointer sm:h-16 sm:w-16"
          >
            <Send className="h-5 w-5" />
          </button>
        )}

        <button
          type="button"
          onClick={handleSkipQuestion}
          aria-label="Skip question"
          className="flex h-14 w-14 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 cursor-pointer sm:h-16 sm:w-16"
        >
          <SkipForward className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={finishCall}
          aria-label="End rapid fire call and calculate next steps"
          className="flex h-14 w-14 items-center justify-center rounded-full bg-[#DC2626] text-white shadow-lg transition-transform active:scale-95 hover:bg-[#B91C1C] cursor-pointer sm:h-16 sm:w-16"
        >
          <PhoneOff className="h-6 w-6" />
        </button>
      </div>
    </div>
  );
}
