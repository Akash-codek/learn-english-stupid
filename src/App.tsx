import { useEffect, useMemo, useState } from 'react';
import { CoachHomeView } from './components/CoachHomeView';
import { LevelCheckView } from './components/LevelCheckView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { OverviewView } from './components/OverviewView';
import { PersonalSetupView } from './components/PersonalSetupView';
import { ProfileModal } from './components/ProfileModal';
import { RapidFireView } from './components/RapidFireView';
import { ScenariosView } from './components/ScenariosView';
import { TopBar } from './components/TopBar';
import { VocabularyView } from './components/VocabularyView';
import { stopSpeaking } from './lib/speech';
import {
  addVocabItem,
  createEmptyState,
  deleteProfile,
  getActiveProfileId,
  listProfiles,
  loadProfileState,
  mergeLevelCheck,
  saveProfiles,
  saveProfileState,
  setActiveProfileId,
} from './lib/storage';
import type {
  ActiveView,
  CEFRLevel,
  CoachMessage,
  FluencySession,
  LearnerProfile,
  LevelCheckResult,
  UserState,
  VocabSuggestion,
} from './types';

function getInitialBoot(): { profiles: LearnerProfile[]; activeId: string | null; state: UserState | null } {
  const profiles = listProfiles();
  if (profiles.length === 0) {
    return { profiles: [], activeId: null, state: null };
  }
  const storedId = getActiveProfileId();
  const activeId = profiles.some((p) => p.id === storedId) ? storedId! : profiles[0].id;
  setActiveProfileId(activeId);
  return { profiles, activeId, state: loadProfileState(activeId) };
}

