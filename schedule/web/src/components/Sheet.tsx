import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** Bottom sheet. Portaled to the phone frame so it always covers the bottom nav and never scrolls with the page. */
export default function Sheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  if (!open) return null
  const host = document.querySelector('.phone') ?? document.body
  return createPortal(
    <div className="absolute inset-0 z-50 flex items-end" style={{ background: 'color-mix(in srgb, var(--shadow) 60%, transparent)', animation: 'fade .2s' }} onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="w-full p-5 pb-8"
        style={{ background: 'var(--surface)', borderTop: '1px solid var(--border)', borderRadius: '24px 24px 0 0', animation: 'sheetUp .25s ease-out', maxHeight: '85%', overflowY: 'auto' }}>
        <div className="mx-auto mb-4" style={{ width: 40, height: 4, borderRadius: 4, background: 'var(--border)' }} />
        {children}
      </div>
    </div>,
    host,
  )
}
