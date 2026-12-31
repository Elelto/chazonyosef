// Gallery admin: calls to the upload function and the upload of one photo or video.
import imageCompression from 'browser-image-compression'
import { fetchFromFirebase, saveToFirebase } from './api'
import { compressVideo, isLightEnough } from './videoCompress'
import {
  MAX_SOURCE_BYTES, MAX_VIDEO_BYTES, MAX_VIDEO_SECONDS, cancelSession, getVideoType, isHevc, readVideo, uploadResumable
} from './videoUpload'

const MAX_PHOTO_BYTES = 10 * 1024 * 1024
const PHOTO_SIZES = { thumb: 400, medium: 800, large: 1600 }
const EXTENSIONS = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' }
const IS_LOCAL = ['localhost', '127.0.0.1'].includes(window.location.hostname)

const VIDEO_HELP = 'כדאי להמיר אותו ל-MP4 (H.264). באייפון: הגדרות ← מצלמה ← פורמטים ← "התאימות המרבית".'

/** Error whose message is Hebrew and safe to show to the admin. */
export class UserError extends Error {}

// ── Server calls ──────────────────────────────────────────

const callOnce = async (body) => {
  const user = window.netlifyIdentity?.currentUser()
  const token = user ? await user.jwt() : null
  const response = await fetch('/.netlify/functions/upload-gallery', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: JSON.stringify(body)
  })
  const data = await response.json().catch(() => ({}))
  if (response.ok) return data
  if (response.status === 401) throw new UserError('החיבור פג. יש להתחבר מחדש')
  throw Object.assign(new Error(data.error || `Gallery function error (${response.status})`), {
    status: response.status
  })
}

/** All actions but start-video can safely be repeated after a network or server failure. */
const galleryFunction = async (body, retries = 2) => {
  for (let attempt = 0; ; attempt++) {
    try {
      return await callOnce(body)
    } catch (error) {
      const temporary = !(error instanceof UserError) && (!error.status || error.status >= 500)
      if (!temporary || attempt >= retries) throw error
      await new Promise((resolve) => setTimeout(resolve, 800 * (attempt + 1)))
    }
  }
}

/** Loads the live list. Throws rather than ever returning a cached or partial copy. */
export const loadLiveGallery = async () => {
  let data
  if (IS_LOCAL) {
    data = await fetchFromFirebase('firebase-gallery')
    if (Array.isArray(data)) data = { images: data } // written by older local versions
  } else {
    // Unique address + no-store: the service worker must not answer with an old list
    const response = await fetch(`/.netlify/functions/firebase-gallery?t=${Date.now()}`, { cache: 'no-store' })
    if (!response.ok) throw new Error(`Gallery load failed (${response.status})`)
    data = await response.json()
  }
  if (!Array.isArray(data?.images)) throw new Error('Gallery load returned no list')
  return data.images
}

export const loadCachedGallery = () => {
  try {
    const saved = JSON.parse(localStorage.getItem('gallery'))
    const items = Array.isArray(saved) ? saved : saved?.images
    return Array.isArray(items) ? items : []
  } catch {
    return []
  }
}

export const cacheGallery = (items) => {
  if (IS_LOCAL) return // locally this key is the "server" copy, written by saveToFirebase
  try {
    localStorage.setItem('gallery', JSON.stringify(items))
  } catch {
    // The cache is only a convenience
  }
}

export const saveGallery = async (items) => {
  // A long video upload can outlive the login token, and jwt() renews it
  await window.netlifyIdentity?.currentUser()?.jwt()
  await saveToFirebase('firebase-gallery', { images: items })
  cacheGallery(items)
}

// ── Stored files ──────────────────────────────────────────

