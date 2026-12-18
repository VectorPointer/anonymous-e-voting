import type { ElectionState } from '../../types'

export interface LandingNavItem
{
  href: string
  label: string
}

export interface LandingFeature
{
  eyebrow: string
  title: string
  description: string
}

export interface LandingProcessStep
{
  id: string
  title: string
  description: string
  state: ElectionState
}

export const LANDING_NAV_ITEMS = [
  { href: '#features', label: 'Features' },
  { href: '#how-it-works', label: 'How it works' },
] satisfies readonly LandingNavItem[]

export const LANDING_FEATURES = [
  {
    eyebrow: 'Access control',
    title: 'Gate access with exact rules',
    description: 'Use a curated CSV roster so only the intended group can enter.',
  },
  {
    eyebrow: 'Shared workspace',
    title: 'Run the election with clear roles',
    description: 'Managers and auditors stay in the same workspace with a simpler operational view.',
  },
  {
    eyebrow: 'Auditability',
    title: 'Keep the flow verifiable',
    description: 'State transitions keep the path from setup to publication explicit and easier to review.',
  },
] satisfies readonly LandingFeature[]

export const LANDING_PROCESS_STEPS = [
  {
    id: '01',
    title: 'Configure the election',
    description: 'Set options, dates, roles and the roster-based access flow in one place.',
    state: 'SETUP',
  },
  {
    id: '02',
    title: 'Validate participants and open voting',
    description: 'Registration and voting stay restricted through the approved CSV census.',
    state: 'VOTING',
  },
  {
    id: '03',
    title: 'Close, tally and publish',
    description: 'Finish with a readable result that stays clear for teams, voters and auditors.',
    state: 'CLOSED',
  },
] satisfies readonly LandingProcessStep[]
