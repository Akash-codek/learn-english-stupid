import { useCallback, useState } from 'react';
import { CheckCircle2, Circle, Loader2, Plus, Search, Trash2, Volume2 } from 'lucide-react';
import { checkVocabSentence, fetchVocabSuggestions } from '../lib/api';
import { speakText, useSpeechInput } from '../lib/speech';
import type { CEFRLevel, SentenceCheckResult, VocabCategory, VocabItem, VocabSuggestion } from '../types';
import { VoiceControl } from './VoiceControl';

interface VocabularyViewProps {
  vocabBank: VocabItem[];
  currentLevel: CEFRLevel | null;
  onToggleMastered: (id: string) => void;
  onDelete: (id: string) => void;
  onAddBatch: (terms: VocabSuggestion[], level: CEFRLevel, source: string) => void;
  onIncrementPractice: (id: string) => void;
}

const CATEGORIES: Array<'All' | VocabCategory> = [
  'All',
  'Architecture',
  'Incident',
  'Leadership',
  'Code Review',
  'Daily Standup',
  'Everyday Idioms',
];

const SUGGEST_CATEGORIES: VocabCategory[] = [
  'Architecture',
  'Incident',
  'Leadership',
  'Code Review',
  'Daily Standup',
  'Everyday Idioms',
];

