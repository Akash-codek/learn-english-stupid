import { useRef, useState } from 'react';
import { Download, Plus, Trash2, Upload, X } from 'lucide-react';
import { exportProfileBackup, parseImportedBackup } from '../lib/storage';
import type { AccentCode, LearnerProfile, UserState } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface ProfileModalProps {
  activeState: UserState;
  allProfiles: LearnerProfile[];
  onClose: () => void;
  onUpdateProfile: (profile: LearnerProfile) => void;
  onSwitchProfile: (profileId: string) => void;
  onCreateNewProfile: () => void;
  onDeleteProfile: (profileId: string) => void;
  onImportBackup: (state: UserState) => void;
}

export function ProfileModal({
  activeState,
  allProfiles,
  onClose,
  onUpdateProfile,
  onSwitchProfile,
  onCreateNewProfile,
  onDeleteProfile,
  onImportBackup,
}: ProfileModalProps) {
  const current = activeState.profile!;
  const [name, setName] = useState(current.name);
  const [role, setRole] = useState(current.role);
  const [goal, setGoal] = useState(current.goal);
  const [coachName, setCoachName] = useState<'Maya' | 'Daniel'>(current.coachName);
  const [accent, setAccent] = useState<AccentCode>(current.accent);
  const [dailyGoalMinutes, setDailyGoalMinutes] = useState(current.dailyGoalMinutes);
  const [importError, setImportError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onUpdateProfile({
      ...current,
      name: name.trim(),
      role: role.trim() || 'Software Engineer',
      goal: goal.trim(),
      coachName,
      accent,
      dailyGoalMinutes,
    });
    onClose();
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    try {
      const text = await file.text();
      const imported = parseImportedBackup(text);
      onImportBackup(imported);
      onClose();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Invalid backup file.');
    }
    e.target.value = '';
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#0F172A]/45 p-0 sm:items-center sm:p-4">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-[#E5E7EB] bg-white p-6 shadow-xl sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-4">
          <h2 className="font-display text-xl font-semibold text-[#0F172A]">My Private Profile</h2>
          <button
            type="button"
            aria-label="Close profile settings"
            onClick={onClose}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F1F5F9] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Install as Mobile App */}
        <div className="mt-5 rounded-xl bg-[#F8FAFC] p-4 space-y-2.5">
          <p className="text-xs font-semibold text-[#0F172A]">Use as a mobile or desktop app</p>
          <p className="text-xs leading-relaxed text-[#475569]">
            Install Cadence directly on your phone home screen for one-tap voice practice anytime.
          </p>
          <PWAInstallButton />
        </div>

        {/* Profile Edit Form */}
        <form onSubmit={handleSave} className="mt-6 space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-[#334155]">Name</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-[#CBD5E1] px-3 text-sm focus:border-[#0F52BA]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155]">Role</label>
              <input
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-[#CBD5E1] px-3 text-sm focus:border-[#0F52BA]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#334155]">Personal speaking goal</label>
            <input
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-[#CBD5E1] px-3 text-sm focus:border-[#0F52BA]"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#334155]">Coach</label>
              <select
                value={coachName}
                onChange={(e) => setCoachName(e.target.value as 'Maya' | 'Daniel')}
                className="mt-1 h-10 w-full rounded-lg border border-[#CBD5E1] px-2.5 text-sm focus:border-[#0F52BA]"
              >
                <option value="Maya">Maya</option>
                <option value="Daniel">Daniel</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155]">Accent</label>
              <select
                value={accent}
                onChange={(e) => setAccent(e.target.value as AccentCode)}
                className="mt-1 h-10 w-full rounded-lg border border-[#CBD5E1] px-2.5 text-sm focus:border-[#0F52BA]"
              >
                <option value="en-US">US</option>
                <option value="en-GB">UK</option>
                <option value="en-AU">AU</option>
                <option value="en-IN">IN</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155]">Daily goal</label>
              <select
                value={dailyGoalMinutes}
                onChange={(e) => setDailyGoalMinutes(Number(e.target.value))}
                className="mt-1 h-10 w-full rounded-lg border border-[#CBD5E1] px-2.5 text-sm focus:border-[#0F52BA]"
              >
                <option value={10}>10 min</option>
                <option value={15}>15 min</option>
                <option value={20}>20 min</option>
                <option value={30}>30 min</option>
              </select>
            </div>
          </div>

          <button
            type="submit"
            className="h-10 w-full rounded-lg bg-[#0F52BA] text-sm font-medium text-white hover:bg-[#0A3D8F] cursor-pointer"
          >
            Save Personal Settings
          </button>
        </form>

        {/* Data Ownership / Export-Import */}
        <div className="mt-6 border-t border-[#E5E7EB] pt-5 space-y-3">
          <p className="text-xs font-semibold text-[#0F172A]">Your private data backup</p>
          <p className="text-xs text-[#64748B]">
            Export your progress, vocabulary, and coach memory to move between your phone and laptop.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => exportProfileBackup(activeState)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] px-3 py-2 text-xs font-medium text-[#0F172A] hover:border-[#0F52BA] hover:text-[#0F52BA] cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Export Backup
            </button>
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
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] px-3 py-2 text-xs font-medium text-[#0F172A] hover:border-[#0F52BA] hover:text-[#0F52BA] cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              Import Backup
            </button>
          </div>
          {importError && <p className="text-xs text-[#B91C1C]">{importError}</p>}
        </div>

        {/* Private Profiles on this Device */}
        <div className="mt-6 border-t border-[#E5E7EB] pt-5 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-[#0F172A]">People on this device</p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onCreateNewProfile();
              }}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#0F52BA] hover:text-[#0A3D8F] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Add person
            </button>
          </div>
          <div className="divide-y divide-[#E5E7EB] rounded-lg border border-[#E5E7EB]">
            {allProfiles.map((p) => {
              const isCurrent = p.id === current.id;
              return (
                <div key={p.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (!isCurrent) {
                        onSwitchProfile(p.id);
                        onClose();
                      }
                    }}
                    className="flex-1 text-left cursor-pointer"
                  >
                    <p className="text-sm font-medium text-[#0F172A]">
                      {p.name}
                      {isCurrent && <span className="ml-2 text-xs font-normal text-[#0F52BA]">Active</span>}
                    </p>
                    <p className="text-xs text-[#64748B]">{p.role} · Coach {p.coachName}</p>
                  </button>
                  {allProfiles.length > 1 && (
                    <button
                      type="button"
                      aria-label={`Delete ${p.name}`}
                      onClick={() => onDeleteProfile(p.id)}
                      className="rounded-md p-1.5 text-[#94A3B8] hover:bg-[#FEF2F2] hover:text-[#DC2626] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
