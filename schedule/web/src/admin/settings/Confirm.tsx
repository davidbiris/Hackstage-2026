// A destructive action in two steps: the button opens an inline explanation with "Da" / "Renunță".
import { useState, type ReactNode } from 'react'
import { Btn } from '../overview/common'

export default function Confirm({ label, confirmLabel, children, onConfirm, disabled }: {
  label: string; confirmLabel: string; children: ReactNode; onConfirm: () => Promise<void>; disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  if (!open) return <Btn tone="danger" disabled={disabled} onClick={() => setOpen(true)}>{label}</Btn>
  return (
    <div className="p-4 flex flex-col gap-3" style={{ background: 'color-mix(in srgb, var(--red) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--red) 30%, transparent)', borderRadius: 10 }}>
      <div className="text-[14px] leading-snug">{children}</div>
      <div className="flex gap-2">
        <Btn tone="danger" disabled={busy} onClick={async () => { setBusy(true); try { await onConfirm() } finally { setBusy(false); setOpen(false) } }}>{busy ? 'Se execută' : confirmLabel}</Btn>
        <Btn tone="ghost" disabled={busy} onClick={() => setOpen(false)}>Renunță</Btn>
      </div>
    </div>
  )
}
