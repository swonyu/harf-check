import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { useWords } from './words'

type Props = {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
}

export function Modal({ title, close, wide, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  const t = useWords()
  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])
  return (
    <dialog ref={dialog} className={wide ? 'wide' : undefined} aria-labelledby={id}
      onCancel={event => { event.preventDefault(); close() }}
      onClick={event => {
        if (event.target !== event.currentTarget) return
        const rect = event.currentTarget.getBoundingClientRect()
        if (event.clientX < rect.left || event.clientX > rect.right ||
            event.clientY < rect.top || event.clientY > rect.bottom) close()
      }}>
      <div className="dialog-heading">
        <h2 id={id}>{title}</h2>
        <button className="icon" aria-label={t.close} onClick={close}><X /></button>
      </div>
      <div className="dialog-body">{children}</div>
    </dialog>
  )
}
