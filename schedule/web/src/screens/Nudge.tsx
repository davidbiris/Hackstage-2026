import { Card, Screen } from '../components/ui'
import NudgeBody from '../components/NudgeBody'
import { useEmbed, useGo } from '../state/AppContext'

/** Standalone render of the Live ops nudge (for /embed/nudge). MOCK until scheduler. */
export default function Nudge() {
  const embed = useEmbed()
  const go = useGo()
  return <Screen title="Alertă" embed={embed}><Card tint><NudgeBody onDone={() => go('favorite', 'tab=mine')} /></Card></Screen>
}

