// The "Acasă" tab: the organizer's "right now". Live ops counts and alerts against David's forecast,
// stages at the live clock time, and the night so far. Falls back to forecast-only when /live is offline.
import { Notice, PageTitle, Panel } from '../overview/common'
import AlertsTop from '../overview/AlertsTop'
import DayChart from '../overview/DayChart'
import StagesNow from '../overview/StagesNow'
import StatTiles from '../overview/StatTiles'
import { useOverview } from '../overview/useOverview'

export default function Overview() {
  const d = useOverview()
  return (
    <section className="flex flex-col gap-5">
      <PageTitle title="Acasă" sub={`Situația la ${d.now}, noaptea ${d.festival.data?.demo_night ?? ''}`} />
      {!d.liveUp && (
        <Notice>Live ops offline: numerele de mai jos sunt doar din prognoză. Alertele și numărătorile reale revin când serverul Live ops (port 8000) pornește.</Notice>
      )}
      <StatTiles d={d} />
      <div className="grid gap-5 grid-cols-1 min-[1360px]:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] items-start">
        <StagesNow d={d} />
        <AlertsTop d={d} />
      </div>
      <Panel title="Pe ritmul zilei"
        note={<>Oameni în cele {d.monitored?.size ?? 136} locuri monitorizate, observat față de prognoza lui David, aliniate după ora din seară.{d.forecastDayError && ` Prognoza nu a răspuns: ${d.forecastDayError}`}</>}>
        <DayChart observed={d.liveUp ? d.observedSeries : []} forecast={d.forecastSeries} nowMin={d.nowMin} liveUp={d.liveUp} />
      </Panel>
    </section>
  )
}
