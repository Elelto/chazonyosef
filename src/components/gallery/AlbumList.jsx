import { Link } from 'react-router-dom'
import { formatCounts } from '../../utils/gallery'
import MediaThumb from './MediaThumb'

const MIN_ALBUMS_FOR_FILTER = 6
const OTHER = 'אחר'

const categoriesOf = (albums) =>
  [...new Set(albums.map((album) => album.category).filter(Boolean))].sort(
    (a, b) => (a === OTHER) - (b === OTHER) || a.localeCompare(b, 'he')
  )

const Chip = ({ active, onClick, children }) => (
  <button
    type="button"
    aria-pressed={active}
    onClick={onClick}
    className={`min-h-[44px] px-5 rounded-full border text-base font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 focus-visible:ring-offset-2 ${
      active
        ? 'bg-primary-700 border-primary-700 text-white'
        : 'bg-white border-slate-300 text-slate-700 hover:border-primary-600'
    }`}
  >
    {children}
  </button>
)

const AlbumList = ({ albums, category, onCategoryChange, linkTo, onOpen }) => {
  const categories = categoriesOf(albums)
  const showFilter = categories.length > 1 && albums.length >= MIN_ALBUMS_FOR_FILTER
  const active = showFilter && categories.includes(category) ? category : ''
  const visible = active ? albums.filter((album) => album.category === active) : albums

  return (
    <>
      {showFilter && (
        <div role="group" aria-label="סינון לפי נושא" className="flex flex-wrap justify-center gap-2 mb-8">
          <Chip active={!active} onClick={() => onCategoryChange('')}>הכול</Chip>
          {categories.map((name) => (
            <Chip key={name} active={active === name} onClick={() => onCategoryChange(name)}>
              {name}
            </Chip>
          ))}
        </div>
      )}

      <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
        {visible.map((album) => (
          <li key={album.id}>
            <Link
              {...linkTo(album)}
              id={`gallery-${album.id}`}
              onClick={onOpen}
              className="group block h-full overflow-hidden rounded-lg border border-slate-200 bg-white hover:border-primary-600 hover:shadow-soft transition focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 focus-visible:ring-offset-2"
            >
              <MediaThumb
                item={album.cover}
                crop
                sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 400px"
              />
              <div className="p-4">
                <h2 className="text-xl font-bold leading-snug text-primary-900 group-hover:underline">
                  {album.title}
                </h2>
                <p className="mt-1 text-base text-slate-600">{formatCounts(album)}</p>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </>
  )
}

export default AlbumList
