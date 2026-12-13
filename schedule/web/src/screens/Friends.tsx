import { useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ChevronRight, Merge, Split, UserPlus, X } from 'lucide-react'
import { api } from '../api/client'
import { useQuery } from '../api/query'
import type { User } from '../api/types'
import { Avatar, Button, Card, Chip, Heading, Screen, Segmented, StateBox } from '../components/ui'
import Sheet from '../components/Sheet'
import { groupPlan, hourLabel, spansOf, timeRange, whereAt, type Span } from '../lib/plan'
import { toMin } from '../lib/time'
import { useApp, useEmbed, useFriendFavs, useGo, useUsers, useWorld, firstName } from '../state/AppContext'
import { useNow } from '../state/LiveClock'

type Tab = 'friends' | 'groups'

export default function Friends() {
  const embed = useEmbed()
  const [q, setQ] = useSearchParams()
  const tab: Tab = q.get('tab') === 'groups' ? 'groups' : 'friends'
  const setTab = (v: Tab) => setQ((p) => { const n = new URLSearchParams(p); n.set('tab', v); return n }, { replace: true })
  return (
    <Screen title="Prieteni" embed={embed}>
      <Segmented options={[{ id: 'friends' as Tab, label: 'Prieteni' }, { id: 'groups' as Tab, label: 'Grupuri' }]} value={tab} onChange={setTab} />
      {tab === 'friends' ? <FriendList /> : <Groups />}
    </Screen>
  )
}

const outline = { borderRadius: 999, border: '1px solid color-mix(in srgb, var(--text) 40%, transparent)' }
const filled = { borderRadius: 999, background: 'var(--accent)', color: 'var(--on-accent)' }
const redOutline = { borderRadius: 999, border: '1px solid var(--red)', color: 'var(--red)' }

function Btn({ children, onClick, style = outline, className = '' }: { children: React.ReactNode; onClick: () => void; style?: React.CSSProperties; className?: string }) {
  return <button onClick={(e) => { e.stopPropagation(); onClick() }} className={`tap h-9 px-4 text-[13px] font-head shrink-0 ${className}`} style={style}>{children}</button>
}
const Label = ({ children }: { children: React.ReactNode }) => <span className="text-[13px] shrink-0" style={{ color: 'var(--text-2)' }}>{children}</span>

export function AvatarStack({ ids, size = 30 }: { ids: string[]; size?: number }) {
  return <div className="flex">{ids.slice(0, 5).map((id, i) => <span key={id} style={{ marginLeft: i ? -size / 3 : 0, borderRadius: '50%', boxShadow: '0 0 0 2px var(--surface)' }}><Avatar id={id} size={size} /></span>)}</div>
}

/** Sheet: name + pick friends, creates a group. */
function CreateGroupSheet({ open, onClose, preselect, onCreated }: { open: boolean; onClose: () => void; preselect?: string; onCreated?: (gid: string) => void }) {
  const { friendsQ, createGroup } = useApp()
  const [name, setName] = useState('')
  const [picked, setPicked] = useState<string[]>(preselect ? [preselect] : [])
  const [busy, setBusy] = useState(false)
  const friends = friendsQ.data?.friends ?? []
  const done = async () => {
    if (busy) return
    setBusy(true)
    const g = await createGroup(name, picked)
    setBusy(false)
    if (!g) return
    setName(''); setPicked(preselect ? [preselect] : []); onClose(); onCreated?.(g.id)
  }
  return (
    <Sheet open={open} onClose={onClose}>
      <h3 className="font-head m-0 mb-3" style={{ fontSize: 22 }}><span style={{ color: 'var(--accent-text)' }}>Creează</span> grup</h3>
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Numele grupului" maxLength={40} className="w-full px-4 h-[52px] mb-3 bg-transparent outline-none" style={{ background: 'var(--surface-2)', borderRadius: 16, color: 'var(--text)' }} />
      <div className="text-[15px] mb-1" style={{ color: 'var(--text-2)' }}>Alege prieteni</div>
      {friends.length === 0 && <div className="py-3" style={{ color: 'var(--text-2)' }}>Nu ai încă prieteni de adăugat.</div>}
      {friends.map((f) => {
        const on = picked.includes(f.id)
        return (
          <button key={f.id} onClick={() => setPicked(on ? picked.filter((x) => x !== f.id) : [...picked, f.id])} className="w-full flex items-center gap-3 py-3 text-left" style={{ borderTop: '1px solid var(--border)' }}>
            <Avatar id={f.id} size={36} /><span className="flex-1">{f.name}</span>
            <span className="h-8 px-3 grid place-items-center text-[13px] font-head" style={{ ...outline, background: on ? 'var(--accent)' : 'transparent', color: on ? 'var(--on-accent)' : 'var(--text)' }}>{on ? 'Ales' : 'Alege'}</span>
          </button>
        )
      })}
      <div className="mt-4"><Button onClick={done}>{busy ? 'Se creează…' : 'Creează'}</Button></div>
    </Sheet>
  )
}

