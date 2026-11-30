import type { Metadata } from 'next'
import Landing from '../../components/Marketing/Landing'

export const metadata: Metadata = {
  title: 'PennyPig: zero-based budgeting on autopilot',
  description:
    'PennyPig syncs your bank, splits each paycheck the way you planned, and tells you what is safe to spend today.',
}

export default function WelcomePage() {
  return <Landing />
}