const pathFromUrl = (url) => {
  const match = /\/(gallery\/[^?#]+)/.exec(url || '')
  try {
    return match && decodeURIComponent(match[1])
  } catch {
    return null
  }
}

/** Every storage path an item uses, including old items that only kept a URL. */
export const storagePathsOf = (item) => [...new Set([
  ...Object.values(item.storagePaths || {}),
  item.storagePath,
  ...Object.values(item.urls || {}).map(pathFromUrl),
  pathFromUrl(item.url)
].filter(Boolean))]

/** Deletes files and returns how many are still there. */
export const deleteFiles = async (paths) => {
  let failed = 0
  for (const storagePath of paths) {
    try {
      await galleryFunction({ action: 'delete', storagePath })
    } catch (error) {
      console.warn(`Could not delete ${storagePath}:`, error)
      failed++
    }
  }
  return failed
}

const RECENT_MS = 2 * 60 * 60 * 1000

const isRecent = ({ path, created }) => {
  const time = Date.parse(created) || Number(/^gallery\/(\d{13})_/.exec(path)?.[1]) || 0
  return Date.now() - time < RECENT_MS
}

/**
 * Compares storage with the list. `orphans` are files no item uses (skipping fresh ones,
 * which may belong to an upload still running elsewhere); `broken` are items whose files
 * are really gone.
 */
export const inspectStorage = async (items) => {
  const result = await galleryFunction({ action: 'list' })
  const files = result.files || (result.paths || []).map((path) => ({ path }))
  const stored = new Set(files.map((file) => file.path))
  const used = new Set(items.flatMap(storagePathsOf))

  const isBroken = (item) => {
    const paths = storagePathsOf(item)
    if (item.type === 'video' && !stored.has(item.storagePaths?.video)) return true
    return paths.length > 0 && !paths.some((path) => stored.has(path))
  }
  return {
    total: files.length,
    orphans: files.filter((file) => !used.has(file.path) && !isRecent(file)).map((file) => file.path),
    broken: files.length > 0 ? items.filter(isBroken) : []
  }
}

// ── Preparing files ───────────────────────────────────────

const compressPhoto = async (file) => {
  const versions = {}
  for (const [name, maxWidthOrHeight] of Object.entries(PHOTO_SIZES)) {
    versions[name] = await imageCompression(file, {
      maxSizeMB: 1,
      maxWidthOrHeight,
      useWebWorker: true,
      fileType: 'image/webp',
      initialQuality: 0.85
    })
  }
  return versions
}

/** Returns a Hebrew reason for refusing a file, or null. */
export const rejectReason = (file) => {
  if (getVideoType(file)) {
    return file.size > MAX_SOURCE_BYTES ? 'הסרטון גדול מדי (עד 1GB)' : null
  }
  if (file.type.startsWith('video/')) return 'סוג הסרטון לא נתמך. אפשר MP4, MOV או WebM'
  if (!file.type.startsWith('image/')) return 'אפשר להעלות רק תמונות וסרטונים'
  return file.size > MAX_PHOTO_BYTES ? 'התמונה גדולה מדי (עד 10MB)' : null
}

export const isVideoFile = (file) => Boolean(getVideoType(file))

/** Checks that a video plays here and makes its poster. */
export const prepareVideo = async (file) => {
  const hevc = getVideoType(file) !== 'video/webm' && await isHevc(file).catch(() => false)
  let result
  try {
    result = await readVideo(file)
  } catch (error) {
    console.warn('Video could not be read:', error)
    throw new UserError(`הדפדפן לא מצליח להציג את הסרטון, ולכן גם רבים מהגולשים לא יראו אותו. ${VIDEO_HELP}`)
  }
  if (result.duration > MAX_VIDEO_SECONDS + 1) {
    throw new UserError(`הסרטון ארוך מדי: אפשר עד ${MAX_VIDEO_SECONDS / 60} דקות. כדאי לקצר אותו בטלפון ולנסות שוב.`)
  }
  return { ...result, hevc }
}

// A retry after a failed upload should not compress the same video again
const compressed = new WeakMap()

/** The file to upload for a video: compressed, or the original when that is the better one. */
const shrinkVideo = async ({ file, duration, hevc }, { signal, onProgress, onWarning }) => {
  if (compressed.has(file)) return compressed.get(file)
  const type = getVideoType(file)
  let result = file
  if (!isLightEnough({ file, type, duration, hevc })) {
    try {
      const smaller = await compressVideo(file, { signal, onProgress })
      // Anything but a plain MP4 is converted even if it does not shrink, so it plays everywhere
      if (smaller.size < file.size || type !== 'video/mp4' || hevc) result = smaller
    } catch (error) {
      signal.throwIfAborted()
      console.warn('Video could not be compressed:', error)
      if (file.size <= MAX_VIDEO_BYTES) {
        onWarning(hevc
          ? `הסרטון הועלה בלי כיווץ, ובחלק מהמכשירים הוא לא יתנגן. ${VIDEO_HELP}`
          : 'הדפדפן הזה לא יכול לכווץ את הסרטון, ולכן הוא הועלה כמו שהוא.')
      }
    }
  }
  if (result.size > MAX_VIDEO_BYTES) {
    throw new UserError(result === file
      ? 'הדפדפן הזה לא הצליח לכווץ את הסרטון, והוא גדול מדי (עד 100MB). כדאי לנסות מ-Chrome או Edge במחשב, או לקצר אותו.'
      : 'הסרטון גדול מדי גם אחרי כיווץ (עד 100MB). כדאי לקצר אותו.')
  }
  compressed.set(file, result)
  return result
}

// ── Uploading one item ────────────────────────────────────

const toDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })

/**
 * Uploads one photo or video and returns its { urls, storagePaths }. If any part fails
 * or the admin cancels, whatever was already stored is deleted before the error is thrown.
 */
export const uploadMedia = async (entry, { id, signal, onProgress, onRetry, onCompress, onWarning }) => {
  const { poster } = entry
  let { file } = entry
  const urls = {}
  const storagePaths = {}
  const started = []
  let sessionUrl = null

  try {
    if (getVideoType(file)) {
      file = await shrinkVideo(entry, { signal, onProgress: onCompress, onWarning })
      onProgress(0)
    }
    const videoType = getVideoType(file)
    const versions = videoType ? poster : await compressPhoto(file)
    const imageShare = videoType ? 0.05 : 1 // the poster is a sliver of a video upload

    const baseName = file.name.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80)
    const names = Object.keys(versions)
    for (const [index, name] of names.entries()) {
      signal.throwIfAborted()
      const blob = versions[name]
      const extension = EXTENSIONS[blob.type]
      if (!extension) throw new Error(`Unexpected image type ${blob.type}`)
      const fileName = `${id}_${baseName}_${name}.${extension}`
      started.push(`gallery/${fileName}`)
      const result = await galleryFunction({
        action: 'upload',
        fileData: await toDataUrl(blob),
        fileName,
        contentType: blob.type
      })
      urls[name] = result.url
      storagePaths[name] = result.storagePath
      onProgress(((index + 1) / names.length) * imageShare)
    }

    if (videoType) {
      signal.throwIfAborted()
      const session = await galleryFunction({ action: 'start-video', contentType: videoType, size: file.size })
      sessionUrl = session.uploadUrl
      started.push(session.storagePath)
      await uploadResumable(file, session.uploadUrl, {
        signal,
        onRetry,
        onProgress: (part) => onProgress(imageShare + part * (0.99 - imageShare))
      })
      const result = await galleryFunction({ action: 'finish-video', storagePath: session.storagePath })
      urls.video = result.url
      storagePaths.video = result.storagePath
    }

    signal.throwIfAborted()
    onProgress(1)
    return { urls, storagePaths }
  } catch (error) {
    if (sessionUrl) await cancelSession(sessionUrl)
    await deleteFiles(started)
    throw error
  }
}
