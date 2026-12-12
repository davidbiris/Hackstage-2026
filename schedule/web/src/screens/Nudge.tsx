import { Card, Screen } from '../components/ui'
import NudgeBody from '../components/NudgeBody'
import { useEmbed, useGo } from '../state/AppContext'

/** Standalone render of the Live ops nudge (for /embed/nudge): the top live alert, or the mock while offline. */
export default function Nudge() {
  const embed = useEmbed()
  const go = useGo()
  return <Screen title="Alertă" embed={embed}><Card tint><NudgeBody onDone={(to) => go(to?.screen ?? 'favorite', to ? to.query : 'tab=mine')} /></Card></Screen>
}

