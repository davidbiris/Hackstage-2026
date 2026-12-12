import { Beer, DoorOpen, Droplets, MapPin, Music, ShoppingBag, FerrisWheel, Utensils, Info } from 'lucide-react'
import type { PoiType } from '../api/types'
import { levelLabel, type Level } from '../lib/crowd'
import { Pill } from './ui'

export const poiIcon = (t: PoiType, size = 16) => {
  const P = { stage: Music, gate: DoorOpen, bar: Beer, food: Utensils, toilet: Droplets, experience: FerrisWheel, shop: ShoppingBag, service: Info, outside: MapPin }[t] ?? MapPin
  return <P size={size} strokeWidth={2} />
}
export const typeLabel: Record<PoiType, string> = {
  stage: 'Scenă', gate: 'Acces rapid', bar: 'Bar', food: 'Mâncare', toilet: 'Toalete',
  experience: 'Experiență', shop: 'Magazin', service: 'Servicii', outside: 'În afara festivalului',
}
const tone = { calm: 'green', mid: 'amber', busy: 'red' } as const
export const CrowdPill = ({ level }: { level: Level }) => <Pill tone={tone[level]}>{levelLabel[level]}</Pill>
