// Netlify Function for secure gallery uploads/deletes via Firebase Admin SDK.
// Photos arrive as base64 in the request body. Videos are too large for a function
// body (~6MB), so the browser sends them straight to Google Cloud Storage through a
// resumable session: start-video -> PUT to uploadUrl -> finish-video.
import { randomBytes } from 'node:crypto'
import { getStorage, verifyAuth } from './firebase-admin.js'

const GALLERY_PREFIX = 'gallery/'
const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const MAX_VIDEO_BYTES = 100 * 1024 * 1024 // keep in sync with src/utils/videoUpload.js
const CACHE_CONTROL = 'public, max-age=31536000, immutable' // names are never reused

const IMAGE_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp']
const VIDEO_EXTENSIONS = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' }

const SAFE_FILE_NAME = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,199}$/
const VIDEO_PATH = /^gallery\/\d{10,16}_[a-f0-9]{16}_video\.(mp4|webm|mov)$/

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Allow-Methods': 'POST',
  'Content-Type': 'application/json'
}

const reply = (statusCode, body) => ({ statusCode, headers, body: JSON.stringify(body) })
const fail = (statusCode, error) => reply(statusCode, { error })

const publicUrlOf = (bucket, storagePath) =>
  `https://storage.googleapis.com/${bucket.name}/${storagePath}`

const isNotFound = (error) => Number(error?.code) === 404

/** Returns the request origin if this site owns it, otherwise null. */
const getAllowedOrigin = (event) => {
  const requested = event.headers?.origin || event.headers?.Origin
  let url
  try {
    url = new URL(requested)
  } catch {
    return null
  }
  const { origin, protocol, hostname } = url

  if (protocol === 'http:' && (hostname === 'localhost' || hostname === '127.0.0.1')) return origin
  if (protocol !== 'https:') return null

  const allowed = ['https://chazonyosef.org.il', 'https://www.chazonyosef.org.il']
  for (const value of [process.env.URL, process.env.DEPLOY_PRIME_URL, process.env.DEPLOY_URL]) {
    try {
      allowed.push(new URL(value).origin)
    } catch {
      // variable is not set in this environment
    }
  }
  if (allowed.includes(origin)) return origin

  // The site's own netlify.app address and its deploy previews
  const site = process.env.SITE_NAME && `${process.env.SITE_NAME}.netlify.app`
  if (site && (hostname === site || hostname.endsWith(`--${site}`))) return origin
  return null
}

/** The stored content type is only what the client declared, so check the bytes too. */
const looksLikeVideo = (bytes, contentType) => {
  if (contentType === 'video/webm') return bytes.subarray(0, 4).toString('hex') === '1a45dfa3'
  const box = bytes.subarray(4, 8).toString('latin1')
  if (box === 'ftyp') return true
  return contentType === 'video/quicktime' && ['moov', 'mdat', 'wide', 'free', 'skip'].includes(box)
}

const uploadImage = async ({ fileData, fileName, contentType }, user) => {
  if (typeof fileData !== 'string' || !fileData || !fileName || !contentType) {
    return fail(400, 'Missing fields: fileData, fileName, contentType')
  }
  if (!IMAGE_TYPES.includes(contentType)) return fail(400, 'Only image files are allowed')
  if (typeof fileName !== 'string' || !SAFE_FILE_NAME.test(fileName)) {
    return fail(400, 'Invalid file name')
  }

  const buffer = Buffer.from(fileData.replace(/^data:[^;]+;base64,/, ''), 'base64')
  if (buffer.length > MAX_IMAGE_BYTES) return fail(400, 'File too large (max 5MB per version)')

  const bucket = getStorage().bucket()
  const storagePath = `${GALLERY_PREFIX}${fileName}`
  const file = bucket.file(storagePath)

  await file.save(buffer, {
    metadata: {
      contentType,
      cacheControl: CACHE_CONTROL,
      metadata: { uploadedAt: new Date().toISOString() }
    }
  })
  await file.makePublic()

  console.log(`✅ Gallery file uploaded: ${storagePath} by ${user.email}`)
  return reply(200, { success: true, url: publicUrlOf(bucket, storagePath), storagePath })
}

const startVideo = async ({ contentType, size }, user, event) => {
  if (typeof contentType !== 'string' || !Object.hasOwn(VIDEO_EXTENSIONS, contentType)) {
    return fail(400, 'Only MP4, WebM and MOV videos are allowed')
  }
  if (!Number.isSafeInteger(size) || size <= 0) return fail(400, 'Invalid video size')
  if (size > MAX_VIDEO_BYTES) return fail(413, 'Video too large (max 100MB)')

  const origin = getAllowedOrigin(event)
  if (!origin) return fail(403, 'Origin not allowed')

  // The name is always generated here, never taken from the client
  const name = `${Date.now()}_${randomBytes(8).toString('hex')}_video.${VIDEO_EXTENSIONS[contentType]}`
  const storagePath = `${GALLERY_PREFIX}${name}`

  // `origin` makes Google answer the browser's PUTs to this session with CORS headers
  const [uploadUrl] = await getStorage().bucket().file(storagePath).createResumableUpload({
    origin,
    metadata: {
      contentType,
      contentLength: size,
      cacheControl: CACHE_CONTROL,
      metadata: {
        uploadedAt: new Date().toISOString(),
        expectedSize: String(size)
      }
    },
    preconditionOpts: { ifGenerationMatch: 0 }
  })

  console.log(`🎬 Video upload started: ${storagePath} by ${user.email}`)
  return reply(200, { success: true, uploadUrl, storagePath })
}

