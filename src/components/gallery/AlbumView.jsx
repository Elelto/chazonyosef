import { ArrowRight } from 'lucide-react'
import { formatCounts, hasRealTitle, isVideo } from '../../utils/gallery'
import MediaThumb from './MediaThumb'

export const BackToAlbums = ({ onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="inline-flex items-center gap-2 min-h-[48px] px-4 rounded-lg border border-slate-300 bg-white text-lg font-medium text-primary-700 hover:border-primary-600 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 focus-visible:ring-offset-2"
  >
    <ArrowRight size={22} aria-hidden="true" />
    לכל האלבומים
  </button>
)

const AlbumView = ({ album, headingRef, onBack, onOpenItem }) => (
  <>
    <BackToAlbums onClick={onBack} />

    <header className="mt-6 mb-6">
      <h1
        ref={headingRef}
        tabIndex={-1}
        className="text-2xl md:text-3xl font-bold leading-snug text-primary-900 focus:outline-none"
      >
        {album.title}
      </h1>
      {album.description && <p className="mt-2 text-lg text-slate-700">{album.description}</p>}
      <p className="mt-1 text-base text-slate-600">{formatCounts(album)}</p>
    </header>

    <ul className="grid grid-cols-2 lg:grid-cols-3 gap-2 sm:gap-4">
      {album.items.map((item, index) => {
        const kind = isVideo(item) ? 'סרטון' : 'תמונה'
        const caption =
          hasRealTitle(item) && item.title.trim() !== album.title ? item.title.trim() : ''
        return (
          <li key={`${item.id}-${index}`}>
            <button
              type="button"
              onClick={() => onOpenItem(index)}
              aria-label={`${kind} ${index + 1} מתוך ${album.items.length}${caption ? `, ${caption}` : ''}`}
              className="block w-full overflow-hidden rounded-lg text-right hover:opacity-90 transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 focus-visible:ring-offset-2"
            >
              <MediaThumb item={item} sizes="(max-width: 1024px) 50vw, 400px" />
              {caption && (
                <span className="block bg-white px-3 py-2 text-base text-slate-700">{caption}</span>
              )}
            </button>
          </li>
        )
      })}
    </ul>

    {album.items.length > 6 && (
      <div className="mt-8">
        <BackToAlbums onClick={onBack} />
      </div>
    )}
  </>
)

export default AlbumView
