import { useState, useEffect, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertTriangle, Check, ChevronDown, ChevronLeft, ChevronRight, Edit2, Film, Filter, FolderOpen,
  Image, Play, RefreshCw, Save, Tag, Trash2, Upload, Wrench, X
} from 'lucide-react'
import {
  formatCounts, formatDuration, getMedium, groupIntoAlbums, hasRealTitle, isVideo
} from '../utils/gallery'
import {
  UserError, cacheGallery, deleteFiles, inspectStorage, isVideoFile, loadCachedGallery,
  loadLiveGallery, prepareVideo, rejectReason, saveGallery, storagePathsOf, uploadMedia
} from '../utils/galleryUpload'

const CATEGORIES = ['אירועים', 'בית המדרש', 'שיעורים', 'חגים', 'פעילויות', 'אחר']
const NEW_ALBUM = 'new'
const EMPTY_FORM = { album: NEW_ALBUM, albumTitle: '', title: '', description: '', category: '', tags: '' }

const MESSAGE_STYLES = {
  success: 'bg-green-50 border-green-200 text-green-800',
  info: 'bg-blue-50 border-blue-200 text-blue-800',
  warning: 'bg-amber-50 border-amber-300 text-amber-900',
  error: 'bg-red-50 border-red-200 text-red-800'
}

const parseTags = (text) => text.split(',').map((tag) => tag.trim()).filter(Boolean)
const newAlbumId = () => `a${Date.now()}`
const fileKey = (file) => `${file.name}|${file.size}|${file.lastModified}`
const countFiles = (count) => (count === 1 ? 'קובץ אחד' : `${count} קבצים`)
const errorText = (error, fallback) => (error instanceof UserError ? error.message : fallback)

/** The shared id of an album, or null while it is only inferred from an upload batch. */
const albumIdOf = (album) => album.items.find((item) => item.album)?.album || null

/** Writes the album fields on the given items, so the album stops depending on inference. */
const assignAlbum = (items, members, fields) => {
  const ids = new Set(members.map((item) => item.id))
  return items.map((item) => (ids.has(item.id) ? { ...item, ...fields } : item))
}

/** An inferred batch falls apart when one item is edited, so fix its membership first. */
const pinBatch = (items, id) => {
  const album = groupIntoAlbums(items).find((group) => group.items.some((item) => item.id === id))
  if (!album || albumIdOf(album) || album.items.length < 2) return items
  return assignAlbum(items, album.items, { album: newAlbumId(), albumTitle: album.title })
}

const Message = ({ type, children }) => (
  <div
    role={type === 'error' ? 'alert' : 'status'}
    className={`p-4 border rounded-lg whitespace-pre-line ${MESSAGE_STYLES[type]}`}
  >
    {children}
  </div>
)

const Field = ({ label, icon: Icon, hint, children }) => (
  <label className="block">
    <span className="text-slate-700 font-medium mb-2 flex items-center gap-2">
      {Icon && <Icon size={16} />}
      {label}
    </span>
    {children}
    {hint && <span className="block text-xs text-slate-500 mt-1">{hint}</span>}
  </label>
)

const CategoryOptions = ({ current }) => (
  <>
    <option value="">בחר קטגוריה...</option>
    {current && !CATEGORIES.includes(current) && <option value={current}>{current}</option>}
    {CATEGORIES.map((category) => <option key={category} value={category}>{category}</option>)}
  </>
)

const IconButton = ({ label, icon: Icon, className = 'text-slate-600 hover:bg-slate-100', ...props }) => (
  <button
    type="button"
    title={label}
    aria-label={label}
    className={`h-11 w-11 flex items-center justify-center rounded-lg transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${className}`}
    {...props}
  >
    <Icon size={18} />
  </button>
)