/** Plain-text label naming the groups you share with this friend. Renders nothing when none. */
export function SharedGroups({ friendId, className = '' }: { friendId: string; className?: string }) {
  const { groupsOf } = useApp()
  const names = groupsOf(friendId).map((g) => g.name)
  if (!names.length) return null
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} și ${names[names.length - 1]}`
  return (
    <div className={`text-[14px] ${className}`} style={{ color: 'var(--text-2)' }}>
      Sunteți amândoi în {names.length === 1 ? 'grupul' : 'grupurile'} <span style={{ color: 'var(--accent-text)' }}>{list}</span>
    </div>
  )
}

/** Friend's group button: opens a sheet to add them to groups. Only the owner can remove someone. */
export function GroupButton({ friendId }: { friendId: string }) {
  const { userId, groups, groupsOf, addMember, removeMember } = useApp()
  const [open, setOpen] = useState(false)
  const [create, setCreate] = useState(false)
  const n = groupsOf(friendId).length
  return (
    <>
      <Btn onClick={() => setOpen(true)}>{n === 0 ? 'Adaugă în grup' : 'Grupuri'}</Btn>
      <Sheet open={open} onClose={() => setOpen(false)}>
        <h3 className="font-head m-0 mb-3" style={{ fontSize: 22 }}><span style={{ color: 'var(--accent-text)' }}>Adaugă</span> în grup</h3>
        {groups.map((g) => {
          const on = g.member_ids.includes(friendId)
          return (
            <div key={g.id} className="w-full flex items-center gap-3 py-3" style={{ borderTop: '1px solid var(--border)' }}>
              <span className="flex-1 text-[16px]">{g.name}</span>
              {on
                ? g.owner_id === userId ? <Btn onClick={() => removeMember(g.id, friendId)} style={filled}>Scoate</Btn> : <Label>În grup</Label>
                : <Btn onClick={() => addMember(g.id, friendId)}>Adaugă</Btn>}
            </div>
          )
        })}
        <button onClick={() => { setOpen(false); setCreate(true) }} className="w-full py-3 text-left font-semibold" style={{ borderTop: '1px solid var(--border)', color: 'var(--accent-text)' }}>Grup nou</button>
      </Sheet>
      <CreateGroupSheet open={create} onClose={() => setCreate(false)} preselect={friendId} />
    </>
  )
}

/** `status` goes under the name, not beside it: next to a button it left the name a few letters wide. */
function UserRow({ u, size = 44, status, children }: { u: User; size?: number; status?: string; children?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 py-3">
      <Avatar id={u.id} size={size} />
      <div className="flex-1 min-w-0">
        <div className="truncate text-[16px]">{u.name}</div>
        {status && <div className="text-[13px]" style={{ color: 'var(--text-2)' }}>{status}</div>}
      </div>
      {children}
    </div>
  )
}

function Requests() {
  const { friendsQ, acceptRequest, declineRequest, cancelRequest } = useApp()
  const d = friendsQ.data
  if (!d || (d.incoming.length === 0 && d.outgoing.length === 0)) return null
  return (
    <div className="mb-5">
      <div className="mb-2"><Heading lead="Cereri de" rest="prietenie" size={20} /></div>
      <Card className="!py-1">
        {d.incoming.map((r, i) => (
          <div key={r.id} style={{ borderTop: i ? '1px solid var(--border)' : undefined }}>
            <UserRow u={r.from}>
              <Btn onClick={() => acceptRequest(r.id)} style={filled}>Acceptă</Btn>
              <Btn onClick={() => declineRequest(r.id)}>Refuză</Btn>
            </UserRow>
          </div>
        ))}
        {d.outgoing.map((r, i) => (
          <div key={r.id} style={{ borderTop: i || d.incoming.length ? '1px solid var(--border)' : undefined }}>
            <UserRow u={r.to} status="Cerere trimisă">
              <Btn onClick={() => cancelRequest(r.id)}>Anulează</Btn>
            </UserRow>
          </div>
        ))}
      </Card>
    </div>
  )
}

function AddFriendSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { userId, friendsQ, sendRequest, acceptRequest, cancelRequest } = useApp()
  const [text, setText] = useState('')
  const [dq, setDq] = useState('')
  useEffect(() => { const t = setTimeout(() => setDq(text.trim()), 250); return () => clearTimeout(t) }, [text])
  const res = useQuery(open ? `users:${dq}` : null, () => api.users(dq))
  const d = friendsQ.data
  const list = (res.data ?? []).filter((u) => u.id !== userId)
  return (
    <Sheet open={open} onClose={onClose}>
      <h3 className="font-head m-0 mb-3" style={{ fontSize: 22 }}><span style={{ color: 'var(--accent-text)' }}>Adaugă</span> prieten</h3>
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Caută după nume" autoFocus className="w-full px-4 h-[52px] mb-4 outline-none" style={{ background: 'var(--surface-2)', borderRadius: 16, color: 'var(--text)' }} />
      <StateBox loading={res.loading} error={res.error} onRetry={res.refetch} loadingText="Se caută…" />
      {res.data && list.length === 0 && <div className="py-3" style={{ color: 'var(--text-2)' }}>{dq ? 'Nu am găsit pe nimeni cu acest nume.' : 'Nu sunt alte profiluri încă.'}</div>}
      {d && list.map((u) => {
        const isFriend = d.friends.some((f) => f.id === u.id)
        const out = d.outgoing.find((r) => r.to_user_id === u.id)
        const inc = d.incoming.find((r) => r.from_user_id === u.id)
        return (
          <div key={u.id} style={{ borderTop: '1px solid var(--border)' }}>
            <UserRow u={u} size={40} status={out && !isFriend ? 'Cerere trimisă' : undefined}>
              {isFriend ? <Label>Prieten</Label>
                : out ? <Btn onClick={() => cancelRequest(out.id)}>Anulează</Btn>
                : inc ? <Btn onClick={() => acceptRequest(inc.id)} style={filled}>Acceptă</Btn>
                : <Btn onClick={() => sendRequest(u.id)}>Adaugă</Btn>}
            </UserRow>
          </div>
        )
      })}
    </Sheet>
  )
}

function FriendList() {
  const { friendsQ } = useApp()
  const W = useWorld()
  const now = useNow()
  const { byId } = useFriendFavs()
  const go = useGo()
  const [add, setAdd] = useState(false)
  const d = friendsQ.data
  if (!d) return <StateBox loading={friendsQ.loading} error={friendsQ.error} onRetry={friendsQ.refetch} />
  return (
    <>
      <Requests />
      {d.friends.length === 0 && <Card className="mb-5"><p className="m-0" style={{ color: 'var(--text-2)' }}>Nu ai încă prieteni. Caută pe cineva cu „Adaugă prieten”.</p></Card>}
      <div className="flex flex-col gap-3 mb-5">
        {d.friends.map((f) => {
          const w = whereAt(byId[f.id] ?? [], W, now)
          return (
            <Card key={f.id}>
              <div className="flex items-center gap-3">
                <Avatar id={f.id} />
                <div className="flex-1 min-w-0">
                  <div className="font-head text-[17px]">{f.name}</div>
                  {w ? (
                    <>
                      <div className="text-[14px] truncate" style={{ color: 'var(--text-2)' }}>acum la {W.poiById(w.poi_id).name}</div>
                      <div className="text-[14px] truncate" style={{ color: 'var(--text-2)' }}>{w.label}</div>
                    </>
                  ) : <div className="text-[14px]" style={{ color: 'var(--text-2)' }}>Niciun concert acum</div>}
                </div>
              </div>
              <SharedGroups friendId={f.id} className="mt-2" />
              <div className="flex gap-2 mt-3">
                <button onClick={() => go(`friends/${f.id}`)} className="tap h-9 px-4 text-[13px] font-head flex items-center gap-1" style={outline}>Lineup <ChevronRight size={14} /></button>
                <GroupButton friendId={f.id} />
              </div>
            </Card>
          )
        })}
      </div>
      <Button onClick={() => setAdd(true)}><span className="inline-flex items-center gap-2"><UserPlus size={20} /> Adaugă prieten</span></Button>
      <AddFriendSheet open={add} onClose={() => setAdd(false)} />
    </>
  )
}

export const EMPTY_GROUPS = 'Nu ai niciun grup. Creează unul ca să vedeți un lineup comun.'

function Groups() {
  const { groups, groupsQ } = useApp()
  const go = useGo()
  const [create, setCreate] = useState(false)
  return (
    <>
      <div className="mb-5"><Button onClick={() => setCreate(true)}>Creează grup</Button></div>
      <StateBox loading={groupsQ.loading} error={groupsQ.error} onRetry={groupsQ.refetch} />
      {groupsQ.data && groups.length === 0 && <Card><p className="m-0" style={{ color: 'var(--text-2)' }}>{EMPTY_GROUPS}</p></Card>}
      <div className="flex flex-col gap-3">
        {groups.map((g) => (
          <Card key={g.id} onClick={() => go(`friends/groups/${g.id}`)} className="flex items-center gap-3">
            <div className="flex-1 min-w-0">
              <div className="font-head text-[18px] truncate">{g.name}</div>
              <div className="flex items-center gap-3 mt-2"><AvatarStack ids={g.member_ids} /><span className="text-[13px]" style={{ color: 'var(--text-2)' }}>{g.member_ids.length} {g.member_ids.length === 1 ? 'membru' : 'membri'}</span></div>
            </div>
            <ChevronRight size={20} color="var(--text-2)" />
          </Card>
        ))}
      </div>
      <CreateGroupSheet open={create} onClose={() => setCreate(false)} onCreated={(id) => go(`friends/groups/${id}`)} />
    </>
  )
}

/** /friends/groups/:gid */
export function GroupDetail() {
  const { gid = '' } = useParams()
  const embed = useEmbed()
  const go = useGo()
  const navigate = useNavigate()
  const { userId, groups, groupsQ, friendsQ, renameGroup, addMember, removeMember, deleteGroup } = useApp()
  const [confirm, setConfirm] = useState(false)
  const g = groups.find((x) => x.id === gid)
  const users = useUsers(g?.member_ids ?? [])
  const [name, setName] = useState('')
  useEffect(() => { if (g) setName(g.name) }, [g?.name]) // eslint-disable-line react-hooks/exhaustive-deps
  const back = () => (embed ? go('friends', 'tab=groups') : navigate(-1))
  const isOwner = g?.owner_id === userId
  const commitName = () => { const n = name.trim(); if (g && n && n !== g.name) renameGroup(gid, n); else if (g) setName(g.name) }
  const Row = ({ id, you }: { id: string; you?: boolean }) => (
    <div className="flex items-center gap-3 px-4 h-16">
      <Avatar id={id} size={40} /><span className="flex-1 min-w-0 truncate text-[16px]">{users[id]?.name ?? '…'}</span>
      {g?.owner_id === id && <Label>Admin</Label>}
      {you ? <Label>Tu</Label>
        : isOwner && <button onClick={() => removeMember(gid, id)} className="tap h-9 px-3 text-[13px] flex items-center gap-1 font-semibold" style={{ borderRadius: 999, border: '1px solid var(--border)' }}><X size={14} /> Scoate</button>}
    </div>
  )
  const cand = (friendsQ.data?.friends ?? []).filter((f) => !g?.member_ids.includes(f.id))
  return (
    <div className="scroll" style={{ padding: `${embed ? 16 : 56}px var(--page-x) 24px` }}>
      <div className="flex items-center gap-3 mb-4">
        <button aria-label="Înapoi" onClick={back} className="grid place-items-center" style={{ width: 44, height: 44, borderRadius: 12, border: '1px solid var(--border)' }}><ArrowLeft size={20} /></button>
        <h1 className="font-head m-0" style={{ fontSize: 30 }}>Grup</h1>
      </div>
      {!g ? (
        groupsQ.data ? <Card><p className="m-0" style={{ color: 'var(--text-2)' }}>Grupul nu mai există.</p></Card>
          : <StateBox loading={groupsQ.loading} error={groupsQ.error} onRetry={groupsQ.refetch} />
      ) : (
        <>
          <Card className="mb-5">
            <input value={name} onChange={(e) => setName(e.target.value)} onBlur={commitName} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} maxLength={40} aria-label="Numele grupului" className="font-head bg-transparent outline-none w-full" style={{ fontSize: 22, color: 'var(--text)', borderBottom: '1px dashed var(--border)' }} />
            <div className="text-[14px] mt-2 mb-3" style={{ color: 'var(--text-2)' }}>{g.member_ids.length} {g.member_ids.length === 1 ? 'membru' : 'membri'}</div>
            <button onClick={() => go('favorite', `tab=group&group=${gid}`)} className="h-10 px-5 text-[14px] font-head" style={{ background: 'var(--accent)', color: 'var(--on-accent)', borderRadius: 999 }}>Vezi lineup grup</button>
          </Card>
          <div className="mb-2"><Heading lead="Membri" size={20} /></div>
          <Card className="!p-0 mb-6">
            {[g.owner_id, ...g.member_ids.filter((m) => m !== g.owner_id)].map((id, i) => (
              <div key={id} style={{ borderTop: i ? '1px solid var(--border)' : undefined }}><Row id={id} you={id === userId} /></div>
            ))}
          </Card>
          <div className="mb-2"><Heading lead="Adaugă" rest="membri" size={20} /></div>
          {cand.length === 0 ? <div className="mb-6" style={{ color: 'var(--text-2)' }}>Toți prietenii tăi sunt în grup.</div> : (
            <Card className="!p-0 mb-6">
              {cand.map((f, i) => (
                <div key={f.id} className="flex items-center gap-3 px-4 h-16" style={{ borderTop: i ? '1px solid var(--border)' : undefined }}>
                  <Avatar id={f.id} size={40} /><span className="flex-1 text-[16px]">{f.name}</span>
                  <Btn onClick={() => addMember(gid, f.id)}>Adaugă +</Btn>
                </div>
              ))}
            </Card>
          )}
          <button onClick={() => setConfirm(true)} className="w-full h-[52px] font-head text-[16px]" style={redOutline}>{isOwner ? 'Șterge grupul' : 'Părăsește grupul'}</button>
          <Sheet open={confirm} onClose={() => setConfirm(false)}>
            <h3 className="font-head m-0 mb-2" style={{ fontSize: 22 }}>{isOwner ? 'Ștergi grupul?' : 'Părăsești grupul?'}</h3>
            <p className="mt-0 mb-5" style={{ color: 'var(--text-2)' }}>{isOwner ? `„${g.name}” va fi șters pentru toți membrii. Prietenii tăi rămân în lista de prieteni.` : `Nu vei mai vedea lineup-ul grupului „${g.name}”.`}</p>
            <div className="flex flex-col gap-3">
              <button onClick={async () => { const done = await (isOwner ? deleteGroup(gid) : removeMember(gid, userId)); setConfirm(false); if (done) back() }} className="w-full h-[52px] font-head text-[16px]" style={{ borderRadius: 999, background: 'var(--red)', color: 'var(--on-accent)' }}>{isOwner ? 'Șterge' : 'Părăsește'}</button>
              <Button variant="outline" onClick={() => setConfirm(false)}>Anulează</Button>
            </div>
          </Sheet>
        </>
      )}
    </div>
  )
}

/** Favorite -> Lineup grup */
export function GroupPlanTab() {
  const { groups, groupsQ } = useApp()
  const [q, setQ] = useSearchParams()
  const [create, setCreate] = useState(false)
  if (!groupsQ.data) return <StateBox loading={groupsQ.loading} error={groupsQ.error} onRetry={groupsQ.refetch} />
  if (groups.length === 0) return (
    <>
      <Card className="mb-4"><p className="m-0" style={{ color: 'var(--text-2)' }}>{EMPTY_GROUPS}</p></Card>
      <Button onClick={() => setCreate(true)}>Creează grup</Button>
      <CreateGroupSheet open={create} onClose={() => setCreate(false)} />
    </>
  )
  const gid = groups.find((g) => g.id === q.get('group'))?.id ?? groups[0].id
  return (
    <>
      <div className="hscroll mb-5 -mx-5 px-5">
        {groups.map((g) => <Chip key={g.id} label={g.name} active={g.id === gid} onClick={() => setQ((p) => { const n = new URLSearchParams(p); n.set('group', g.id); return n }, { replace: true })} />)}
      </div>
      <Group gid={gid} />
    </>
  )
}

const PX = 60

function DayPicker({ days, value, onChange }: { days: string[]; value: string; onChange: (d: string) => void }) {
  const W = useWorld()
  if (days.length < 2) return null
  return <div className="hscroll mb-4 -mx-5 px-5">{days.map((d) => { const m = W.days.find((x) => x.id === d); return <Chip key={d} label={m?.label ?? d} sub={m?.date} active={d === value} onClick={() => onChange(d)} /> })}</div>
}

function HourGrid({ range, children }: { range: { start: number; hours: number }; children: React.ReactNode }) {
  return (
    <div className="relative" style={{ height: range.hours * PX }}>
      {Array.from({ length: range.hours + 1 }, (_, i) => (
        <div key={i} className="absolute left-0 right-0 flex items-start" style={{ top: i * PX }}>
          <span className="text-[12px] -mt-2 w-10" style={{ color: 'var(--text-2)' }}>{hourLabel(range.start, i)}</span>
          <span className="flex-1" style={{ borderTop: '1px solid var(--border)' }} />
        </div>
      ))}
      {children}
    </div>
  )
}

/** Full-screen compare view: /friends/:id */
export function Compare() {
  const { id = '' } = useParams()
  const embed = useEmbed()
  const go = useGo()
  const navigate = useNavigate()
  const W = useWorld()
  const { favs, friendsQ, removeFriend, userId } = useApp()
  const { byId, loading } = useFriendFavs()
  const [confirm, setConfirm] = useState(false)
  const [dayPick, setDay] = useState<string | null>(null)
  const friend = friendsQ.data?.friends.find((f) => f.id === id)
  const back = () => (embed ? go('friends') : navigate(-1))
  const header = (title: string) => (
    <div className="flex items-center gap-3 mb-4">
      <button aria-label="Înapoi" onClick={back} className="grid place-items-center" style={{ width: 44, height: 44, borderRadius: 12, border: '1px solid var(--border)' }}><ArrowLeft size={20} /></button>
      <h1 className="font-head m-0" style={{ fontSize: 30 }}>{title}</h1>
    </div>
  )
  const wrap = (c: React.ReactNode) => <div className="scroll" style={{ padding: `${embed ? 16 : 56}px var(--page-x) 24px` }}>{c}</div>
  if (!friendsQ.data) return wrap(<>{header('Lineup')}<StateBox loading={friendsQ.loading} error={friendsQ.error} onRetry={friendsQ.refetch} /></>)
  if (!friend) return wrap(<>{header('Lineup')}<Card><p className="m-0" style={{ color: 'var(--text-2)' }}>Nu mai ești prieten cu acest utilizator.</p></Card></>)

  const mineIds = [...favs], theirIds = byId[id] ?? []
  const mine = spansOf(mineIds, W), theirs = spansOf(theirIds, W)
  const common = new Set(mineIds.filter((s) => theirIds.includes(s)))
  const days = [...new Set([...mine, ...theirs].map((s) => s.day))].sort()
  const day = dayPick && days.includes(dayPick) ? dayPick : days[0]
  const mineD = mine.filter((s) => s.day === day), theirsD = theirs.filter((s) => s.day === day)
  const range = timeRange([...mineD, ...theirsD])
  const y = (hm: string) => ((toMin(hm) - range.start) / 60) * PX
  const col = (list: Span[]) => list.map((s) => {
    const c = common.has(s.slot_id)
    return (
      <div key={s.slot_id} className="absolute left-[2px] right-[2px] px-1.5 py-0.5 overflow-hidden text-[12px] leading-tight"
        style={{ top: y(s.start), height: Math.max(30, y(s.end) - y(s.start) - 2), borderRadius: 8, background: c ? 'var(--accent)' : 'var(--surface-2)', color: c ? 'var(--on-accent)' : 'var(--text)', fontWeight: c ? 700 : 500 }}>
        <span style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{s.label}</span>
        <div style={{ opacity: .7 }} className="truncate">{s.start}, {W.poiById(s.poi_id).name}</div>
      </div>
    )
  })
  return wrap(
    <>
      {header(`Tu vs ${firstName(friend.name)}`)}
      <Card className="mb-5">
        <div className="font-head text-[18px]">{common.size === 0 ? 'Niciun concert în comun' : `Aveți ${common.size} ${common.size === 1 ? 'concert' : 'concerte'} în comun`}</div>
        <SharedGroups friendId={id} className="mt-1" />
        <div className="mt-3 flex gap-2"><GroupButton friendId={id} /></div>
      </Card>
      {loading && <div className="mb-3" style={{ color: 'var(--text-2)' }}>Se încarcă lineup-ul…</div>}
      {!loading && days.length === 0 && <div className="mb-5" style={{ color: 'var(--text-2)' }}>Niciunul din voi nu are încă concerte în lineup.</div>}
      {days.length > 0 && (
        <>
          <DayPicker days={days} value={day} onChange={setDay} />
          <div className="flex mb-2" style={{ paddingLeft: 40 }}>
            {[userId, id].map((u) => <div key={u} className="flex-1 flex flex-col items-center gap-1"><Avatar id={u} size={32} /><span className="text-[12px]" style={{ color: 'var(--text-2)' }}>{u === userId ? 'Tu' : firstName(friend.name)}</span></div>)}
          </div>
          <HourGrid range={range}>
            <div className="absolute top-0 bottom-0 right-0 flex" style={{ left: 40 }}>
              <div className="relative flex-1">{col(mineD)}</div>
              <div className="relative flex-1">{col(theirsD)}</div>
            </div>
          </HourGrid>
        </>
      )}
      <div className="mt-8">
        <button onClick={() => setConfirm(true)} className="w-full h-[52px] font-head text-[16px]" style={redOutline}>Elimină prieten</button>
      </div>
      <Sheet open={confirm} onClose={() => setConfirm(false)}>
        <h3 className="font-head m-0 mb-2" style={{ fontSize: 22 }}>Elimini prietenul?</h3>
        <p className="mt-0 mb-5" style={{ color: 'var(--text-2)' }}>{friend.name} dispare din lista ta de prieteni și din grupurile tale. Nu veți mai vedea lineup-urile unul altuia.</p>
        <div className="flex flex-col gap-3">
          <button onClick={async () => { const done = await removeFriend(id); setConfirm(false); if (done) back() }} className="w-full h-[52px] font-head text-[16px]" style={{ borderRadius: 999, background: 'var(--red)', color: 'var(--on-accent)' }}>Elimină</button>
          <Button variant="outline" onClick={() => setConfirm(false)}>Anulează</Button>
        </div>
      </Sheet>
    </>,
  )
}

export function Group({ gid }: { gid: string }) {
  const W = useWorld()
  const q = useQuery(`glineup:${gid}`, () => api.groupLineup(gid))
  const [dayPick, setDay] = useState<string | null>(null)
  if (!q.data) return <StateBox loading={q.loading} error={q.error} onRetry={q.refetch} loadingText="Se încarcă lineup-ul grupului…" />
  const members = q.data.members
  const all = members.map((m) => ({ id: m.user.id, name: m.user.name, spans: spansOf(m.slot_ids, W) }))
  const days = [...new Set(all.flatMap((m) => m.spans.map((s) => s.day)))].sort()
  if (days.length === 0) return <Card><p className="m-0" style={{ color: 'var(--text-2)' }}>Nimeni din grup nu are încă concerte în lineup.</p></Card>
  const day = dayPick && days.includes(dayPick) ? dayPick : days[0]
  const per = all.map((m) => ({ ...m, spans: m.spans.filter((s) => s.day === day) }))
  const { together, markers } = groupPlan(per)
  const range = timeRange(per.flatMap((m) => m.spans))
  const y = (hm: string) => ((toMin(hm) - range.start) / 60) * PX
  const meetIdx = (i: number) => markers.slice(0, i).filter((m) => m.kind === 'meet').length
  return (
    <div>
      <DayPicker days={days} value={day} onChange={setDay} />
      {markers.length > 0 && (
        <div className="mb-5">
          <div className="font-head mb-2" style={{ fontSize: 20 }}><span style={{ color: 'var(--accent-text)' }}>Momente</span> de grup</div>
          <Card className="!p-0">
            {markers.map((m, i) => (
              <div key={i} className="flex items-center gap-3 px-4 py-3 text-[14px]" style={{ borderTop: i ? '1px solid var(--border)' : undefined }}>
                {m.kind === 'split' ? <Split size={18} color="var(--text-2)" /> : <Merge size={18} color="var(--accent-text)" />}
                <b className="w-12">{m.time}</b>
                <span className="flex-1 min-w-0">{m.kind === 'split' ? 'Vă despărțiți' : `Vă ${meetIdx(i) === 0 ? 'întâlniți' : 'reîntâlniți'}`}{m.poi_id && <> la <span style={{ color: 'var(--accent-text)' }}>{W.poiById(m.poi_id).name}</span></>}</span>
              </div>
            ))}
          </Card>
        </div>
      )}
      <div className="flex mb-2" style={{ paddingLeft: 40 }}>
        {per.map((m) => (
          <div key={m.id} className="flex-1 flex flex-col items-center gap-1"><Avatar id={m.id} size={28} /><span className="text-[12px]" style={{ color: 'var(--text-2)' }}>{firstName(m.name)}</span></div>
        ))}
      </div>
      <HourGrid range={range}>
        <div className="absolute top-0 bottom-0 right-0 flex" style={{ left: 40 }}>
          {per.map((m) => (
            <div key={m.id} className="relative flex-1 px-[2px]">
              {m.spans.map((s) => {
                const tg = together.some((t) => t.poi_id === s.poi_id && t.people.includes(m.id) && toMin(t.start) < toMin(s.end) && toMin(s.start) < toMin(t.end))
                return (
                  <div key={s.slot_id} className="absolute left-[2px] right-[2px] px-1 py-0.5 overflow-hidden text-[12px] leading-tight break-words"
                    style={{ top: y(s.start), height: Math.max(30, y(s.end) - y(s.start) - 2), borderRadius: 8, background: tg ? 'var(--accent)' : 'var(--surface-2)', color: tg ? 'var(--on-accent)' : 'var(--text)', fontWeight: tg ? 700 : 500 }}>
                    <span style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{s.label}</span>
                  </div>
                )
              })}
            </div>
          ))}
        </div>
        {markers.map((m, i) => (
          <div key={i} className="absolute left-0 right-0 pointer-events-none z-10" style={{ top: y(m.time), borderTop: '1px dashed var(--accent)' }}>
            <span className="absolute" style={{ left: 36, top: -4, width: 7, height: 7, borderRadius: 7, background: 'var(--accent)' }} />
          </div>
        ))}
      </HourGrid>
    </div>
  )
}
