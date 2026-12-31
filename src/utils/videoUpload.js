// Browser-side video handling: format check, poster frame and resumable upload.

export const MAX_VIDEO_BYTES = 100 * 1024 * 1024 // stored file; keep in sync with upload-gallery.js
export const MAX_SOURCE_BYTES = 1024 * 1024 * 1024 // chosen file, before compression
export const MAX_VIDEO_SECONDS = 5 * 60

const TYPE_BY_EXTENSION = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime'
}

/** Supported video type of a file, or null. Windows often reports no type for .mov. */
export const getVideoType = (file) => {
  const type = file.type.split(';')[0].toLowerCase()
  if (Object.values(TYPE_BY_EXTENSION).includes(type)) return type
  const extension = file.name.split('.').pop().toLowerCase()
  return TYPE_BY_EXTENSION[extension] || null
}

// ── Codec ─────────────────────────────────────────────────

/**
 * True when an MP4/MOV holds HEVC (H.265), the iPhone default that many browsers
 * cannot play. Walks the top-level boxes to `moov`, which lists the codecs.
 */
export const isHevc = async (file) => {
  let offset = 0
  while (offset + 8 <= file.size) {
    const header = new DataView(await file.slice(offset, offset + 16).arrayBuffer())
    let size = header.getUint32(0)
    const type = String.fromCharCode(...new Uint8Array(header.buffer, 4, 4))
    if (size === 1 && header.byteLength >= 16) size = Number(header.getBigUint64(8))
    if (size === 0) size = file.size - offset
    if (size < 8) return false
    if (type === 'moov') {
      const moov = file.slice(offset, offset + Math.min(size, 20 * 1024 * 1024))
      return /hvc1|hev1|dvh1|dvhe/.test(new TextDecoder('latin1').decode(await moov.arrayBuffer()))
    }
    offset += size
  }
  return false
}

// ── Poster ────────────────────────────────────────────────

const POSTER_SIZES = { thumb: 400, medium: 800, large: 1600 }
const DARK_LUMA = 28

const waitFor = (video, event, timeout = 15000) =>
  new Promise((resolve, reject) => {
    const done = (callback, value) => {
      clearTimeout(timer)
      video.removeEventListener(event, onEvent)
      video.removeEventListener('error', onError)
      callback(value)
    }
    const onEvent = () => done(resolve)
    const onError = () => done(reject, new Error('unplayable'))
    const timer = setTimeout(() => done(reject, new Error('unplayable')), timeout)
    video.addEventListener(event, onEvent)
    video.addEventListener('error', onError)
  })

const seek = async (video, time) => {
  const seeked = waitFor(video, 'seeked')
  video.currentTime = time
  await seeked
}

const drawFrame = (video, maxSize) => {
  const scale = Math.min(1, maxSize / Math.max(video.videoWidth, video.videoHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
  canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height)
  return canvas
}

const brightness = (video) => {
  const canvas = drawFrame(video, 32)
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
  let sum = 0
  for (let i = 0; i < data.length; i += 4) {
    sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
  }
  return sum / (data.length / 4)
}

const toBlob = (canvas, type, quality) =>
  new Promise((resolve) => canvas.toBlob(resolve, type, quality))

const encode = async (canvas) => {
  let blob = await toBlob(canvas, 'image/webp', 0.85)
  // Safari cannot write WebP and silently returns a (large) PNG
  if (blob?.type !== 'image/webp') blob = await toBlob(canvas, 'image/jpeg', 0.85)
  if (!blob) throw new Error('unplayable')
  return blob
}

/**
 * Reads the duration and makes the poster in three sizes.
 * Throws Error('unplayable') when this browser cannot decode the picture.
 */
export const readVideo = async (file) => {
  const video = document.createElement('video')
  const url = URL.createObjectURL(file)
  try {
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'
    const loaded = waitFor(video, 'loadeddata', 20000)
    video.src = url
    video.load()
    await loaded
    if (!video.videoWidth) throw new Error('unplayable') // sound decodes, picture does not

    if (!Number.isFinite(video.duration)) {
      // Recorded WebM has no duration until the browser has looked at its end
      const known = waitFor(video, 'durationchange')
      video.currentTime = 1e7
      await known
    }
    const duration = Number.isFinite(video.duration) ? video.duration : 0

    // Many videos open on black, so take the first moment that is not dark
    let best = { time: 0, luma: -1 }
    for (const time of [Math.min(1, duration * 0.1), duration * 0.25, duration * 0.5, duration * 0.75]) {
      await seek(video, time)
      const luma = brightness(video)
      if (luma > best.luma) best = { time, luma }
      if (luma >= DARK_LUMA) break
    }
    if (Math.abs(video.currentTime - best.time) > 0.01) await seek(video, best.time)

    const poster = {}
    for (const [name, maxSize] of Object.entries(POSTER_SIZES)) {
      poster[name] = await encode(drawFrame(video, maxSize))
    }
    return { duration: Math.round(duration * 10) / 10, poster }
  } finally {
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}

// ── Resumable upload ──────────────────────────────────────

const STALL_MS = 90 * 1000
const MAX_FAILURES = 6

const abortError = () => new DOMException('Upload cancelled', 'AbortError')

const sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError())
    const onAbort = () => {
      clearTimeout(timer)
      reject(abortError())
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })

