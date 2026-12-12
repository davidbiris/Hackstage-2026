// "Surse video" inside Creators: upload a set for David's clipper, then the same list as Setări și demo
// (GET /api/admin/sources), with stage names.
import { admin } from '../api'
import { usePoll } from '../overview/common'
import Sources from '../settings/Sources'
import ClipperUpload from './ClipperUpload'

export default function CreatorSources() {
  const festival = usePoll(admin.festival, 0)
  const stageName = (id: string | null) => festival.data?.stages.find((s) => s.id === id)?.name ?? id ?? ''
  return (
    <div className="grid gap-5">
      <ClipperUpload stageName={stageName} />
      <Sources stageName={stageName} />
    </div>
  )
}
