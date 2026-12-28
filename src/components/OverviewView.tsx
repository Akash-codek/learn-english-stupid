import { ArrowRight, Mic } from 'lucide-react';
import { HERO_STUDIO_IMAGE } from '../data/scenarios';
import {
  computeAverageScore,
  computeDailyMinutesToday,
  computeFourteenDayTrend,
  computeStreak,
} from '../lib/storage';
import type { ActiveView, UserState } from '../types';

interface OverviewViewProps {
  state: UserState;
  onNavigate: (view: ActiveView) => void;
}

export function OverviewView({ state, onNavigate }: OverviewViewProps) {
  const streak = computeStreak(state.sessions);
  const avgScore = computeAverageScore(state.sessions);
  const minutesToday = computeDailyMinutesToday(state.sessions);
  const goalPct = Math.min(100, Math.round((minutesToday / state.dailyGoalMinutes) * 100));
  const masteredCount = state.vocabBank.filter((v) => v.mastered).length;
  const trendPoints = computeFourteenDayTrend(state.sessions);
  const activePoints = trendPoints
    .map((p, idx) => ({ ...p, idx }))
    .filter((p): p is typeof p & { score: number } => p.score !== null);

  const chartW = 640;
  const chartH = 190;
  const padL = 36;
  const padR = 16;
  const padT = 16;
  const padB = 30;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const getX = (idx: number) => padL + (idx / (trendPoints.length - 1)) * plotW;
  const getY = (score: number) => padT + ((100 - score) / 100) * plotH;

  const linePath = activePoints
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${getX(p.idx).toFixed(1)} ${getY(p.score).toFixed(1)}`)
    .join(' ');

  return (
    <div className="mx-auto max-w-[1280px] px-6 py-10 lg:px-10 lg:py-12 space-y-12">
      {/* Hero Split */}
      <section className="grid grid-cols-1 items-stretch gap-8 lg:grid-cols-12">
        <div className="flex flex-col justify-between lg:col-span-6 lg:py-4">
          <div>
            <p className="text-sm font-medium text-[#0F52BA]">
              Daily English studio for IT engineers
            </p>
            <h1 className="mt-3 font-display text-[clamp(2.25rem,4vw,3.5rem)] font-semibold leading-[1.08] tracking-tight text-[#0F172A]">
              Speak like a native engineer, every day.
            </h1>
            <p className="mt-5 max-w-[54ch] text-base leading-relaxed text-[#475569]">
              Practice rapid-fire interview questions, realistic team roleplays, and sharper technical phrasing with instant native-level feedback tailored to your current CEFR level.
            </p>
          </div>

          <div className="mt-8 space-y-6">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('rapid-fire')}
                className="inline-flex items-center gap-2 rounded-lg bg-[#0F52BA] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#0A3D8F] whitespace-nowrap shrink-0 cursor-pointer"
              >
                Start Rapid Fire
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('level-check')}
                className="inline-flex items-center gap-2 rounded-lg border border-[#CBD5E1] bg-white px-5 py-2.5 text-sm font-medium text-[#0F172A] transition-colors hover:border-[#0F52BA] hover:text-[#0F52BA] whitespace-nowrap shrink-0 cursor-pointer"
              >
                {state.cefrLevel ? 'Retake Level Check' : 'Check My CEFR Level'}
              </button>
            </div>

            <div className="max-w-md pt-2">
              <div className="flex items-baseline justify-between text-xs">
                <span className="font-medium text-[#334155]">Today’s practice goal</span>
                <span className="font-mono tabular-nums text-[#64748B]">
                  {minutesToday} / {state.dailyGoalMinutes} min ({goalPct}%)
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#E5E7EB]">
                <div
                  className="h-full rounded-full bg-[#0F52BA] transition-all duration-300"
                  style={{ width: `${goalPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-6">
          <div className="relative h-full min-h-[280px] overflow-hidden rounded-xl border border-[#E5E7EB] bg-[#E2E8F0]">
            <img
              src={HERO_STUDIO_IMAGE}
              alt="Quiet sunlit speaking studio desk with a studio microphone and notebook"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover lg:h-full"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0F172A]/80 via-[#0F172A]/20 to-transparent" />
            <div className="absolute right-0 bottom-0 left-0 flex items-end justify-between gap-4 p-6 text-white">
              <div>
                <p className="text-xs text-white/80">Next recommended session</p>
                <p className="mt-1 font-display text-xl font-semibold">
                  {state.cefrLevel ? '10-Question Rapid Fire Drill' : '5-Prompt CEFR Level Check'}
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-white/90 whitespace-nowrap shrink-0">
                <Mic className="h-3.5 w-3.5" />
                Voice + Text
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* 4-column KPI Strip */}
      <section className="grid grid-cols-2 border-y border-[#E5E7EB] py-7 md:grid-cols-4">
        <div className="pr-6 md:border-r md:border-[#E5E7EB]">
          <p className="text-xs font-medium text-[#64748B]">Current level</p>
          <p className="mt-2 font-display text-3xl font-semibold tabular-nums text-[#0F172A]">
            {state.cefrLevel ?? 'Unrated'}
          </p>
          <p className="mt-1 text-xs text-[#64748B]">
            {state.cefrLevel ? 'Calibrated from diagnostic' : 'Take 8-min Level Check'}
          </p>
        </div>

        <div className="pl-6 md:px-6 md:border-r md:border-[#E5E7EB]">
          <p className="text-xs font-medium text-[#64748B]">Recent fluency score</p>
          <p className="mt-2 font-display text-3xl font-semibold tabular-nums text-[#0F172A]">
            {avgScore !== null ? avgScore : '—'}
            {avgScore !== null && <span className="ml-1 text-base font-normal text-[#64748B]">/ 100</span>}
          </p>
          <p className="mt-1 text-xs text-[#64748B]">
            {state.sessions.length > 0 ? `Across last ${Math.min(7, state.sessions.length)} sessions` : 'No sessions logged yet'}
          </p>
        </div>

        <div className="mt-6 pr-6 md:mt-0 md:px-6 md:border-r md:border-[#E5E7EB]">
          <p className="text-xs font-medium text-[#64748B]">Daily streak</p>
          <p className="mt-2 font-display text-3xl font-semibold tabular-nums text-[#0F172A]">
            {streak}
            <span className="ml-1.5 text-base font-normal text-[#64748B]">{streak === 1 ? 'day' : 'days'}</span>
          </p>
          <p className="mt-1 text-xs text-[#64748B]">
            {minutesToday > 0 ? 'Logged today' : 'Practice today to build streak'}
          </p>
        </div>

        <div className="mt-6 pl-6 md:mt-0">
          <p className="text-xs font-medium text-[#64748B]">IT vocabulary bank</p>
          <p className="mt-2 font-display text-3xl font-semibold tabular-nums text-[#0F172A]">
            {masteredCount}
            <span className="ml-1 text-base font-normal text-[#64748B]">/ {state.vocabBank.length}</span>
          </p>
          <p className="mt-1 text-xs text-[#64748B]">Terms marked mastered</p>
        </div>
      </section>

      {/* Two-zone Trend & Action Plan */}
      <section className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Left: Daily Fluency Trend + Recent History */}
        <div className="space-y-8 lg:col-span-7">
          <div className="rounded-xl border border-[#E5E7EB] bg-white p-6">
            <div className="flex items-baseline justify-between gap-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#0F172A]">Daily fluency trend</h2>
                <p className="mt-1 text-xs text-[#64748B]">14-day rolling average from completed drills and roleplays</p>
              </div>
              <span className="font-mono text-xs tabular-nums text-[#64748B]">
                {state.sessions.length} {state.sessions.length === 1 ? 'session' : 'sessions'}
              </span>
            </div>

            <div className="mt-6 overflow-x-auto">
              <svg
                viewBox={`0 0 ${chartW} ${chartH}`}
                className="w-full min-w-[440px]"
                role="img"
                aria-label="14-day English fluency score chart"
              >
                {[0, 25, 50, 75, 100].map((tick) => (
                  <g key={tick}>
                    <line
                      x1={padL}
                      x2={chartW - padR}
                      y1={getY(tick)}
                      y2={getY(tick)}
                      stroke="#E5E7EB"
                      strokeDasharray={tick === 0 ? undefined : '3 3'}
                    />
                    <text
                      x={padL - 8}
                      y={getY(tick) + 4}
                      textAnchor="end"
                      className="fill-[#64748B] font-mono text-[10px]"
                    >
                      {tick}
                    </text>
                  </g>
                ))}

                {activePoints.length >= 2 && (
                  <path
                    d={linePath}
                    fill="none"
                    stroke="#0F52BA"
                    strokeWidth="2.25"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}

                {activePoints.map((p) => (
                  <g key={p.date}>
                    <circle cx={getX(p.idx)} cy={getY(p.score)} r="4" fill="#0F52BA" />
                    <title>{`${p.label}: ${p.score}/100 (${p.sessionsCount} session${p.sessionsCount > 1 ? 's' : ''})`}</title>
                  </g>
                ))}

                {[0, 4, 8, 13].map((idx) => (
                  <text
                    key={idx}
                    x={getX(idx)}
                    y={chartH - 8}
                    textAnchor={idx === 0 ? 'start' : idx === 13 ? 'end' : 'middle'}
                    className="fill-[#64748B] font-mono text-[10px]"
                  >
                    {trendPoints[idx]?.label}
                  </text>
                ))}
              </svg>
            </div>

            {activePoints.length === 0 && (
              <p className="mt-2 text-xs text-[#64748B]">
                Complete a Level Check, Rapid Fire drill, or Roleplay to plot your first daily fluency data point.
              </p>
            )}
          </div>

          {/* Recent sessions */}
          <div>
            <h2 className="font-display text-lg font-semibold text-[#0F172A]">Recent sessions</h2>
            {state.sessions.length === 0 ? (
              <div className="mt-4 border-t border-[#E5E7EB] py-8 text-sm text-[#64748B]">
                No completed practice sessions yet. Your daily scores, grammar trends, and takeaways will appear here after your first drill.
              </div>
            ) : (
              <div className="mt-3 divide-y divide-[#E5E7EB] border-y border-[#E5E7EB]">
                {state.sessions.slice(0, 6).map((session) => (
                  <div key={session.id} className="flex items-start justify-between gap-4 py-4">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#0F172A]">{session.title}</p>
                      <p className="mt-0.5 text-xs text-[#64748B]">
                        {session.date} · {session.durationMinutes} min · {session.cefrEstimate} band
                      </p>
                      <p className="mt-1.5 text-xs text-[#475569]">{session.topTakeaway}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-mono text-base font-medium tabular-nums text-[#0F172A]">{session.score}</p>
                      <p className="text-[11px] text-[#64748B]">score</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Recommended Practice Modules / 7-day plan */}
        <div className="space-y-8 lg:col-span-5">
          <div className="rounded-xl border border-[#E5E7EB] bg-white p-6">
            <h2 className="font-display text-lg font-semibold text-[#0F172A]">
              {state.lastLevelCheck ? 'Your 7-day improvement plan' : 'Start your daily routine'}
            </h2>
            <p className="mt-1 text-xs text-[#64748B]">
              {state.lastLevelCheck
                ? `Tailored to your ${state.lastLevelCheck.cefrLevel} diagnostic · 10–15 min/day`
                : 'Short focused speaking blocks compound fluency faster than passive reading.'}
            </p>

            {state.lastLevelCheck && state.lastLevelCheck.sevenDayPlan.length > 0 ? (
              <div className="mt-5 divide-y divide-[#E5E7EB]">
                {state.lastLevelCheck.sevenDayPlan.slice(0, 5).map((item) => (
                  <div key={item.day} className="flex items-start justify-between gap-4 py-3.5 first:pt-0 last:pb-0">
                    <div>
                      <p className="text-xs font-medium text-[#0F52BA]">
                        Day {item.day} · {item.durationMinutes} min
                      </p>
                      <p className="mt-0.5 text-sm font-semibold text-[#0F172A]">{item.title}</p>
                      <p className="mt-0.5 text-xs text-[#475569]">{item.focus}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate(
                          item.exerciseType === 'roleplay'
                            ? 'scenarios'
                            : item.exerciseType === 'vocabulary'
                            ? 'vocabulary'
                            : 'rapid-fire'
                        )
                      }
                      className="text-xs font-medium text-[#0F172A] hover:text-[#0F52BA] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Practice
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="mt-5 divide-y divide-[#E5E7EB]">
                {[
                  {
                    step: '01. Calibrate baseline',
                    title: 'Take the 5-prompt Level Check',
                    desc: 'Find your exact CEFR band (A2–C2) and get a custom 7-day plan.',
                    action: 'Start check',
                    target: 'level-check' as ActiveView,
                  },
                  {
                    step: '02. Think on your feet',
                    title: 'Rapid Fire 10–20 questions',
                    desc: 'Answer under gentle time pressure with instant native rewrites and IT vocabulary.',
                    action: 'Open drill',
                    target: 'rapid-fire' as ActiveView,
                  },
                  {
                    step: '03. Real workplace tone',
                    title: 'Native partner roleplay',
                    desc: 'Practice standups, system design debates, incidents, and interviews.',
                    action: 'Pick scenario',
                    target: 'scenarios' as ActiveView,
                  },
                  {
                    step: '04. Upgrade word choice',
                    title: 'Build your IT vocabulary bank',
                    desc: 'Save sharper collocations and test them inside your own spoken sentences.',
                    action: 'View terms',
                    target: 'vocabulary' as ActiveView,
                  },
                ].map((row) => (
                  <div key={row.step} className="flex items-start justify-between gap-4 py-4 first:pt-0 last:pb-0">
                    <div>
                      <p className="text-xs font-medium text-[#64748B]">{row.step}</p>
                      <p className="mt-0.5 text-sm font-semibold text-[#0F172A]">{row.title}</p>
                      <p className="mt-1 text-xs leading-relaxed text-[#475569]">{row.desc}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate(row.target)}
                      className="text-xs font-medium text-[#0F52BA] hover:text-[#0A3D8F] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {row.action}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
