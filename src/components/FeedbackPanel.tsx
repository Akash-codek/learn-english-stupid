import { Bookmark, BookmarkCheck, Volume2 } from 'lucide-react';
import { speakText } from '../lib/speech';
import type { AnswerFeedback, CEFRLevel, VocabSuggestion } from '../types';

interface FeedbackPanelProps {
  feedback: AnswerFeedback;
  savedTerms: Set<string>;
  onSaveVocab: (term: VocabSuggestion, level: CEFRLevel, source: string) => void;
  sourceLabel: string;
  compact?: boolean;
}

function getScoreLabel(score: number): { text: string; colorClass: string; barClass: string } {
  if (score >= 82) {
    return { text: 'Strong', colorClass: 'text-[#047857]', barClass: 'bg-[#047857]' };
  }
  if (score >= 65) {
    return { text: 'Solid', colorClass: 'text-[#0F52BA]', barClass: 'bg-[#0F52BA]' };
  }
  return { text: 'Refining', colorClass: 'text-[#B45309]', barClass: 'bg-[#B45309]' };
}

export function FeedbackPanel({
  feedback,
  savedTerms,
  onSaveVocab,
  sourceLabel,
}: FeedbackPanelProps) {
  const overall = getScoreLabel(feedback.overallScore);
  const subScores = [
    { label: 'Grammar', value: feedback.grammarScore },
    { label: 'Naturalness', value: feedback.naturalnessScore },
    { label: 'Clarity', value: feedback.clarityScore },
    { label: 'Conciseness', value: feedback.concisenessScore },
  ];

  return (
    <div className="space-y-6">
      {/* Header score line */}
      <div className="flex items-end justify-between border-b border-[#E5E7EB] pb-4">
        <div>
          <p className="text-xs font-medium text-[#64748B]">Turn assessment · {feedback.cefrEstimate} band</p>
          <p className="mt-1 font-display text-3xl font-semibold tabular-nums text-[#0F172A]">
            {feedback.overallScore}
            <span className="ml-1 text-base font-normal text-[#64748B]">/ 100</span>
          </p>
        </div>
        <span className={`text-sm font-medium ${overall.colorClass}`}>{overall.text}</span>
      </div>

      {/* 4 sub-score bars */}
      <div className="grid grid-cols-2 gap-x-6 gap-y-3">
        {subScores.map((s) => {
          const band = getScoreLabel(s.value);
          return (
            <div key={s.label}>
              <div className="flex items-baseline justify-between text-xs">
                <span className="text-[#475569]">{s.label}</span>
                <span className="font-mono font-medium tabular-nums text-[#0F172A]">{s.value}</span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#E5E7EB]">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${band.barClass}`}
                  style={{ width: `${s.value}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* Vocal delivery & heard audio metrics */}
      {(feedback.fluencyMetrics || feedback.pronunciationNote || feedback.toneAndPaceNote) && (
        <div className="border-t border-[#E5E7EB] pt-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-[#0F172A]">
              Voice &amp; fluency{feedback.voiceAnalyzed ? ' (audio heard)' : ' (timing metrics)'}
            </h4>
            {feedback.fluencyMetrics && (
              <span className="font-mono text-[11px] text-[#475569]">
                {feedback.fluencyMetrics.wpm} WPM · {feedback.fluencyMetrics.pauseCount} pauses
                {feedback.fluencyMetrics.longestPauseSec > 0 ? ` · max ${feedback.fluencyMetrics.longestPauseSec}s` : ''}
              </span>
            )}
          </div>
          {feedback.pronunciationNote && (
            <p className="text-xs leading-relaxed text-[#334155]">
              <span className="font-medium text-[#0F52BA]">Pronunciation:</span> {feedback.pronunciationNote}
            </p>
          )}
          {feedback.toneAndPaceNote && (
            <p className="text-xs leading-relaxed text-[#334155]">
              <span className="font-medium text-[#0F172A]">Pace &amp; tone:</span> {feedback.toneAndPaceNote}
            </p>
          )}
        </div>
      )}

      {/* Native Engineer Rewrite */}
      <div className="border-t border-[#E5E7EB] pt-5">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-sm font-semibold text-[#0F172A]">How a native engineer says it</h4>
          <button
            type="button"
            onClick={() => speakText(feedback.nativeRewrite)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F52BA] hover:text-[#0A3D8F] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Volume2 className="h-3.5 w-3.5" />
            Listen
          </button>
        </div>
        <p className="mt-2 rounded-lg bg-[#EFF6FF] p-3.5 text-sm leading-relaxed text-[#0F172A]">
          “{feedback.nativeRewrite}”
        </p>
        <p className="mt-2.5 text-xs leading-relaxed text-[#475569]">
          <span className="font-medium text-[#047857]">Working well:</span> {feedback.praise}
        </p>
        <p className="mt-1.5 text-xs leading-relaxed text-[#475569]">
          <span className="font-medium text-[#0F172A]">Next focus:</span> {feedback.coachTip}
        </p>
      </div>

      {/* Grammar Fixes */}
      {feedback.grammarFixes.length > 0 && (
        <div className="border-t border-[#E5E7EB] pt-5">
          <h4 className="text-sm font-semibold text-[#0F172A]">Phrasing adjustments</h4>
          <ul className="mt-3 space-y-3">
            {feedback.grammarFixes.map((fix, idx) => (
              <li key={idx} className="text-xs leading-relaxed">
                <p className="text-[#64748B] line-through">{fix.original}</p>
                <p className="mt-0.5 font-medium text-[#0F172A]">{fix.improved}</p>
                <p className="mt-0.5 text-[#475569]">{fix.reason}</p>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Filler words */}
      {feedback.fillerWords.length > 0 && (
        <div className="border-t border-[#E5E7EB] pt-4">
          <p className="text-xs text-[#475569]">
            <span className="font-medium text-[#B45309]">Trim filler phrases:</span>{' '}
            {feedback.fillerWords.join(' · ')}
          </p>
        </div>
      )}

      {/* IT Vocabulary Suggestions */}
      {feedback.vocabSuggestions.length > 0 && (
        <div className="border-t border-[#E5E7EB] pt-5">
          <h4 className="text-sm font-semibold text-[#0F172A]">Suggested IT terms</h4>
          <div className="mt-3 divide-y divide-[#E5E7EB]">
            {feedback.vocabSuggestions.map((vocab) => {
              const saved = savedTerms.has(vocab.term.toLowerCase());
              return (
                <div key={vocab.term} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#0F172A]">
                        {vocab.term}
                        <span className="ml-2 font-mono text-xs font-normal text-[#64748B]">
                          {vocab.pronunciation}
                        </span>
                      </p>
                      <p className="mt-0.5 text-xs text-[#64748B]">
                        {vocab.category} · Instead of “{vocab.weakAlternative}”
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={saved}
                      onClick={() => onSaveVocab(vocab, feedback.cefrEstimate, sourceLabel)}
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        saved
                          ? 'text-[#047857]'
                          : 'border border-[#E5E7EB] text-[#0F172A] hover:border-[#0F52BA] hover:text-[#0F52BA]'
                      }`}
                    >
                      {saved ? <BookmarkCheck className="h-3.5 w-3.5" /> : <Bookmark className="h-3.5 w-3.5" />}
                      {saved ? 'Saved' : 'Save'}
                    </button>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#334155]">{vocab.definition}</p>
                  <p className="mt-1 text-xs italic text-[#475569]">“{vocab.nativeExample}”</p>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
