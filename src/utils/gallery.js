// Shared gallery model: photos, videos and albums.
//
// Item shape (settings/gallery -> images[]):
//   id, title, description, category, tags[], uploadedAt
//   urls / storagePaths: { thumb, medium, large }   (for a video: its poster frame)
//   type: 'video' (missing = photo), urls.video / storagePaths.video, duration (seconds)
//   album: shared id, albumTitle: event name shown to visitors (both optional)
//
// Older items have no album fields, so albums are inferred from upload batches.

const BATCH_GAP_MS = 10 * 60 * 1000
const GENERIC_TITLE = /^(תמונה|סרטון|פריט)\s*\d+$/

export const isVideo = (item) => item?.type === 'video'

export const hasRealTitle = (item) =>
  Boolean(item?.title?.trim()) && !GENERIC_TITLE.test(item.title.trim())

export const getThumb = (item) => item?.urls?.thumb || item?.urls?.medium || item?.url || ''
export const getMedium = (item) => item?.urls?.medium || item?.urls?.large || item?.url || ''
export const getLarge = (item) => item?.urls?.large || item?.urls?.medium || item?.url || ''
export const getVideoUrl = (item) => item?.urls?.video || ''

export const getSrcSet = (item) => {
  const { thumb, medium, large } = item?.urls || {}
  const parts = [thumb && `${thumb} 400w`, medium && `${medium} 800w`, large && `${large} 1600w`]
  return parts.filter(Boolean).join(', ') || undefined
}

export const formatDuration = (seconds) => {
  if (!Number.isFinite(seconds) || seconds <= 0) return ''
  const total = Math.round(seconds)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

export const formatCounts = ({ photoCount, videoCount }) => {
  const parts = []
  if (photoCount) parts.push(photoCount === 1 ? 'תמונה אחת' : `${photoCount} תמונות`)
  if (videoCount) parts.push(videoCount === 1 ? 'סרטון אחד' : `${videoCount} סרטונים`)
  return parts.join(' · ')
}

const uploadTime = (item) => {
  const time = Date.parse(item.uploadedAt)
  return Number.isFinite(time) ? time : Number(item.id) || 0
}

const tagsOf = (item) => (Array.isArray(item.tags) ? item.tags : [])

const albumTitleOf = (items) => {
  const named = items.find((item) => item.albumTitle?.trim())
  if (named) return named.albumTitle.trim()
  const titled = items.find(hasRealTitle)
  if (titled) return titled.title.trim()
  const tags = tagsOf(items[0])
  if (tags.length) return tags.slice(0, 2).join(' · ')
  return items[0].category || 'תמונות'
}

/** Group items into albums, newest first. Item order inside an album is kept. */
export const groupIntoAlbums = (items = []) => {
  const groups = new Map()
  const openBatches = new Map()

  const byTime = [...items].sort((a, b) => uploadTime(a) - uploadTime(b))
  const groupOf = new Map()
  for (const item of byTime) {
    let key
    if (item.album) {
      key = `album-${item.album}`
    } else if (hasRealTitle(item)) {
      key = `item-${item.id}`
    } else {
      const signature = JSON.stringify([item.category || '', tagsOf(item)])
      const open = openBatches.get(signature)
      const time = uploadTime(item)
      key = open && time - open.last <= BATCH_GAP_MS ? open.key : `batch-${item.id}`
      openBatches.set(signature, { key, last: time })
    }
    groupOf.set(item, key)
  }

  for (const item of items) {
    const key = groupOf.get(item)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(item)
  }

  return [...groups.entries()]
    .map(([id, members]) => {
      const videoCount = members.filter(isVideo).length
      return {
        id,
        title: albumTitleOf(members),
        description: members.find((item) => item.description?.trim())?.description || '',
        category: members[0].category || '',
        tags: [...new Set(members.flatMap(tagsOf))],
        items: members,
        cover: members.find((item) => !isVideo(item)) || members[0],
        photoCount: members.length - videoCount,
        videoCount,
        latest: Math.max(...members.map(uploadTime))
      }
    })
    .sort((a, b) => b.latest - a.latest)
}