/** One PUT to the session. status 0 means the network failed or stalled. */
const put = (url, body, { contentRange, onProgress, signal }) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError())
    const xhr = new XMLHttpRequest()
    let sentAll = false
    let stallTimer
    const watch = () => {
      clearTimeout(stallTimer)
      stallTimer = setTimeout(() => xhr.abort(), STALL_MS)
    }
    const onAbort = () => xhr.abort()

    xhr.open('PUT', url)
    if (contentRange) xhr.setRequestHeader('Content-Range', contentRange)
    xhr.upload.onprogress = (event) => {
      watch()
      onProgress?.(event.loaded)
    }
    xhr.upload.onload = () => {
      sentAll = true
      watch()
    }
    xhr.onloadend = () => {
      clearTimeout(stallTimer)
      signal?.removeEventListener('abort', onAbort)
      if (signal?.aborted) return reject(abortError())
      resolve({
        status: xhr.status,
        sentAll,
        range: xhr.status === 308 ? xhr.getResponseHeader('Range') : null
      })
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    watch()
    xhr.send(body)
  })

const isDone = (status) => status === 200 || status === 201
const isTemporary = (status) => status === 0 || status === 408 || status === 429 || status >= 500

/**
 * Sends the file to a Google Cloud Storage resumable session. After a network failure
 * it asks the session how much arrived and continues from there.
 */
export const uploadResumable = async (file, uploadUrl, { onProgress, onRetry, signal, retryDelay = 1000 } = {}) => {
  const { size } = file
  let offset = 0
  let failures = 0
  let sentAll = false

  for (;;) {
    const start = offset
    const result = await put(uploadUrl, start ? file.slice(start) : file, {
      contentRange: start ? `bytes ${start}-${size - 1}/${size}` : undefined,
      onProgress: (loaded) => onProgress?.(Math.min(1, (start + loaded) / size)),
      signal
    })
    if (isDone(result.status)) return
    if (result.status !== 308 && !isTemporary(result.status)) {
      throw new Error(`Video upload failed (${result.status})`)
    }
    sentAll ||= result.sentAll

    // Ask the session what it already has
    for (;;) {
      failures++
      if (failures > MAX_FAILURES) {
        // Everything was sent but no answer could be read: finish-video checks the real file
        if (sentAll) return
        throw new Error('Video upload failed (network)')
      }
      onRetry?.()
      await sleep(Math.min(retryDelay * 2 ** (failures - 1), 20000), signal)
      const state = await put(uploadUrl, null, { contentRange: `bytes */${size}`, signal })
      if (isDone(state.status)) return
      if (state.status === 308) {
        // No readable Range header: start over, the session skips bytes it already has
        const last = /(\d+)\s*$/.exec(state.range || '')
        offset = last ? Number(last[1]) + 1 : 0
        if (offset > start) failures = 0
        break
      }
      if (!isTemporary(state.status)) throw new Error(`Video upload failed (${state.status})`)
    }
  }
}

/** Best effort: tells Google to drop a session that will not be finished. */
export const cancelSession = (uploadUrl) =>
  fetch(uploadUrl, { method: 'DELETE' }).catch(() => {})
