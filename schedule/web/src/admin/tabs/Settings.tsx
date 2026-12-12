// The "Setări și demo" tab: the festival configuration (read only), the demo controls, Live ops
// incidents and the video sources for Creators.
import { admin } from '../api'
import { PageTitle, usePoll } from '../overview/common'
import { AppDemo, ClockControls } from '../settings/DemoControls'
import FestivalCard from '../settings/FestivalCard'
import Incidents from '../settings/Incidents'
import Sources from '../settings/Sources'

export default function Settings() {
  const festival = usePoll(admin.festival, 0)
  const stageName = (id: string | null) => festival.data?.stages.find((s) => s.id === id)?.name ?? id ?? ''
  return (
    <section className="flex flex-col gap-5">
      <PageTitle title="Setări și demo" sub="Controalele demo-ului și configurația festivalului." />
      <div className="grid gap-5 grid-cols-1 min-[1360px]:grid-cols-2 items-start">
        <div className="flex flex-col gap-5 min-w-0">
          <ClockControls />
          <AppDemo />
          <Incidents />
        </div>
        <div className="flex flex-col gap-5 min-w-0">
          <FestivalCard f={festival.data} error={festival.error} />
          <Sources stageName={stageName} />
        </div>
      </div>
    </section>
  )
}
