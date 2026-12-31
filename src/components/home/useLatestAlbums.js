import { useEffect, useState } from 'react'
import { groupIntoAlbums } from '../../utils/gallery'

const GALLERY_URL = '/.netlify/functions/firebase-gallery'
const TIMEOUT_MS = 8000

/**
 * The most recently uploaded albums, for the home page.
 * null while loading; [] when the gallery is empty, slow or unavailable.
 */
export const useLatestAlbums = (limit) => {
  const [albums, setAlbums] = useState(null)

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)

    const load = async () => {
      try {
        const response = await fetch(GALLERY_URL, { signal: controller.signal })
        if (!response.ok) throw new Error(`Gallery request failed: ${response.status}`)
        const { images } = await response.json()
        const latest = groupIntoAlbums(Array.isArray(images) ? images : []).slice(0, limit)
        if (active) setAlbums(latest)
      } catch (error) {
        if (!active) return
        console.warn('Home page gallery section hidden:', error)
        setAlbums([])
      } finally {
        clearTimeout(timer)
      }
    }
    load()

    return () => {
      active = false
      clearTimeout(timer)
      controller.abort()
    }
  }, [limit])

  return albums
}
