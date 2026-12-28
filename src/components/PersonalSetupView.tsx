import { useRef, useState } from 'react';
import { ArrowRight, Upload } from 'lucide-react';
import { HERO_STUDIO_IMAGE } from '../data/scenarios';
import { parseImportedBackup } from '../lib/storage';
import type { AccentCode, LearnerProfile, UserState } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface PersonalSetupViewProps {
  onComplete: (profile: LearnerProfile) => void;
  onImportBackup: (state: UserState) => void;
  onCancel?: () => void;
}

const ACCENTS: Array<{ code: AccentCode; label: string }> = [
  { code: 'en-US', label: 'American (US)' },
  { code: 'en-GB', label: 'British (UK)' },
  { code: 'en-AU', label: 'Australian (AU)' },
  { code: 'en-IN', label: 'Indian (IN)' },
];

const GOALS = [
  'Speak confidently in technical interviews',
  'Give clear daily standups & stakeholder updates',
  'Sound natural in everyday team conversations',
  'Lead architecture & code review discussions',
];

export function PersonalSetupView({ onComplete, onImportBackup, onCancel }: PersonalSetupViewProps) {
  const [name, setName] = useState('');
  const [role, setRole] = useState('Software Engineer');
  const [nativeLanguage, setNativeLanguage] = useState('');
  const [goal, setGoal] = useState(GOALS[0]);
  const [coachName, setCoachName] = useState<'Maya' | 'Daniel'>('Maya');
  const [accent, setAccent] = useState<AccentCode>('en-US');
  const [dailyGoalMinutes, setDailyGoalMinutes] = useState(15);
  const [importError, setImportError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onComplete({
      id: `p-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: name.trim(),
      role: role.trim() || 'Software Engineer',
      nativeLanguage: nativeLanguage.trim(),
      goal: goal.trim() || GOALS[0],
      coachName,
      accent,
      dailyGoalMinutes,
      createdAt: new Date().toISOString(),
    });
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    try {
      const text = await file.text();
      const importedState = parseImportedBackup(text);
      onImportBackup(importedState);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Could not read backup file.');
    }
    e.target.value = '';
  };

  return (
    <div className="min-h-screen bg-[#F7F8FA] px-4 py-8 sm:px-6 lg:py-12">
      <div className="mx-auto grid max-w-[1040px] grid-cols-1 overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white lg:grid-cols-12">
        {/* Left Visual Column */}
        <div className="relative hidden flex-col justify-between bg-[#0F172A] p-8 text-white lg:col-span-5 lg:flex">
          <img
            src={HERO_STUDIO_IMAGE}
            alt="Quiet personal speaking desk with studio microphone"
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full object-cover opacity-35"
          />
          <div className="relative">
            <p className="font-display text-2xl font-bold tracking-tight">Cadence</p>
            <h1 className="mt-8 font-display text-3xl font-semibold leading-tight">
              Your private one-to-one English coach.
            </h1>
            <p className="mt-4 text-sm leading-relaxed text-white/85">
              This space belongs solely to you. Your tutor remembers your role, speaking habits, saved IT terms, and daily fluency trend privately on this device—with no shared feed or clutter.
            </p>
          </div>
          <div className="relative space-y-3 pt-8 text-xs text-white/80">
            <p>Works on desktop, iPhone, and Android — install directly to your home screen like a mobile app.</p>
          </div>
        </div>

        {/* Right Personal Form */}
        <div className="p-6 sm:p-10 lg:col-span-7">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="font-display text-lg font-bold text-[#0F172A] lg:hidden">Cadence</p>
              <h2 className="mt-1 font-display text-2xl font-semibold text-[#0F172A] sm:text-3xl lg:mt-0">
                Introduce yourself to your coach
              </h2>
              <p className="mt-1.5 text-sm text-[#64748B]">
                Takes 20 seconds. Saved privately in your browser so you own your data.
              </p>
            </div>
            {onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="text-sm font-medium text-[#64748B] hover:text-[#0F172A] whitespace-nowrap shrink-0 cursor-pointer"
              >
                Cancel
              </button>
            )}
          </div>

          <form onSubmit={handleSubmit} className="mt-7 space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="p-name" className="block text-xs font-medium text-[#334155]">
                  Your first name
                </label>
                <input
                  id="p-name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Aryan"
                  className="mt-1.5 h-11 w-full rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3.5 text-sm text-[#0F172A] focus:border-[#0F52BA] focus:bg-white"
                />
              </div>
              <div>
                <label htmlFor="p-role" className="block text-xs font-medium text-[#334155]">
                  Your role or field
                </label>
                <input
                  id="p-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  placeholder="e.g. Backend Engineer"
                  className="mt-1.5 h-11 w-full rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3.5 text-sm text-[#0F172A] focus:border-[#0F52BA] focus:bg-white"
                />
              </div>
            </div>

            <div>
              <label htmlFor="p-lang" className="block text-xs font-medium text-[#334155]">
                Native language <span className="text-[#94A3B8]">(optional — helps spot phrasing transfers)</span>
              </label>
              <input
                id="p-lang"
                value={nativeLanguage}
                onChange={(e) => setNativeLanguage(e.target.value)}
                placeholder="e.g. Hindi, Marathi, Spanish, Mandarin"
                className="mt-1.5 h-11 w-full rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3.5 text-sm text-[#0F172A] focus:border-[#0F52BA] focus:bg-white"
              />
            </div>

            <div>
              <label htmlFor="p-goal" className="block text-xs font-medium text-[#334155]">
                Your personal speaking goal
              </label>
              <select
                id="p-goal"
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                className="mt-1.5 h-11 w-full rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3.5 text-sm text-[#0F172A] focus:border-[#0F52BA] focus:bg-white"
              >
                {GOALS.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <p className="text-xs font-medium text-[#334155]">Your 1-on-1 coach</p>
                <div className="mt-1.5 grid grid-cols-2 gap-2">
                  {(['Maya', 'Daniel'] as const).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setCoachName(c)}
                      className={`h-11 rounded-lg border text-sm font-medium transition-colors cursor-pointer ${
                        coachName === c
                          ? 'border-[#0F52BA] bg-[#EFF6FF] text-[#0F52BA]'
                          : 'border-[#E5E7EB] bg-white text-[#334155] hover:border-[#94A3B8]'
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="p-accent" className="block text-xs font-medium text-[#334155]">
                  Voice accent
                </label>
                <select
                  id="p-accent"
                  value={accent}
                  onChange={(e) => setAccent(e.target.value as AccentCode)}
                  className="mt-1.5 h-11 w-full rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3.5 text-sm text-[#0F172A] focus:border-[#0F52BA] focus:bg-white"
                >
                  {ACCENTS.map((a) => (
                    <option key={a.code} value={a.code}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-[#334155]">Daily goal</p>
              <div className="mt-1.5 inline-flex rounded-lg bg-[#F1F5F9] p-1">
                {[10, 15, 20].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setDailyGoalMinutes(m)}
                    className={`rounded-md px-4 py-1.5 text-xs font-medium tabular-nums cursor-pointer ${
                      dailyGoalMinutes === m ? 'bg-white text-[#0F172A] shadow-sm' : 'text-[#475569]'
                    }`}
                  >
                    {m} min / day
                  </button>
                ))}
              </div>
            </div>

            <button
              type="submit"
              className="mt-2 inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#0F52BA] text-sm font-medium text-white transition-colors hover:bg-[#0A3D8F] cursor-pointer"
            >
              Meet {coachName} &amp; Start Talking
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E7EB] pt-5">
            <input
              ref={fileRef}
              type="file"
              accept="application/json"
              onChange={handleImport}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#475569] hover:text-[#0F52BA] cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              Restore from backup file
            </button>
            <PWAInstallButton compact />
          </div>
          {importError && <p className="mt-2 text-xs text-[#B91C1C]">{importError}</p>}
        </div>
      </div>
    </div>
  );
}
