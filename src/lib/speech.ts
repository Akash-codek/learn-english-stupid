import { useCallback, useEffect, useRef, useState } from 'react';

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function isSpeechRecognitionSupported(): boolean {
  return Boolean(getSpeechRecognitionCtor());
}

export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function speakText(text: string, onEnd?: () => void, accent: string = 'en-US'): void {
  if (!isSpeechSynthesisSupported()) {
    onEnd?.();
    return;
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = accent;
  utterance.rate = 0.98;
  utterance.pitch = 1.0;

  const voices = window.speechSynthesis.getVoices();
  const accentRegex = new RegExp(`^${accent}`, 'i');
  const preferred =
    voices.find((v) => accentRegex.test(v.lang) && /(Google|Samantha|Aaron|Daniel|Aria|Guy|Serena|Natural|Rishi)/i.test(v.name)) ||
    voices.find((v) => accentRegex.test(v.lang)) ||
    voices.find((v) => /en-(US|GB|AU|IN)/i.test(v.lang)) ||
    voices.find((v) => v.lang.startsWith('en'));

  if (preferred) {
    utterance.voice = preferred;
  }
  if (onEnd) {
    utterance.onend = onEnd;
    utterance.onerror = onEnd;
  }
  window.speechSynthesis.speak(utterance);
}

export function stopSpeaking(): void {
  if (isSpeechSynthesisSupported()) {
    window.speechSynthesis.cancel();
  }
}

export function useSpeechInput(onTranscriptAppend: (text: string) => void, accent: string = 'en-US') {
  const [supported] = useState<boolean>(() => isSpeechRecognitionSupported());
  const [isListening, setIsListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const recRef = useRef<SpeechRecognitionInstance | null>(null);
  const callbackRef = useRef(onTranscriptAppend);
  const latestInterimRef = useRef('');

  useEffect(() => {
    callbackRef.current = onTranscriptAppend;
  }, [onTranscriptAppend]);

  const stop = useCallback((): string => {
    const trailing = latestInterimRef.current;
    try {
      recRef.current?.stop();
    } catch {
      // Ignore already stopped
    }
    setIsListening(false);
    setInterimText('');
    latestInterimRef.current = '';
    return trailing;
  }, []);

  const start = useCallback(() => {
    if (isListening) return;
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setError('Voice recognition needs Chrome, Edge, or Safari with microphone access.');
      return;
    }
    setError(null);
    stopSpeaking();

    const recognition = new Ctor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = accent;

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      let interim = '';
      let finalChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const transcript = res[0]?.transcript ?? '';
        if (res.isFinal) {
          finalChunk += transcript;
        } else {
          interim += transcript;
        }
      }
      if (finalChunk.trim()) {
        callbackRef.current(finalChunk.trim());
      }
      latestInterimRef.current = interim.trim();
      setInterimText(interim.trim());
    };

    recognition.onerror = (evt) => {
      if (evt.error === 'not-allowed' || evt.error === 'service-not-allowed') {
        setError('Microphone permission blocked. Please allow microphone access in your browser settings.');
      } else if (evt.error !== 'no-speech' && evt.error !== 'aborted') {
        setError(`Voice capture paused (${evt.error || 'unknown'}). Tap the microphone to speak again.`);
      }
      setIsListening(false);
      setInterimText('');
      latestInterimRef.current = '';
    };

    recognition.onend = () => {
      setIsListening(false);
      setInterimText('');
      latestInterimRef.current = '';
    };

    recRef.current = recognition;
    try {
      recognition.start();
      setIsListening(true);
    } catch {
      setError('Could not start microphone. Tap again or check browser mic permissions.');
      setIsListening(false);
    }
  }, [accent, isListening]);

  const toggle = useCallback(() => {
    if (isListening) {
      stop();
    } else {
      start();
    }
  }, [isListening, start, stop]);

  useEffect(() => {
    return () => {
      try {
        recRef.current?.stop();
      } catch {
        // Ignore cleanup error
      }
    };
  }, []);

  return { supported, isListening, interimText, error, start, toggle, stop };
}