/** A file waiting to be uploaded. */
const PendingFile = ({ entry, uploading, onRemove }) => (
  <li className="flex gap-3 p-3 bg-white border border-slate-200 rounded-lg">
    <div className="relative w-24 h-20 shrink-0 rounded overflow-hidden bg-slate-200 flex items-center justify-center">
      {entry.preview
        ? <img src={entry.preview} alt="" className="w-full h-full object-cover" />
        : <Film className="text-slate-400" size={28} />}
      {entry.video && entry.duration > 0 && (
        <span className="absolute bottom-1 left-1 bg-black/75 text-white text-xs px-1.5 rounded" dir="ltr">
          {formatDuration(entry.duration)}
        </span>
      )}
    </div>
    <div className="min-w-0 flex-1 text-sm">
      <p className="font-medium text-slate-700 truncate" dir="auto">{entry.file.name}</p>
      <p className="text-slate-500">
        {Math.max(0.1, entry.file.size / 1024 / 1024).toFixed(1)}MB
        {entry.status === 'checking' && ' · בודק את הסרטון...'}
        {entry.status === 'compressing' && ` · מכווץ ${Math.floor(entry.progress * 100)}%`}
        {entry.status === 'uploading' && (entry.retrying ? ' · החיבור נקטע, מנסה להמשיך...' : ` · מעלה ${Math.floor(entry.progress * 100)}%`)}
        {entry.status === 'done' && ' · הועלה'}
      </p>
      {(entry.status === 'uploading' || entry.status === 'compressing') && (
        <div
          role="progressbar"
          aria-label={`${entry.status === 'compressing' ? 'כיווץ' : 'העלאת'} ${entry.file.name}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.floor(entry.progress * 100)}
          className="mt-1 w-full bg-slate-200 rounded-full h-2"
        >
          <div className="bg-primary-600 h-2 rounded-full transition-all" style={{ width: `${entry.progress * 100}%` }} />
        </div>
      )}
      {entry.error && <p className="text-red-700 mt-1">{entry.error}</p>}
      {entry.warning && !entry.error && <p className="text-amber-800 mt-1">{entry.warning}</p>}
    </div>
    {!uploading && <IconButton label={`הסר את ${entry.file.name}`} icon={X} onClick={onRemove} />}
  </li>
)

const EditForm = ({ item, disabled, onSave, onCancel }) => {
  const [data, setData] = useState({
    title: item.title || '',
    description: item.description || '',
    category: item.category || '',
    tags: Array.isArray(item.tags) ? item.tags.join(', ') : ''
  })
  const change = (field) => (event) => setData({ ...data, [field]: event.target.value })

  return (
    <form
      className="p-3 space-y-2"
      onSubmit={(event) => {
        event.preventDefault()
        onSave({
          title: data.title.trim(),
          description: data.description.trim(),
          category: data.category,
          tags: parseTags(data.tags)
        })
      }}
    >
      <input className="input-field text-sm" aria-label="כותרת" placeholder="כותרת" value={data.title} onChange={change('title')} autoFocus />
      <select className="input-field text-sm" aria-label="קטגוריה" value={data.category} onChange={change('category')}>
        <CategoryOptions current={data.category} />
      </select>
      <input className="input-field text-sm" aria-label="תגיות" placeholder="תגיות, מופרדות בפסיק" value={data.tags} onChange={change('tags')} />
      <textarea className="input-field text-sm" aria-label="תיאור" placeholder="תיאור" rows="2" value={data.description} onChange={change('description')} />
      <div className="flex gap-2">
        <button type="submit" disabled={disabled} className="flex-1 min-h-11 bg-green-700 hover:bg-green-800 text-white rounded flex items-center justify-center gap-1 disabled:opacity-50">
          <Check size={16} />
          שמור
        </button>
        <button type="button" onClick={onCancel} disabled={disabled} className="flex-1 min-h-11 bg-slate-600 hover:bg-slate-700 text-white rounded flex items-center justify-center gap-1 disabled:opacity-50">
          <X size={16} />
          ביטול
        </button>
      </div>
    </form>
  )
}

const RenameForm = ({ album, disabled, onSave, onCancel }) => {
  const [title, setTitle] = useState(album.title)
  return (
    <form
      className="flex flex-wrap items-center gap-2 p-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (title.trim()) onSave(title.trim())
      }}
    >
      <input className="input-field flex-1 min-w-[12rem]" aria-label="שם האירוע" value={title} onChange={(event) => setTitle(event.target.value)} autoFocus />
      <button type="submit" disabled={disabled || !title.trim()} className="min-h-11 px-4 bg-green-700 hover:bg-green-800 text-white rounded disabled:opacity-50">שמור שם</button>
      <button type="button" onClick={onCancel} disabled={disabled} className="min-h-11 px-4 bg-slate-600 hover:bg-slate-700 text-white rounded disabled:opacity-50">ביטול</button>
    </form>
  )
}

const AdminGallery = () => {
  const [images, setImages] = useState([])
  // 'loading' | 'ready' | 'failed'. Only a 'ready' (live) list may be saved or cleaned up.
  const [loadState, setLoadState] = useState('loading')
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [message, setMessage] = useState(null)

  const [pending, setPending] = useState([])
  const [form, setForm] = useState(EMPTY_FORM)
  const [uploading, setUploading] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const [cleaning, setCleaning] = useState(false)

  const [editingId, setEditingId] = useState(null)
  const [renamingId, setRenamingId] = useState(null)
  const [toggled, setToggled] = useState({})
  const [draggedId, setDraggedId] = useState(null)
  const [filterCategory, setFilterCategory] = useState('הכל')
  const [filterTag, setFilterTag] = useState('')

  const fileInputRef = useRef(null)
  const imagesRef = useRef([])
  const readyRef = useRef(false)
  const pendingRef = useRef([])
  const saveQueue = useRef(Promise.resolve())
  const uploadControl = useRef(null)
  const messageTimer = useRef(null)

  const albums = useMemo(() => groupIntoAlbums(images), [images])
  const allTags = useMemo(
    () => [...new Set(images.flatMap((item) => (Array.isArray(item.tags) ? item.tags : [])))].sort(),
    [images]
  )

  const ready = loadState === 'ready'
  const busy = !ready || saving || cleaning
  const filtering = filterCategory !== 'הכל' || Boolean(filterTag.trim())
  const targetAlbum = albums.find((album) => album.id === form.album)
  const checking = pending.some((entry) => entry.status === 'checking')
  const uploadable = pending.filter((entry) => entry.status === 'ready')

  const visibleAlbums = useMemo(() => {
    const tagQuery = filterTag.trim().toLowerCase()
    return albums
      .map((album) => ({
        album,
        items: album.items.filter((item) =>
          (filterCategory === 'הכל' || item.category === filterCategory) &&
          (!tagQuery || (Array.isArray(item.tags) && item.tags.some((tag) => tag.toLowerCase().includes(tagQuery))))
        )
      }))
      .filter(({ items }) => items.length > 0)
  }, [albums, filterCategory, filterTag])
  const visibleCount = visibleAlbums.reduce((sum, { items }) => sum + items.length, 0)

  const notify = (type, text) => {
    clearTimeout(messageTimer.current)
    setMessage({ type, text })
    if (type === 'success') messageTimer.current = setTimeout(() => setMessage(null), 5000)
  }

  const applyImages = (next) => {
    imagesRef.current = next
    setImages(next)
  }

  const applyPending = (update) => {
    pendingRef.current = update(pendingRef.current)
    setPending(pendingRef.current)
  }
  const patchPending = (key, patch) =>
    applyPending((entries) => entries.map((entry) => (entry.key === key ? { ...entry, ...patch } : entry)))

  const load = async () => {
    setLoadState('loading')
    readyRef.current = false
    try {
      const items = await loadLiveGallery()
      applyImages(items)
      cacheGallery(items)
      readyRef.current = true
      setDirty(false)
      setLoadState('ready')
    } catch (error) {
      console.error('❌ Error loading gallery:', error)
      applyImages(loadCachedGallery())
      setLoadState('failed')
    }
  }

  useEffect(() => {
    load()
    return () => {
      clearTimeout(messageTimer.current)
      uploadControl.current?.abort()
      pendingRef.current.forEach((entry) => URL.revokeObjectURL(entry.preview))
    }
  }, [])

  useEffect(() => {
    if (!dirty && !uploading) return
    const warn = (event) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, uploading])

  /**
   * Applies `update` to the newest list and saves it; local state changes only once the
   * save succeeded. Saves run one after another so none overwrites the other.
   */
  const commit = (update) => {
    const run = saveQueue.current.then(async () => {
      if (!readyRef.current) throw new UserError('הגלריה לא נטענה, ולכן אי אפשר לשמור')
      setSaving(true)
      try {
        const next = update(imagesRef.current)
        await saveGallery(next)
        applyImages(next)
        setDirty(false)
      } finally {
        setSaving(false)
      }
    })
    saveQueue.current = run.catch(() => {})
    return run
  }

  const commitOrWarn = async (update, successText) => {
    try {
      await commit(update)
      notify('success', successText)
      return true
    } catch (error) {
      console.error('❌ Error saving gallery:', error)
      notify('error', errorText(error, 'השמירה נכשלה, ודבר לא השתנה באתר. כדאי לנסות שוב.'))
      return false
    }
  }

  // ── Choosing files ──────────────────────────────────────

  const addFiles = async (fileList) => {
    const known = new Set(pendingRef.current.map((entry) => entry.key))
    const rejected = []
    const added = []
    for (const file of Array.from(fileList)) {
      const reason = rejectReason(file)
      const key = fileKey(file)
      if (reason) {
        rejected.push(`${file.name}: ${reason}`)
      } else if (!known.has(key)) {
        known.add(key)
        const video = isVideoFile(file)
        added.push({
          key, file, video,
          preview: video ? '' : URL.createObjectURL(file),
          status: video ? 'checking' : 'ready',
          progress: 0, error: '', warning: ''
        })
      }
    }
    if (rejected.length) notify('error', rejected.join('\n'))
    else setMessage(null)
    applyPending((entries) => [...entries.filter((entry) => entry.status !== 'done'), ...added])

    // One at a time: decoding several videos together can exhaust a phone
    for (const { key, file } of added.filter((entry) => entry.video)) {
      const isListed = () => pendingRef.current.some((entry) => entry.key === key)
      if (!isListed()) continue
      try {
        const { duration, poster, hevc } = await prepareVideo(file)
        if (!isListed()) continue
        patchPending(key, {
          status: 'ready', duration, poster, hevc, preview: URL.createObjectURL(poster.thumb)
        })
      } catch (error) {
        patchPending(key, { status: 'invalid', error: errorText(error, 'לא הצלחנו לקרוא את הסרטון') })
      }
    }
  }

  const removePending = (key) => {
    applyPending((entries) => entries.filter((entry) => {
      if (entry.key === key) URL.revokeObjectURL(entry.preview)
      return entry.key !== key
    }))
  }

  const handleDrop = (event) => {
    event.preventDefault()
    setDragOver(false)
    if (ready && !uploading) addFiles(event.dataTransfer.files)
  }

  // ── Uploading ───────────────────────────────────────────

  const handleUpload = async () => {
    const albumTitle = form.albumTitle.trim()
    const title = pending.length === 1 ? form.title.trim() : ''
    if (!targetAlbum && !albumTitle && !title) {
      notify('error', pending.length === 1
        ? 'כדאי לכתוב שם אירוע או כותרת, כדי שהמבקרים ידעו במה מדובר'
        : 'צריך לכתוב שם אירוע, כדי שהמבקרים ידעו במה מדובר')
      return
    }

    setUploading(true)
    setMessage(null)
    const control = new AbortController()
    uploadControl.current = control
    const baseId = Date.now()
    const uploaded = []
    const warnings = []
    let failed = 0

    for (const [index, entry] of uploadable.entries()) {
      if (control.signal.aborted) break
      patchPending(entry.key, { status: 'uploading', progress: 0, error: '', warning: '', retrying: false })
      try {
        const files = await uploadMedia(entry, {
          id: baseId + index,
          signal: control.signal,
          onCompress: (progress) => patchPending(entry.key, { status: 'compressing', progress }),
          onWarning: (warning) => {
            patchPending(entry.key, { warning })
            warnings.push(`${entry.file.name}: ${warning}`)
          },
          onProgress: (progress) => patchPending(entry.key, { status: 'uploading', progress, retrying: false }),
          onRetry: () => patchPending(entry.key, { retrying: true })
        })
        uploaded.push({
          id: baseId + index,
          ...(entry.video ? { type: 'video', duration: entry.duration } : {}),
          ...files,
          title,
          description: uploaded.length === 0 ? form.description.trim() : '',
          category: form.category || targetAlbum?.category || 'אחר',
          tags: parseTags(form.tags),
          uploadedAt: new Date().toISOString()
        })
        patchPending(entry.key, { status: 'done', progress: 1 })
      } catch (error) {
        const cancelled = control.signal.aborted
        if (!cancelled) {
          console.error('Upload failed:', entry.file.name, error)
          failed++
        }
        patchPending(entry.key, {
          status: 'ready',
          error: cancelled ? '' : errorText(error, 'ההעלאה נכשלה. אפשר לנסות שוב.')
        })
      }
    }

    const cancelled = control.signal.aborted
    if (uploaded.length > 0) {
      const existingId = targetAlbum && albumIdOf(targetAlbum)
      const album = existingId || newAlbumId()
      const name = targetAlbum
        ? targetAlbum.items.find((item) => item.albumTitle?.trim())?.albumTitle || (existingId ? '' : targetAlbum.title)
        : albumTitle
      const fields = { album, ...(name ? { albumTitle: name } : {}) }
      const addUploaded = (items) => [
        ...(targetAlbum && !existingId ? assignAlbum(items, targetAlbum.items, fields) : items),
        ...uploaded.map((item) => ({ ...item, ...fields }))
      ]

      try {
        await commit(addUploaded)
        if (cancelled) notify('info', `ההעלאה נעצרה. נשמרו בגלריה: ${countFiles(uploaded.length)}.`)
        else if (failed) notify('warning', `נשמרו בגלריה: ${countFiles(uploaded.length)}. לא הועלו: ${countFiles(failed)}, ואפשר לנסות שוב.`)
        else if (warnings.length) notify('warning', [`ההעלאה הושלמה: ${countFiles(uploaded.length)}`, ...warnings].join('\n'))
        else notify('success', `ההעלאה הושלמה: ${countFiles(uploaded.length)}`)
      } catch (error) {
        console.error('❌ Error saving after upload:', error)
        applyImages(addUploaded(imagesRef.current))
        setDirty(true)
        notify('error', 'הקבצים הועלו, אבל הרשימה לא נשמרה. לחצו על "שמור שינויים" לפני שעוזבים את הדף.')
      }

      applyPending((entries) => entries.filter((entry) => {
        if (entry.status === 'done') URL.revokeObjectURL(entry.preview)
        return entry.status !== 'done'
      }))
      // What is left goes to the same album on the next try
      setForm(pendingRef.current.length
        ? { ...form, album: `album-${album}`, albumTitle: '', title: '', description: '' }
        : EMPTY_FORM)
      setToggled((current) => ({ ...current, [`album-${album}`]: true }))
    } else {
      notify(cancelled ? 'info' : 'error', cancelled ? 'ההעלאה בוטלה' : 'ההעלאה נכשלה. אפשר לנסות שוב.')
    }
    uploadControl.current = null
    setUploading(false)
  }

  // ── Changing items ──────────────────────────────────────

  const handleDelete = async (item) => {
    if (!confirm(isVideo(item) ? 'למחוק את הסרטון?' : 'למחוק את התמונה?')) return
    // List first, files second: a failed save must not leave an item without its files
    const saved = await commitOrWarn((items) => items.filter(({ id }) => id !== item.id), 'נמחק מהגלריה')
    if (!saved) return
    const left = await deleteFiles(storagePathsOf(item))
    if (left) notify('warning', 'הפריט הוסר מהגלריה, אבל חלק מהקבצים נשארו באחסון. אפשר להסיר אותם ב"בדיקת אחסון".')
  }

  const handleSaveEdit = async (id, changes) => {
    const saved = await commitOrWarn(
      (items) => pinBatch(items, id).map((item) => (item.id === id ? { ...item, ...changes } : item)),
      'השינויים נשמרו'
    )
    if (saved) setEditingId(null)
  }

  const handleRename = async (album, albumTitle) => {
    const id = albumIdOf(album) || newAlbumId()
    const saved = await commitOrWarn(
      (items) => assignAlbum(items, album.items, { album: id, albumTitle }),
      'שם האירוע נשמר'
    )
    if (!saved) return
    setRenamingId(null)
    setToggled((current) => ({ ...current, [`album-${id}`]: true }))
    setForm((current) => (current.album === album.id ? { ...current, album: `album-${id}` } : current))
  }

  /** Moves an item to the place of another one, by id so filters cannot confuse it. */
  const moveItem = (id, targetId) => {
    if (busy || id === targetId) return
    const next = [...imagesRef.current]
    const from = next.findIndex((item) => item.id === id)
    const to = next.findIndex((item) => item.id === targetId)
    if (from < 0 || to < 0) return
    next.splice(to, 0, ...next.splice(from, 1))
    applyImages(next)
    setDirty(true)
  }

  // ── Storage check ───────────────────────────────────────

  const handleStorageCheck = async () => {
    setCleaning(true)
    notify('info', 'בודק את האחסון...')
    try {
      // Judge by the live list as well as this screen: a file used by either one stays
      const live = await loadLiveGallery()
      if (live.length === 0) {
        notify('warning', 'הגלריה באתר ריקה, ולכן לא מוחקים קבצים באופן אוטומטי.')
        return
      }
      const { total, orphans, broken: missing } = await inspectStorage([...live, ...imagesRef.current])
      const brokenIds = new Set(missing.map((item) => item.id))

      if (!orphans.length && !brokenIds.size) {
        notify('success', 'האחסון תקין, אין מה לנקות')
        return
      }

      const done = []
      if (brokenIds.size && confirm(`פריטים בגלריה שהקבצים שלהם חסרים: ${brokenIds.size}. להסיר מהגלריה?`)) {
        await commit((items) => items.filter((item) => !brokenIds.has(item.id)))
        done.push(`פריטים שהוסרו: ${brokenIds.size}`)
      }
      if (orphans.length && confirm(`קבצים באחסון שאינם בשימוש בגלריה: ${orphans.length} מתוך ${total}. למחוק לצמיתות?`)) {
        const left = await deleteFiles(orphans)
        done.push(`קבצים מיותרים שנמחקו: ${orphans.length - left} מתוך ${orphans.length}`)
      }
      notify('success', done.join('\n') || 'לא בוצע שינוי')
    } catch (error) {
      console.error('Storage check failed:', error)
      notify('error', errorText(error, 'בדיקת האחסון נכשלה. כדאי לנסות שוב.'))
    } finally {
      setCleaning(false)
    }
  }

  const handleSave = () => commitOrWarn((items) => items, 'הגלריה נשמרה')

  const isOpen = (album, index) => filtering || (toggled[album.id] ?? index === 0)

  return (
    <div className="space-y-6 animate-fade-in max-w-full">
      <div className="card !p-4 sm:!p-8">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <h2 className="text-2xl font-bold text-slate-800 flex items-center gap-3">
            <Image className="text-primary-600" size={32} />
            ניהול גלריה
          </h2>
          <button
            type="button"
            onClick={handleSave}
            disabled={busy || uploading || !dirty}
            className="btn-primary disabled:opacity-50 flex items-center gap-2"
          >
            <Save size={18} />
            {saving ? 'שומר...' : 'שמור שינויים'}
          </button>
        </div>

        {loadState === 'failed' && (
          <div className="mb-6">
            <Message type="error">
              <p className="font-bold flex items-center gap-2"><AlertTriangle size={18} /> הגלריה לא נטענה מהאתר</p>
              <p className="mt-1">
                {images.length > 0 ? 'מוצג עותק ישן שנשמר בדפדפן. ' : ''}
                כדי לא לדרוס את הגלריה הקיימת, אי אפשר להעלות או לשנות עד שהיא תיטען.
              </p>
              <button type="button" onClick={load} className="mt-3 min-h-11 px-4 bg-red-700 hover:bg-red-800 text-white rounded inline-flex items-center gap-2">
                <RefreshCw size={16} />
                נסה שוב
              </button>
            </Message>
          </div>
        )}

        {/* Upload */}
        <section className="mb-8 p-4 sm:p-6 bg-slate-50 rounded-lg">
          <h3 className="text-lg font-bold text-slate-800 mb-4">הוספת תמונות וסרטונים</h3>
          <fieldset disabled={!ready || uploading} className="space-y-4 min-w-0">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(event) => {
                event.preventDefault()
                setDragOver(true)
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={handleDrop}
              className={`w-full border-2 border-dashed rounded-lg p-6 text-center transition-colors disabled:opacity-50 ${dragOver ? 'border-primary-600 bg-primary-50' : 'border-slate-300 hover:border-primary-500 hover:bg-slate-100'}`}
            >
              <Upload className="mx-auto mb-2 text-slate-400" size={36} />
              <span className="block text-slate-700 font-medium">בחרו תמונות וסרטונים, או גררו אותם לכאן</span>
              <span className="block text-sm text-slate-500 mt-1">תמונות עד 10MB · סרטונים עד 5 דקות, והם מכווצים אוטומטית</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,video/mp4,video/quicktime,video/webm,.mp4,.m4v,.mov,.webm"
              multiple
              aria-label="בחירת תמונות וסרטונים"
              onChange={(event) => {
                addFiles(event.target.files)
                event.target.value = ''
              }}
              className="hidden"
            />

            {pending.length > 0 && (
              <ul className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {pending.map((entry) => (
                  <PendingFile key={entry.key} entry={entry} uploading={uploading} onRemove={() => removePending(entry.key)} />
                ))}
              </ul>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Field label="לאן להוסיף" icon={FolderOpen}>
                <select className="input-field" value={targetAlbum ? form.album : NEW_ALBUM} onChange={(event) => setForm({ ...form, album: event.target.value })}>
                  <option value={NEW_ALBUM}>אירוע חדש</option>
                  {albums.map((album) => (
                    <option key={album.id} value={album.id}>{album.title} ({formatCounts(album)})</option>
                  ))}
                </select>
              </Field>
              {!targetAlbum && (
                <Field label="שם האירוע" hint="השם שהמבקרים יראו מעל כל התמונות והסרטונים שמועלים עכשיו">
                  <input type="text" className="input-field" placeholder="לדוגמה: הכנסת ספר תורה" value={form.albumTitle} onChange={(event) => setForm({ ...form, albumTitle: event.target.value })} />
                </Field>
              )}
              {pending.length === 1 && (
                <Field label="כותרת (לא חובה)">
                  <input type="text" className="input-field" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} />
                </Field>
              )}
              <Field label="קטגוריה" icon={Tag}>
                <select className="input-field" value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })}>
                  <CategoryOptions />
                </select>
              </Field>
              <Field label="תגיות" icon={Tag} hint="מופרדות בפסיק">
                <input type="text" className="input-field" placeholder="לדוגמה: שבת, חנוכה, שיעור" value={form.tags} onChange={(event) => setForm({ ...form, tags: event.target.value })} />
              </Field>
            </div>
            <Field label="תיאור (לא חובה)">
              <textarea className="input-field" rows="2" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
            </Field>
          </fieldset>

          <div className="flex flex-wrap items-center gap-3 mt-4">
            <button
              type="button"
              onClick={handleUpload}
              disabled={busy || uploading || checking || uploadable.length === 0}
              className="btn-secondary flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Upload size={18} />
              {uploading ? 'מעלה...' : checking ? 'בודק סרטונים...' : uploadable.length ? `העלה ${countFiles(uploadable.length)}` : 'העלה'}
            </button>
            {uploading && (
              <>
                <button type="button" onClick={() => uploadControl.current?.abort()} className="min-h-11 px-4 border border-red-300 text-red-700 hover:bg-red-50 rounded">
                  בטל העלאה
                </button>
                <span className="text-sm text-slate-600">יש להשאיר את הדף פתוח עד לסיום</span>
              </>
            )}
          </div>
        </section>

        {/* Filters */}
        {images.length > 0 && (
          <section className="mb-6 p-4 bg-slate-50 rounded-lg">
            <h3 className="font-bold text-slate-800 flex items-center gap-2 mb-3">
              <Filter size={18} className="text-slate-600" />
              סינון
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Field label="לפי קטגוריה">
                <select value={filterCategory} onChange={(event) => setFilterCategory(event.target.value)} className="input-field">
                  <option value="הכל">הכל ({images.length})</option>
                  {CATEGORIES.map((category) => {
                    const count = images.filter((item) => item.category === category).length
                    return count > 0 && <option key={category} value={category}>{category} ({count})</option>
                  })}
                </select>
              </Field>
              <Field label="לפי תגית">
                <input type="text" list="gallery-tags" value={filterTag} onChange={(event) => setFilterTag(event.target.value)} className="input-field" placeholder="חפש תגית..." />
                <datalist id="gallery-tags">
                  {allTags.map((tag) => <option key={tag} value={tag} />)}
                </datalist>
              </Field>
            </div>
          </section>
        )}

        {/* Albums */}
        <section>
          <h3 className="text-lg font-bold text-slate-800">
            בגלריה ({visibleCount}{filtering ? ` מתוך ${images.length}` : ''})
          </h3>
          {images.length > 0 && (
            <p className="text-sm text-slate-600 mb-4">
              אפשר לשנות את הסדר בגרירה או בחצים. התמונה הראשונה בכל אירוע היא תמונת השער.
            </p>
          )}
          {loadState === 'loading' && <p className="text-center py-12 text-slate-500">טוען את הגלריה...</p>}
          {ready && images.length === 0 && (
            <div className="text-center py-12 text-slate-500">
              <Image className="mx-auto mb-3" size={48} />
              <p>הגלריה ריקה</p>
            </div>
          )}
          {images.length > 0 && visibleCount === 0 && <p className="text-center py-12 text-slate-500">אין פריטים שמתאימים לסינון</p>}

          <div className="space-y-3">
            {visibleAlbums.map(({ album, items }, index) => {
              const open = isOpen(album, index)
              return (
                <div key={album.id} className="border border-slate-200 rounded-lg">
                  {renamingId === album.id ? (
                    <RenameForm album={album} disabled={busy} onSave={(title) => handleRename(album, title)} onCancel={() => setRenamingId(null)} />
                  ) : (
                    <div className="flex items-center gap-1 p-2">
                      <button
                        type="button"
                        aria-expanded={open}
                        onClick={() => setToggled({ ...toggled, [album.id]: !open })}
                        className="flex-1 min-w-0 min-h-11 flex items-center gap-3 text-right rounded hover:bg-slate-50 p-1"
                      >
                        <ChevronDown size={20} className={`shrink-0 text-slate-500 transition-transform ${open ? '' : 'rotate-90'}`} />
                        <img src={album.cover.urls?.thumb || getMedium(album.cover)} alt="" loading="lazy" className="w-14 h-12 shrink-0 object-cover rounded bg-slate-200" />
                        <span className="min-w-0">
                          <span className="block font-bold text-slate-800 truncate">{album.title}</span>
                          <span className="block text-sm text-slate-500">
                            {formatCounts(album)}
                            {album.latest > 0 && ` · ${new Date(album.latest).toLocaleDateString('he-IL')}`}
                          </span>
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setRenamingId(album.id)}
                        className="shrink-0 min-h-11 px-3 text-sm text-primary-700 hover:bg-primary-50 rounded flex items-center gap-1 disabled:opacity-40"
                      >
                        <Edit2 size={14} />
                        שנה שם
                      </button>
                    </div>
                  )}

                  {open && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 p-3 border-t border-slate-200">
                      {items.map((item, position) => {
                        const editing = editingId === item.id
                        return (
                          <div
                            key={item.id}
                            draggable={!editing && !busy}
                            onDragStart={() => setDraggedId(item.id)}
                            onDragEnter={() => {
                              // Order only has meaning inside an album
                              if (items.some(({ id }) => id === draggedId)) moveItem(draggedId, item.id)
                            }}
                            onDragOver={(event) => event.preventDefault()}
                            onDragEnd={() => setDraggedId(null)}
                            className={`border border-slate-200 rounded-lg overflow-hidden bg-white ${editing ? '' : 'cursor-move'} ${draggedId === item.id ? 'opacity-50' : ''}`}
                          >
                            <div className="relative">
                              <img src={getMedium(item)} alt={item.title || album.title} loading="lazy" draggable={false} className="w-full h-44 object-cover bg-slate-200" />
                              {isVideo(item) && (
                                <span className="absolute bottom-2 left-2 bg-black/75 text-white text-xs px-2 py-1 rounded flex items-center gap-1" dir="ltr">
                                  <Play size={12} fill="currentColor" />
                                  {formatDuration(item.duration)}
                                </span>
                              )}
                            </div>
                            {editing ? (
                              <EditForm item={item} disabled={busy} onSave={(changes) => handleSaveEdit(item.id, changes)} onCancel={() => setEditingId(null)} />
                            ) : (
                              <div className="p-3">
                                <p className={`truncate ${hasRealTitle(item) ? 'font-medium text-slate-800' : 'text-slate-400'}`}>
                                  {hasRealTitle(item) ? item.title : 'ללא כותרת'}
                                </p>
                                <p className="text-xs text-slate-500 truncate min-h-[1rem]">
                                  {[item.category, ...(Array.isArray(item.tags) ? item.tags : [])].filter(Boolean).join(' · ')}
                                </p>
                                <div className="flex items-center mt-1 -mx-1">
                                  <IconButton label="הזז אחורה" icon={ChevronRight} disabled={busy || position === 0} onClick={() => moveItem(item.id, items[position - 1].id)} />
                                  <IconButton label="הזז קדימה" icon={ChevronLeft} disabled={busy || position === items.length - 1} onClick={() => moveItem(item.id, items[position + 1].id)} />
                                  <span className="flex-1" />
                                  <IconButton label="ערוך" icon={Edit2} disabled={busy} onClick={() => setEditingId(item.id)} className="text-primary-700 hover:bg-primary-50" />
                                  <IconButton label="מחק" icon={Trash2} disabled={busy} onClick={() => handleDelete(item)} className="text-red-700 hover:bg-red-50" />
                                </div>
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </section>

        {ready && images.length > 0 && (
          <div className="mt-8 pt-4 border-t border-slate-200 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleStorageCheck}
              disabled={busy || uploading || dirty}
              className="min-h-11 px-4 text-sm border border-slate-300 text-slate-700 hover:bg-slate-50 rounded flex items-center gap-2 disabled:opacity-50"
            >
              <Wrench size={16} />
              {cleaning ? 'בודק...' : 'בדיקת אחסון'}
            </button>
            <p className="text-sm text-slate-500">מאתר קבצים מיותרים ופריטים שהקבצים שלהם חסרים. דבר לא נמחק בלי אישור.</p>
          </div>
        )}
      </div>

      {/* Always in view, since the page is long and actions happen all along it */}
      {(message || dirty) && createPortal(
        <div className="fixed bottom-4 inset-x-4 z-50 mx-auto max-w-xl max-h-[60vh] overflow-y-auto space-y-2 rounded-lg shadow-lg" dir="rtl">
          {message && (
            <div className="relative">
              <Message type={message.type}><div className="pl-10">{message.text}</div></Message>
              <div className="absolute top-1.5 left-1.5">
                <IconButton label="סגור הודעה" icon={X} onClick={() => setMessage(null)} />
              </div>
            </div>
          )}
          {dirty && (
            <Message type="warning">
              <div className="flex items-center justify-between gap-3">
                <span>יש שינויים שעדיין לא נשמרו</span>
                <button type="button" onClick={handleSave} disabled={busy || uploading} className="shrink-0 min-h-11 px-4 bg-primary-600 hover:bg-primary-700 text-white rounded disabled:opacity-50">
                  {saving ? 'שומר...' : 'שמור שינויים'}
                </button>
              </div>
            </Message>
          )}
        </div>,
        document.body
      )}
    </div>
  )
}

export default AdminGallery
