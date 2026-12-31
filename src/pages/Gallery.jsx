import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useNavigationType, useSearchParams } from 'react-router-dom'
import { Image as ImageIcon } from 'lucide-react'
import AlbumList from '../components/gallery/AlbumList'
import AlbumView, { BackToAlbums } from '../components/gallery/AlbumView'
import MediaViewer from '../components/gallery/MediaViewer'
import { groupIntoAlbums } from '../utils/gallery'

const cleanItems = (value) => (Array.isArray(value) ? value.filter(Boolean) : [])

const readCachedItems = () => {
  try {
    return cleanItems(JSON.parse(localStorage.getItem('gallery')))
  } catch {
    return []
  }
}

const loadItems = async () => {
  try {
    const response = await fetch('/.netlify/functions/firebase-gallery')
    if (!response.ok) throw new Error(`Gallery request failed: ${response.status}`)
    const data = await response.json()
    return { items: cleanItems(data?.images), failed: false }
  } catch (error) {
    console.error('Error fetching gallery:', error)
    const items = readCachedItems()
    return { items, failed: items.length === 0 }
  }
}

const scrollToY = (top) => window.scrollTo({ top, behavior: 'instant' })

// The URL holds the whole view: ?category= filters the albums, ?album= opens an
// album and ?item= opens the viewer. So the phone's Back button closes the
// viewer first and then the album, and an album link can be shared.
const Gallery = () => {
  const [items, setItems] = useState([])
  const [status, setStatus] = useState('loading')
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const navigationType = useNavigationType()

  const headingRef = useRef(null)
  const listScroll = useRef(0)
  const previousAlbumId = useRef(undefined)
  const leavingKey = useRef(null)

  const load = useCallback(async () => {
    setStatus('loading')
    const result = await loadItems()
    setItems(result.items)
    setStatus(result.failed ? 'error' : 'ready')
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const albums = useMemo(() => groupIntoAlbums(items), [items])

  const albumParam = params.get('album')
  const itemParam = params.get('item')
  const hasItem = (album) => album.items.some((item) => String(item.id) === itemParam)
  const album =
    albums.find(({ id }) => id === albumParam) || (itemParam && albums.find(hasItem)) || null
  const itemIndex =
    album && itemParam ? album.items.findIndex((item) => String(item.id) === itemParam) : -1
  const albumId = album?.id || null

  const withParams = (changes) => {
    const next = new URLSearchParams(params)
    for (const [name, value] of Object.entries(changes)) {
      if (value) next.set(name, value)
      else next.delete(name)
    }
    return next
  }

  // Step back in history when this page opened the current view; after a direct
  // link there is nothing of ours to go back to, so replace the URL instead.
  const leave = (changes) => {
    if (leavingKey.current === location.key) return
    if (location.state?.fromGallery) {
      leavingKey.current = location.key
      navigate(-1)
    } else {
      setParams(withParams(changes), { replace: true })
    }
  }

  const closeAlbum = () => leave({ album: null, item: null })
  const closeViewer = () => leave({ album: albumId, item: null })

  const openItem = (index) =>
    setParams(withParams({ album: albumId, item: album.items[index].id }), {
      state: { fromGallery: true }
    })

  const showItem = (index) =>
    setParams(withParams({ album: albumId, item: album.items[index].id }), {
      replace: true,
      state: location.state
    })

  // The router leaves the scroll position of the page we came from.
  useLayoutEffect(() => {
    if (navigationType === 'PUSH') scrollToY(0)
    // Only on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Albums open at the top; going back returns to the same place in the list.
  useLayoutEffect(() => {
    if (status !== 'ready') return
    const previous = previousAlbumId.current
    previousAlbumId.current = albumId
    if (previous === undefined || previous === albumId) return
    if (albumId) {
      scrollToY(0)
      headingRef.current?.focus({ preventScroll: true })
    } else {
      scrollToY(listScroll.current)
      document.getElementById(`gallery-${previous}`)?.focus({ preventScroll: true })
    }
  }, [albumId, status])

  if (status === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center" role="status">
        <div className="spinner"></div>
        <span className="sr-only">הגלריה נטענת</span>
      </div>
    )
  }

  if (album) {
    return (
      <div className="py-6 md:py-10">
        <div className="container-custom">
          <AlbumView
            album={album}
            headingRef={headingRef}
            onBack={closeAlbum}
            onOpenItem={openItem}
          />
        </div>
        {itemIndex >= 0 && (
          <MediaViewer
            items={album.items}
            index={itemIndex}
            title={album.title}
            onIndexChange={showItem}
            onClose={closeViewer}
          />
        )}
      </div>
    )
  }

  if (status === 'ready' && albums.length > 0 && (albumParam || itemParam)) {
    return (
      <div className="container-custom py-20 text-center">
        <h1 className="text-2xl font-bold text-primary-900 mb-2">האלבום לא נמצא</h1>
        <p className="text-lg text-slate-600 mb-6">ייתכן שהוא הוסר או שהקישור השתנה.</p>
        <BackToAlbums onClick={closeAlbum} />
      </div>
    )
  }

  return (
    <div className="py-10 md:py-12">
      <div className="container-custom">
        <div className="text-center mb-8">
          <h1 className="section-title !mb-3">גלריה</h1>
          <p className="section-subtitle !mb-0">תמונות מהאירועים, מהשיעורים ומהחגים בבית המדרש</p>
        </div>

        {status === 'error' ? (
          <div className="text-center py-16" role="alert">
            <ImageIcon className="mx-auto mb-4 text-slate-400" size={56} aria-hidden="true" />
            <p className="text-xl text-slate-700">לא הצלחנו לטעון את הגלריה</p>
            <p className="text-lg text-slate-600 mt-2">כדאי לבדוק את החיבור לאינטרנט ולנסות שוב.</p>
            <button type="button" onClick={load} className="btn-primary mt-6">לנסות שוב</button>
          </div>
        ) : albums.length === 0 ? (
          <div className="text-center py-16">
            <ImageIcon className="mx-auto mb-4 text-slate-400" size={56} aria-hidden="true" />
            <p className="text-xl text-slate-700">עדיין אין תמונות בגלריה</p>
            <p className="text-lg text-slate-600 mt-2">תמונות חדשות יתפרסמו כאן.</p>
          </div>
        ) : (
          <AlbumList
            albums={albums}
            category={params.get('category') || ''}
            onCategoryChange={(category) => setParams(withParams({ category }), { replace: true })}
            linkTo={({ id }) => ({
              to: { search: `?${withParams({ album: id })}` },
              state: { fromGallery: true }
            })}
            onOpen={() => { listScroll.current = window.scrollY }}
          />
        )}

        <p className="mt-12 text-center text-lg text-slate-700">
          צילמתם באירוע בבית המדרש? נשמח לקבל את התמונות.{' '}
          <Link to="/contact" className="inline-block py-2 font-medium text-primary-700 underline">
            ליצירת קשר
          </Link>
        </p>
      </div>
    </div>
  )
}

export default Gallery
