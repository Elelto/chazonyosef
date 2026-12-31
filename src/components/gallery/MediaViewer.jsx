import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { getLarge, getVideoUrl, hasRealTitle, isVideo } from '../../utils/gallery'

const SWIPE_DISTANCE = 50

const Photo = ({ item, alt }) => {
  const [status, setStatus] = useState('loading')

  if (status === 'error') return <MediaError text="לא הצלחנו לטעון את התמונה" />

  return (
    <>
      {status === 'loading' && <div className="spinner absolute" aria-hidden="true" />}
      <img
        src={getLarge(item)}
        alt={alt}
        draggable={false}
        onLoad={() => setStatus('ready')}
        onError={() => setStatus('error')}
        className={`max-w-full max-h-full object-contain select-none ${
          status === 'ready' ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </>
  )
}

const Video = ({ item, label }) => {
  const ref = useRef(null)
  const [failed, setFailed] = useState(false)
  const src = getVideoUrl(item)

  useEffect(() => {
    const video = ref.current
    return () => video?.pause()
  }, [])

  if (failed || !src) return <MediaError text="לא הצלחנו לטעון את הסרטון" />

  return (
    <video
      ref={ref}
      src={src}
      poster={getLarge(item) || undefined}
      controls
      playsInline
      preload="metadata"
      aria-label={label}
      onError={() => setFailed(true)}
      className="max-w-full max-h-full bg-black"
    />
  )
}

const MediaError = ({ text }) => (
  <p role="alert" className="text-lg text-slate-200 text-center px-6">{text}</p>
)

const NavButton = ({ onClick, disabled, children }) => (
  // aria-disabled (not disabled) so keyboard focus is not lost at either end.
  <button
    type="button"
    onClick={() => !disabled && onClick()}
    aria-disabled={disabled}
    className={`flex items-center justify-center gap-1 min-h-[48px] min-w-[7rem] px-4 rounded-lg text-lg font-medium text-white transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white ${
      disabled ? 'opacity-30 cursor-default' : 'bg-white/15 hover:bg-white/25'
    }`}
  >
    {children}
  </button>
)

/**
 * Full-screen viewer for photos and videos. The parent owns the state.
 *
 * items: gallery items · index: current position · title: album name, shown
 * whenever an item has no meaningful title of its own · onIndexChange(newIndex) · onClose()
 */
const MediaViewer = ({ items = [], index = 0, title = '', onIndexChange, onClose }) => {
  const dialogRef = useRef(null)
  const closeRef = useRef(null)
  const touch = useRef(null)
  const swiped = useRef(false)

  const count = items.length
  const current = Math.min(Math.max(index, 0), count - 1)
  const item = items[current]
  const isOpen = Boolean(item)

  const goTo = (next) => {
    if (next >= 0 && next < count) onIndexChange?.(next)
  }

  // Move focus in, and give it back to whatever opened the viewer.
  useEffect(() => {
    if (!isOpen) return
    const opener = document.activeElement
    closeRef.current?.focus({ preventScroll: true })
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
    }
  }, [isOpen])

  // The page scrolls on <html> (index.css sets overflow-x there), so lock that element.
  useEffect(() => {
    if (!isOpen) return
    const root = document.documentElement
    const { overflow, paddingRight } = root.style
    const scrollbar = window.innerWidth - root.clientWidth
    root.style.overflow = 'hidden'
    if (scrollbar > 0) root.style.paddingRight = `${scrollbar}px`
    return () => {
      root.style.overflow = overflow
      root.style.paddingRight = paddingRight
    }
  }, [isOpen])

  // No dependency list: the handler always sees the current index and callbacks.
  useEffect(() => {
    if (!isOpen) return
    const onKeyDown = (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return

      if (event.key === 'Escape') {
        if (!document.fullscreenElement) onClose?.()
        return
      }

      if (event.key === 'Tab') {
        const focusable = dialogRef.current?.querySelectorAll('button, video')
        if (!focusable?.length) return
        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        const active = document.activeElement
        const outside = !dialogRef.current.contains(active) || active === dialogRef.current
        if (event.shiftKey && (active === first || outside)) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && (active === last || outside)) {
          event.preventDefault()
          first.focus()
        }
        return
      }

      // A focused video uses the arrows for seeking.
      if (event.target instanceof HTMLVideoElement) return

      // Hebrew reading direction: forward is to the left.
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        goTo(current + 1)
      } else if (event.key === 'ArrowRight') {
        event.preventDefault()
        goTo(current - 1)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  })

  // Fetch the neighbours ahead of time so moving on feels immediate.
  useEffect(() => {
    for (const neighbour of [items[current + 1], items[current - 1]]) {
      const src = neighbour && getLarge(neighbour)
      if (src) new Image().src = src
    }
  }, [items, current])

  if (!isOpen) return null

  const onTouchStart = (event) => {
    swiped.current = false
    const point = event.touches[0]
    const zoomed = (window.visualViewport?.scale || 1) > 1.05
    let onVideoControls = false
    if (event.target instanceof HTMLVideoElement) {
      const box = event.target.getBoundingClientRect()
      onVideoControls = point.clientY > box.bottom - Math.max(80, box.height * 0.25)
    }
    touch.current =
      event.touches.length > 1 || zoomed || onVideoControls
        ? null
        : { x: point.clientX, y: point.clientY }
  }

  const onTouchEnd = (event) => {
    if (!touch.current) return
    const point = event.changedTouches[0]
    const dx = point.clientX - touch.current.x
    const dy = point.clientY - touch.current.y
    touch.current = null
    if (Math.abs(dx) < SWIPE_DISTANCE || Math.abs(dx) < Math.abs(dy) * 1.5) return
    swiped.current = true
    // Dragging to the right uncovers the next item, which sits on the left.
    goTo(dx > 0 ? current + 1 : current - 1)
  }

  const onBackdropClick = (event) => {
    if (event.target === event.currentTarget && !swiped.current) onClose?.()
  }

  const video = isVideo(item)
  const caption = hasRealTitle(item) ? item.title.trim() : title
  const position = `${video ? 'סרטון' : 'תמונה'}, ${current + 1} מתוך ${count}`
  const label = caption ? `${caption}, ${position}` : position

  // Rendered on <body>: the page wrapper keeps a CSS transform after its entry
  // animation, and position:fixed inside it would not follow the screen.
  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={caption || 'תצוגת תמונה'}
      tabIndex={-1}
      dir="rtl"
      className="fixed inset-0 z-[100] flex flex-col bg-slate-950 text-white overscroll-contain focus:outline-none"
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)'
      }}
    >
      <div className="flex items-center gap-3 px-3 sm:px-5 py-2">
        <div className="flex-1 min-w-0">
          {caption && <p className="text-lg font-bold leading-snug line-clamp-2">{caption}</p>}
          {item.description?.trim() && (
            <p className="text-base text-slate-300 leading-snug line-clamp-2">{item.description}</p>
          )}
        </div>
        <button
          ref={closeRef}
          type="button"
          onClick={() => onClose?.()}
          className="flex items-center gap-2 min-h-[48px] px-4 rounded-lg text-lg font-medium bg-white/15 hover:bg-white/25 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <X size={24} aria-hidden="true" />
          סגירה
        </button>
      </div>

      <div
        className="relative flex-1 min-h-0"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        onTouchCancel={() => { touch.current = null }}
      >
        <div
          className="absolute inset-0 flex items-center justify-center sm:px-5"
          onClick={onBackdropClick}
        >
          {video ? (
            <Video key={`${item.id}-${current}`} item={item} label={label} />
          ) : (
            <Photo key={`${item.id}-${current}`} item={item} alt={label} />
          )}
        </div>
      </div>

      {count > 1 && (
        <div className="flex items-center justify-center gap-3 sm:gap-8 px-3 py-2">
          <NavButton onClick={() => goTo(current - 1)} disabled={current === 0}>
            <ChevronRight size={26} aria-hidden="true" />
            הקודם
          </NavButton>
          <span dir="ltr" aria-hidden="true" className="min-w-[4.5rem] text-center text-lg tabular-nums">
            {current + 1} / {count}
          </span>
          <NavButton onClick={() => goTo(current + 1)} disabled={current === count - 1}>
            הבא
            <ChevronLeft size={26} aria-hidden="true" />
          </NavButton>
        </div>
      )}
      <span className="sr-only" aria-live="polite">{position}</span>
    </div>,
    document.body
  )
}

export default MediaViewer