const finishVideo = async ({ storagePath }, user) => {
  if (typeof storagePath !== 'string' || !VIDEO_PATH.test(storagePath)) {
    return fail(400, 'Invalid video path')
  }

  const bucket = getStorage().bucket()
  const file = bucket.file(storagePath)

  let metadata
  try {
    [metadata] = await file.getMetadata()
  } catch (error) {
    if (isNotFound(error)) return fail(404, 'The video was not fully uploaded')
    throw error
  }

  const size = Number(metadata.size)
  const expected = Number(metadata.metadata?.expectedSize)
  let valid = size > 0 && size <= MAX_VIDEO_BYTES && size === expected &&
    Object.hasOwn(VIDEO_EXTENSIONS, metadata.contentType || '')
  if (valid) {
    const [head] = await file.download({ start: 0, end: 15, validation: false })
    valid = looksLikeVideo(head, metadata.contentType)
  }
  if (!valid) {
    console.warn(`⚠️ Rejected video ${storagePath}: ${metadata.size} bytes, ${metadata.contentType}`)
    await file.delete()
    return fail(400, 'The uploaded file is not a valid video')
  }

  await file.makePublic()
  console.log(`✅ Video uploaded: ${storagePath} by ${user.email}`)
  return reply(200, { success: true, url: publicUrlOf(bucket, storagePath), storagePath, size })
}

const deleteFile = async ({ storagePath }, user) => {
  if (!storagePath) return fail(400, 'Missing storagePath')
  if (
    typeof storagePath !== 'string' ||
    !storagePath.startsWith(GALLERY_PREFIX) ||
    storagePath.length === GALLERY_PREFIX.length ||
    storagePath.split('/').includes('..')
  ) {
    return fail(403, 'Can only delete files from gallery/')
  }

  try {
    await getStorage().bucket().file(storagePath).delete()
    console.log(`🗑️ Deleted: ${storagePath} by ${user.email}`)
  } catch (error) {
    // Already gone is fine; anything else means the file is still there
    if (!isNotFound(error)) throw error
  }
  return reply(200, { success: true, deleted: storagePath })
}

const listFiles = async () => {
  const [files] = await getStorage().bucket().getFiles({ prefix: GALLERY_PREFIX })
  return reply(200, {
    success: true,
    paths: files.map((file) => file.name),
    files: files.map((file) => ({ path: file.name, created: file.metadata?.timeCreated || null }))
  })
}

// Older uploads carried the admin's email in their public metadata. Removes only that field.
const removeUploader = async ({ storagePaths }) => {
  if (
    !Array.isArray(storagePaths) ||
    storagePaths.length === 0 ||
    storagePaths.length > 200 ||
    !storagePaths.every((p) => typeof p === 'string' && p.startsWith(GALLERY_PREFIX))
  ) {
    return fail(400, 'Invalid storagePaths')
  }

  const bucket = getStorage().bucket()
  const results = await Promise.allSettled(
    storagePaths.map(async (storagePath) => {
      const file = bucket.file(storagePath)
      const [{ metadata }] = await file.getMetadata()
      if (!metadata?.uploadedBy) return false
      await file.setMetadata({ metadata: { uploadedBy: null } }) // null deletes the key, the rest is kept
      return true
    })
  )
  return reply(200, {
    success: results.every((r) => r.status === 'fulfilled'),
    cleaned: results.filter((r) => r.value === true).length,
    failed: storagePaths.filter((_, i) => results[i].status === 'rejected')
  })
}

const actions = {
  upload: uploadImage,
  'start-video': startVideo,
  'finish-video': finishVideo,
  delete: deleteFile,
  list: listFiles,
  'remove-uploader': removeUploader
}

export const handler = async (event, context) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers, body: '' }
  if (event.httpMethod !== 'POST') return fail(405, 'Method not allowed')

  // Verify Netlify Identity auth
  const { authenticated, user } = verifyAuth(context)
  if (!authenticated) return fail(401, 'Unauthorized - must be logged in as admin')

  let body
  try {
    body = JSON.parse(event.body)
  } catch {
    body = null
  }
  if (!body || typeof body !== 'object') return fail(400, 'Invalid request body')
  if (!Object.hasOwn(actions, body.action)) return fail(400, `Unknown action: ${body.action}`)

  try {
    return await actions[body.action](body, user, event)
  } catch (error) {
    console.error('❌ upload-gallery error:', error)
    return reply(500, { error: 'Internal server error', details: error.message })
  }
}
