import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Image, Play } from 'lucide-react'
import { formatCounts, getMedium, getThumb, isVideo } from '../../utils/gallery'

// On phones the newest album takes the full width and the next two share a row.
const GRID = {
  1: 'grid-cols-1 max-w-xl mx-auto',
  2: 'grid-cols-1 sm:grid-cols-2 max-w-4xl mx-auto',
  3: 'grid-cols-2 md:grid-cols-3'
}
const sizesFor = (count, isLead) =>
  count === 3 && !isLead
    ? '(min-width: 1280px) 390px, (min-width: 768px) 31vw, 46vw'
    : '(min-width: 1280px) 390px, (min-width: 768px) 31vw, 92vw'

// 800px is enough for a card; the 1600px file would only cost phone data.
const coverSrcSet = (cover) => {
  const thumb = getThumb(cover)
  const medium = getMedium(cover)
  return thumb && medium && thumb !== medium ? `${thumb} 400w, ${medium} 800w` : undefined
}

const AlbumCard = ({ album, sizes, className }) => {
  const [failed, setFailed] = useState(false)
  const { cover, title } = album
  const src = getMedium(cover)

  return (
    <Link
      to={`/gallery?album=${encodeURIComponent(album.id)}`}
      className={`block overflow-hidden rounded-lg border border-slate-200 bg-white transition-shadow hover:shadow-lg hover:shadow-primary-100 focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-primary-600 ${className}`}
    >
      <div className="relative aspect-[4/3] bg-slate-200">
        {src && !failed ? (
          <img
            src={src}
            srcSet={coverSrcSet(cover)}
            sizes={sizes}
            alt={`${isVideo(cover) ? 'סרטון' : 'תמונה'} מתוך ${title}`}
            loading="lazy"
            decoding="async"
            onError={() => setFailed(true)}
            className="absolute inset-0 h-full w-full object-cover object-[50%_35%]"
          />
        ) : (
          !isVideo(cover) && (
            <Image aria-hidden="true" size={40} className="absolute inset-0 m-auto text-slate-400" />
          )
        )}
        {isVideo(cover) && (
          <span
            aria-hidden="true"
            className="absolute inset-0 m-auto flex h-14 w-14 items-center justify-center rounded-full bg-slate-900/70 text-white"
          >
            <Play size={26} fill="currentColor" className="translate-x-0.5" />
          </span>
        )}
      </div>
      <div className="p-3 sm:p-4">
        <h3 className="line-clamp-2 text-base font-bold leading-snug text-primary-900 sm:text-lg">
          {title}
        </h3>
        <p className="mt-1 text-sm text-slate-600 sm:text-base">{formatCounts(album)}</p>
      </div>
    </Link>
  )
}

const CardSkeleton = ({ className }) => (
  <div className={`overflow-hidden rounded-lg border border-slate-200 bg-white ${className}`}>
    <div className="aspect-[4/3] bg-slate-200" />
    <div className="p-3 sm:p-4">
      <div className="h-[22px] w-2/3 rounded bg-slate-200 sm:h-[25px]" />
      <div className="mt-1 h-5 w-1/3 rounded bg-slate-100 sm:h-6" />
    </div>
  </div>
)

/** Newest gallery albums. `albums`: null while loading, [] renders nothing. */
const LatestAlbums = ({ albums }) => {
  if (albums && albums.length === 0) return null

  const count = albums ? Math.min(albums.length, 3) : 3
  const spanFor = (index) => (count === 3 && index === 0 ? 'col-span-2 md:col-span-1' : '')

  return (
    <section
      aria-labelledby="latest-albums-title"
      aria-busy={!albums}
      className="border-b border-slate-200 bg-white py-12 md:py-16"
    >
      <div className="container-custom">
        <h2
          id="latest-albums-title"
          className="mb-8 text-center text-3xl font-bold text-primary-900 md:text-4xl"
        >
          מהחיים בבית המדרש
        </h2>
        <div className={`grid gap-4 md:gap-6 ${GRID[count]}`}>
          {albums
            ? albums.slice(0, 3).map((album, index) => (
                <AlbumCard
                  key={album.id}
                  album={album}
                  sizes={sizesFor(count, index === 0)}
                  className={spanFor(index)}
                />
              ))
            : [0, 1, 2].map((index) => <CardSkeleton key={index} className={spanFor(index)} />)}
        </div>
        <div className="mt-8 flex justify-center">
          <Link
            to="/gallery"
            className="flex items-center gap-2 rounded border-2 border-primary-600 px-8 py-3 font-medium text-primary-600 transition-colors hover:bg-primary-600 hover:text-white focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-primary-600"
          >
            לגלריה המלאה
            <ArrowLeft aria-hidden="true" size={20} />
          </Link>
        </div>
      </div>
    </section>
  )
}

export default LatestAlbums
