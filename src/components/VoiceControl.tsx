import { Loader2, Mic, RotateCcw, Send, Square } from 'lucide-react';

interface VoiceControlProps {
  transcript: string;
  interimText: string;
  isListening: boolean;
  supported: boolean;
  disabled?: boolean;
  busy?: boolean;
  busyLabel?: string;
  error?: string | null;
  idleLabel?: string;
  onStart: () => void;
  onStop: () => void;
  onClear: () => void;
  onSubmit: () => void;
  submitLabel?: string;
  compact?: boolean;
}

export function VoiceControl({
  transcript,
  interimText,
  isListening,
  supported,
  disabled = false,
  busy = false,
  busyLabel = 'Preparing feedback…',
  error,
  idleLabel = 'Tap to Speak',
  onStart,
  onStop,
  onClear,
  onSubmit,
  submitLabel = 'Send Voice',
  compact = false,
}: VoiceControlProps) {
  const combined = `${transcript.trim()}${interimText.trim() ? ` ${interimText.trim()}` : ''}`.trim();
  const hasWords = combined.length > 0;

  return (
    <div className="space-y-4">
      {/* Read-only live spoken transcript display */}
      <div
        className={`rounded-xl border transition-colors ${
          isListening
            ? 'border-[#0F52BA] bg-[#EFF6FF]/60'
            : 'border-[#E5E7EB] bg-[#F8FAFC]'
        } ${compact ? 'min-h-[76px] p-3.5' : 'min-h-[104px] p-4'}`}
      >
        {hasWords ? (
          <p className="text-[15px] leading-relaxed text-[#0F172A]">
            {transcript.trim()}
            {interimText.trim() && (
              <span className="ml-1 text-[#0F52BA] opacity-85">{interimText.trim()}</span>
            )}
          </p>
        ) : (
          <p className="text-sm leading-relaxed text-[#64748B]">
            {isListening
              ? 'Listening… speak naturally out loud.'
              : supported
              ? 'Voice-only mode — your spoken words will appear here as you talk.'
              : 'Microphone speech recognition is not supported in this browser. Open Cadence in Chrome, Edge, or Safari to practice speaking.'}
          </p>
        )}
      </div>

      {error && <p className="text-xs text-[#B45309]">{error}</p>}

      {/* Primary tactile voice action row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {!isListening ? (
            <button
              type="button"
              disabled={disabled || busy || !supported}
              onClick={onStart}
              className={`inline-flex items-center justify-center gap-2.5 rounded-full bg-[#0F52BA] font-medium text-white shadow-sm transition-transform active:scale-[0.98] hover:bg-[#0A3D8F] disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer ${
                compact ? 'h-12 px-5 text-sm' : 'h-14 px-7 text-base'
              }`}
            >
              {busy ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" />
                  {busyLabel}
                </>
              ) : (
                <>
                  <Mic className="h-5 w-5" />
                  {hasWords ? 'Keep Speaking' : idleLabel}
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={onStop}
              className={`inline-flex items-center justify-center gap-2.5 rounded-full bg-[#DC2626] font-medium text-white shadow-sm transition-transform active:scale-[0.98] hover:bg-[#B91C1C] whitespace-nowrap shrink-0 cursor-pointer ${
                compact ? 'h-12 px-5 text-sm' : 'h-14 px-7 text-base'
              }`}
            >
              <Square className="h-4 w-4 fill-current" />
              Stop Listening
              <span className="ml-1 inline-flex items-end gap-[2px] h-3.5" aria-hidden="true">
                <span className="w-[3px] h-2 rounded-full bg-white/90 animate-bounce [animation-delay:0ms]" />
                <span className="w-[3px] h-3.5 rounded-full bg-white/90 animate-bounce [animation-delay:120ms]" />
                <span className="w-[3px] h-2.5 rounded-full bg-white/90 animate-bounce [animation-delay:240ms]" />
              </span>
            </button>
          )}

          {hasWords && !busy && (
            <button
              type="button"
              onClick={onClear}
              className="inline-flex h-11 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Re-speak
            </button>
          )}
        </div>

        {hasWords && !busy && (
          <button
            type="button"
            disabled={disabled}
            onClick={onSubmit}
            className={`inline-flex items-center justify-center gap-2 rounded-full border border-[#0F52BA] bg-[#EFF6FF] font-medium text-[#0F52BA] transition-colors hover:bg-[#0F52BA] hover:text-white disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer ${
              compact ? 'h-12 px-5 text-sm' : 'h-14 px-6 text-sm'
            }`}
          >
            <Send className="h-4 w-4" />
            {submitLabel}
          </button>
        )}
      </div>
    </div>
  );
}