export default function App() {
  const [boot] = useState(getInitialBoot);
  const [profiles, setProfiles] = useState<LearnerProfile[]>(boot.profiles);
  const [activeProfileId, setActiveId] = useState<string | null>(boot.activeId);
  const [userState, setUserState] = useState<UserState | null>(boot.state);
  const [creatingProfile, setCreatingProfile] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [activeView, setActiveView] = useState<ActiveView>('coach');

  useEffect(() => {
    if (activeProfileId && userState) {
      saveProfileState(activeProfileId, userState);
    }
  }, [activeProfileId, userState]);

  const savedTerms = useMemo(
    () => new Set((userState?.vocabBank ?? []).map((v) => v.term.toLowerCase())),
    [userState?.vocabBank]
  );

  const targetVocabTerms = useMemo(
    () => (userState?.vocabBank ?? []).filter((v) => !v.mastered).slice(0, 6).map((v) => v.term),
    [userState?.vocabBank]
  );

  const handleAddMemoryNote = (note: string) => {
    const clean = note.trim();
    if (!clean) return;
    setUserState((prev) => {
      if (!prev || prev.memoryNotes.includes(clean)) return prev;
      return { ...prev, memoryNotes: [...prev.memoryNotes, clean].slice(-12) };
    });
  };

  const handleCompleteOnboarding = (profile: LearnerProfile) => {
    const nextProfiles = [...profiles, profile];
    saveProfiles(nextProfiles);
    setActiveProfileId(profile.id);
    const nextState = createEmptyState(profile);
    saveProfileState(profile.id, nextState);
    setProfiles(nextProfiles);
    setActiveId(profile.id);
    setUserState(nextState);
    setCreatingProfile(false);
    setActiveView('coach');
  };

  const handleImportBackup = (importedState: UserState) => {
    if (!importedState.profile) return;
    const profile = importedState.profile;
    const nextProfiles = [...profiles, profile];
    saveProfiles(nextProfiles);
    setActiveProfileId(profile.id);
    saveProfileState(profile.id, importedState);
    setProfiles(nextProfiles);
    setActiveId(profile.id);
    setUserState(importedState);
    setCreatingProfile(false);
    setActiveView('coach');
  };

  const handleSwitchProfile = (profileId: string) => {
    stopSpeaking();
    setActiveProfileId(profileId);
    setActiveId(profileId);
    setUserState(loadProfileState(profileId));
    setActiveView('coach');
  };

  const handleDeleteProfile = (profileId: string) => {
    deleteProfile(profileId);
    const remaining = listProfiles();
    setProfiles(remaining);
    if (activeProfileId === profileId) {
      const next = remaining[0] ?? null;
      setActiveId(next?.id ?? null);
      setUserState(next ? loadProfileState(next.id) : null);
    }
  };

  const handleUpdateProfile = (updated: LearnerProfile) => {
    setProfiles((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    setUserState((prev) =>
      prev
        ? {
            ...prev,
            profile: updated,
            dailyGoalMinutes: updated.dailyGoalMinutes,
          }
        : prev
    );
  };

  const handleNavigate = (view: ActiveView) => {
    stopSpeaking();
    setActiveView(view);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveVocab = (term: VocabSuggestion, level: CEFRLevel, source: string) => {
    setUserState((prev) =>
      prev ? { ...prev, vocabBank: addVocabItem(prev.vocabBank, term, level, source) } : prev
    );
  };

  const handleAddVocabBatch = (terms: VocabSuggestion[], level: CEFRLevel, source: string) => {
    setUserState((prev) => {
      if (!prev) return prev;
      let next = prev.vocabBank;
      for (const term of terms) {
        next = addVocabItem(next, term, level, source);
      }
      return { ...prev, vocabBank: next };
    });
  };

  const handleSessionComplete = (session: FluencySession) => {
    setUserState((prev) =>
      prev
        ? {
            ...prev,
            cefrLevel: prev.cefrLevel ?? session.cefrEstimate,
            sessions: [session, ...prev.sessions].slice(0, 100),
          }
        : prev
    );
  };

  const handleCoachTurnComplete = (params: {
    userMessage: CoachMessage;
    coachMessage: CoachMessage;
    memoryNote: string;
    sessionDelta?: FluencySession;
  }) => {
    setUserState((prev) => {
      if (!prev) return prev;
      const nextMemory =
        params.memoryNote && !prev.memoryNotes.includes(params.memoryNote)
          ? [...prev.memoryNotes, params.memoryNote].slice(-12)
          : prev.memoryNotes;
      return {
        ...prev,
        coachChat: [...prev.coachChat, params.userMessage, params.coachMessage].slice(-60),
        memoryNotes: nextMemory,
        cefrLevel: prev.cefrLevel ?? params.userMessage.feedback?.cefrEstimate ?? null,
        sessions: params.sessionDelta
          ? [params.sessionDelta, ...prev.sessions].slice(0, 100)
          : prev.sessions,
      };
    });
  };

  const handleLevelCheckComplete = (result: LevelCheckResult) => {
    setUserState((prev) => (prev ? mergeLevelCheck(prev, result) : prev));
  };

  if (!userState || !userState.profile || creatingProfile) {
    return (
      <>
        <PersonalSetupView
          onComplete={handleCompleteOnboarding}
          onImportBackup={handleImportBackup}
          onCancel={userState?.profile ? () => setCreatingProfile(false) : undefined}
        />
        <OfflineIndicator />
      </>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F8FA] text-[#0F172A] pb-16 md:pb-0">
      <TopBar
        activeView={activeView}
        profileName={userState.profile.name}
        onNavigate={handleNavigate}
        onOpenProfile={() => setProfileModalOpen(true)}
      />

      <main className="flex-1">
        {activeView === 'coach' && (
          <CoachHomeView
            state={userState}
            savedTerms={savedTerms}
            onNavigate={handleNavigate}
            onCoachTurnComplete={handleCoachTurnComplete}
            onClearCoachChat={() =>
              setUserState((prev) => (prev ? { ...prev, coachChat: [] } : prev))
            }
            onLogSession={handleSessionComplete}
            onSaveVocab={handleSaveVocab}
          />
        )}
        {activeView === 'rapid-fire' && (
          <RapidFireView
            currentLevel={userState.cefrLevel}
            accent={userState.profile.accent}
            recentWeaknesses={userState.memoryNotes}
            targetVocab={targetVocabTerms}
            savedTerms={savedTerms}
            onSaveVocab={handleSaveVocab}
            onSessionComplete={handleSessionComplete}
            onAddMemoryNote={handleAddMemoryNote}
            onNavigate={handleNavigate}
          />
        )}
        {activeView === 'scenarios' && (
          <ScenariosView
            currentLevel={userState.cefrLevel}
            accent={userState.profile.accent}
            recentWeaknesses={userState.memoryNotes}
            targetVocab={targetVocabTerms}
            savedTerms={savedTerms}
            onSaveVocab={handleSaveVocab}
            onSessionComplete={handleSessionComplete}
            onAddMemoryNote={handleAddMemoryNote}
            onNavigate={handleNavigate}
          />
        )}
        {activeView === 'level-check' && (
          <LevelCheckView
            lastResult={userState.lastLevelCheck}
            onComplete={handleLevelCheckComplete}
            onNavigate={handleNavigate}
          />
        )}
        {activeView === 'vocabulary' && (
          <VocabularyView
            vocabBank={userState.vocabBank}
            currentLevel={userState.cefrLevel}
            onToggleMastered={(id) =>
              setUserState((prev) =>
                prev
                  ? {
                      ...prev,
                      vocabBank: prev.vocabBank.map((item) =>
                        item.id === id ? { ...item, mastered: !item.mastered } : item
                      ),
                    }
                  : prev
              )
            }
            onDelete={(id) =>
              setUserState((prev) =>
                prev
                  ? { ...prev, vocabBank: prev.vocabBank.filter((item) => item.id !== id) }
                  : prev
              )
            }
            onAddBatch={handleAddVocabBatch}
            onIncrementPractice={(id) =>
              setUserState((prev) =>
                prev
                  ? {
                      ...prev,
                      vocabBank: prev.vocabBank.map((item) =>
                        item.id === id ? { ...item, practiceCount: item.practiceCount + 1 } : item
                      ),
                    }
                  : prev
              )
            }
          />
        )}
        {activeView === 'progress' && (
          <OverviewView state={userState} onNavigate={handleNavigate} />
        )}
      </main>

      <footer className="mt-10 hidden border-t border-[#E5E7EB] bg-white md:block">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-4 px-6 py-5 text-xs text-[#64748B] lg:px-10">
          <p>Cadence — Private 1-on-1 English coaching for {userState.profile.name}</p>
          <p>Stored privately on this device · Export backup anytime from your profile</p>
        </div>
      </footer>

      {profileModalOpen && (
        <ProfileModal
          activeState={userState}
          allProfiles={profiles}
          onClose={() => setProfileModalOpen(false)}
          onUpdateProfile={handleUpdateProfile}
          onSwitchProfile={handleSwitchProfile}
          onCreateNewProfile={() => setCreatingProfile(true)}
          onDeleteProfile={handleDeleteProfile}
          onImportBackup={handleImportBackup}
        />
      )}

      <OfflineIndicator />
    </div>
  );
}