export function VocabularyView({
  vocabBank,
  currentLevel,
  onToggleMastered,
  onDelete,
  onAddBatch,
  onIncrementPractice,
}: VocabularyViewProps) {
  const effectiveLevel: CEFRLevel = currentLevel ?? 'B2';
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'learning' | 'mastered'>('all');
  const [categoryFilter, setCategoryFilter] = useState<'All' | VocabCategory>('All');
  const [generateCategory, setGenerateCategory] = useState<VocabCategory>('Architecture');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [practicingId, setPracticingId] = useState<string | null>(null);
  const [sentence, setSentence] = useState('');
  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState<SentenceCheckResult | null>(null);

  const handleVocabTranscript = useCallback((chunk: string) => {
    setSentence((prev) => (prev.trim() ? `${prev.trim()} ${chunk}` : chunk));
  }, []);
  const speech = useSpeechInput(handleVocabTranscript);

  const handleGenerate = async () => {
    setGenerating(true);
    setError(null);
    try {
      const terms = await fetchVocabSuggestions({
        level: effectiveLevel,
        category: generateCategory,
        existingTerms: vocabBank.map((v) => v.term),
      });
      onAddBatch(terms, effectiveLevel, `IT Deck · ${generateCategory}`);
      setCategoryFilter(generateCategory);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate new terms.');
    } finally {
      setGenerating(false);
    }
  };

  const handleCheckSentence = async (item: VocabItem) => {
    const trailing = speech.stop();
    const spoken = `${sentence.trim()}${trailing.trim() ? ` ${trailing.trim()}` : ''}`.trim();
    if (!spoken || checking) return;
    setSentence(spoken);
    setChecking(true);
    setError(null);
    try {
      const res = await checkVocabSentence({
        term: item.term,
        definition: item.definition,
        sentence: spoken,
      });
      setCheckResult(res);
      onIncrementPractice(item.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to check sentence.');
    } finally {
      setChecking(false);
    }
  };

  const filtered = vocabBank.filter((item) => {
    if (statusFilter === 'learning' && item.mastered) return false;
    if (statusFilter === 'mastered' && !item.mastered) return false;
    if (categoryFilter !== 'All' && item.category !== categoryFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        item.term.toLowerCase().includes(q) ||
        item.definition.toLowerCase().includes(q) ||
        item.weakAlternative.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const masteredCount = vocabBank.filter((v) => v.mastered).length;

  return (
    <div className="mx-auto max-w-[1160px] px-6 py-10 lg:px-10 lg:py-12 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="text-sm font-medium text-[#0F52BA]">IT Engineering Vocabulary Bank</p>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-[#0F172A] sm:text-4xl">
            Replace basic phrasing with sharper words.
          </h1>
          <p className="mt-2 text-sm text-[#64748B]">
            {masteredCount} of {vocabBank.length} terms mastered · Saved automatically from Rapid Fire and Roleplays
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Category for new vocabulary"
            value={generateCategory}
            onChange={(e) => setGenerateCategory(e.target.value as VocabCategory)}
            className="h-10 rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#0F172A] focus:border-[#0F52BA]"
          >
            {SUGGEST_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={generating}
            onClick={handleGenerate}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#0F52BA] px-4 text-sm font-medium text-white hover:bg-[#0A3D8F] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            Add 5 {effectiveLevel} Terms
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]">
          {error}
        </div>
      )}

      {/* Search & Filters */}
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="relative w-full md:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search terms or weak phrases…"
            className="h-10 w-full rounded-lg border border-[#CBD5E1] bg-white pr-3.5 pl-10 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0F52BA]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-lg bg-[#F1F5F9] p-1">
            {([
              ['all', 'All'],
              ['learning', 'To Practice'],
              ['mastered', 'Mastered'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === key ? 'bg-white text-[#0F172A] shadow-sm' : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'All' | VocabCategory)}
            className="h-9 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#334155] focus:border-[#0F52BA]"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c === 'All' ? 'All categories' : c}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Vocabulary List */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-[#E5E7EB] bg-white px-6 py-12 text-center">
          <p className="font-display text-lg font-semibold text-[#0F172A]">No matching terms</p>
          <p className="mt-1 text-sm text-[#64748B]">Try clearing your search or generate 5 fresh IT engineering terms above.</p>
        </div>
      ) : (
        <div className="divide-y divide-[#E5E7EB] rounded-xl border border-[#E5E7EB] bg-white">
          {filtered.map((item) => {
            const isPracticing = practicingId === item.id;
            return (
              <div key={item.id} className="p-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-2.5">
                      <h2 className="font-display text-xl font-semibold text-[#0F172A]">{item.term}</h2>
                      <span className="font-mono text-xs text-[#64748B]">{item.pronunciation}</span>
                      <button
                        type="button"
                        aria-label={`Listen to ${item.term}`}
                        onClick={() => speakText(`${item.term}. ${item.nativeExample}`)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#0F52BA] hover:text-[#0A3D8F] cursor-pointer"
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                        Listen
                      </button>
                    </div>
                    <p className="mt-1 text-xs text-[#64748B]">
                      {item.category} · {item.level} · {item.mastered ? 'Mastered' : 'To practice'}
                      {item.practiceCount > 0 ? ` · Practiced ${item.practiceCount}×` : ''}
                    </p>
                    <p className="mt-2.5 text-sm leading-relaxed text-[#334155]">{item.definition}</p>

                    <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="rounded-lg bg-[#F8FAFC] p-3">
                        <p className="text-[11px] font-medium text-[#64748B]">Instead of saying</p>
                        <p className="mt-1 text-xs text-[#475569] line-through">“{item.weakAlternative}”</p>
                      </div>
                      <div className="rounded-lg bg-[#EFF6FF] p-3">
                        <p className="text-[11px] font-medium text-[#0F52BA]">Native engineer usage</p>
                        <p className="mt-1 text-xs leading-relaxed text-[#0F172A]">“{item.nativeExample}”</p>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        if (isPracticing) {
                          setPracticingId(null);
                          setCheckResult(null);
                          setSentence('');
                        } else {
                          setPracticingId(item.id);
                          setCheckResult(null);
                          setSentence('');
                        }
                      }}
                      className="rounded-lg border border-[#CBD5E1] px-3 py-1.5 text-xs font-medium text-[#0F172A] hover:border-[#0F52BA] hover:text-[#0F52BA] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {isPracticing ? 'Close' : 'Practice'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleMastered(item.id)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                        item.mastered
                          ? 'border-[#047857] bg-[#ECFDF5] text-[#047857]'
                          : 'border-[#CBD5E1] text-[#334155] hover:border-[#047857] hover:text-[#047857]'
                      }`}
                    >
                      {item.mastered ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Circle className="h-3.5 w-3.5" />}
                      {item.mastered ? 'Mastered' : 'Mark Mastered'}
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${item.term}`}
                      onClick={() => onDelete(item.id)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#94A3B8] hover:bg-[#FEF2F2] hover:text-[#DC2626] cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Inline Voice Sentence Practice */}
                {isPracticing && (
                  <div className="mt-5 border-t border-[#E5E7EB] pt-5 space-y-3">
                    <p className="text-xs font-medium text-[#0F172A]">
                      Say one realistic sentence aloud using <span className="text-[#0F52BA]">{item.term}</span>:
                    </p>
                    <VoiceControl
                      transcript={sentence}
                      interimText={speech.interimText}
                      isListening={speech.isListening}
                      supported={speech.supported}
                      busy={checking}
                      busyLabel="Checking usage…"
                      error={speech.error}
                      idleLabel="Speak Sentence"
                      submitLabel="Check Usage"
                      onStart={speech.start}
                      onStop={() => {
                        const trailing = speech.stop();
                        if (trailing) {
                          setSentence((prev) => (prev.trim() ? `${prev.trim()} ${trailing}` : trailing));
                        }
                      }}
                      onClear={() => {
                        speech.stop();
                        setSentence('');
                      }}
                      onSubmit={() => handleCheckSentence(item)}
                      compact
                    />

                    {checkResult && (
                      <div className="rounded-lg bg-[#F8FAFC] p-4 space-y-1.5 text-xs">
                        <p className="font-semibold text-[#0F172A]">
                          <span className={checkResult.usedCorrectly ? 'text-[#047857]' : 'text-[#B45309]'}>
                            {checkResult.usedCorrectly ? 'Used accurately' : 'Needs adjustment'}
                          </span>
                          <span className="mx-2 text-[#CBD5E1]">·</span>
                          <span className="font-mono tabular-nums">{checkResult.score}/100</span>
                        </p>
                        <p className="text-[#334155]">{checkResult.feedback}</p>
                        <p className="text-[#0F172A]">
                          <span className="font-medium">Polished:</span> “{checkResult.polishedSentence}”
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
