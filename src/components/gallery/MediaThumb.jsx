import { useState } from 'react'
import { ImageOff, Play } from 'lucide-react'
import { formatDuration, getMedium, getSrcSet, isVideo } from '../../utils/gallery'

/**
 * A 4:3 picture frame for a photo or a video poster. Decorative: the
 * surrounding link or button carries the accessible name.
 *
 * crop: fill the frame even for portrait photos (album covers). Without it,
 * portrait photos are shown whole, so nobody's head is cut off.
 */
const MediaThumb = ({ item, sizes, crop = false }) => {
  const [portrait, setPortrait] = useState(false)
  const [failed, setFailed] = useState(false)
  const video = isVideo(item)
  const src = getMedium(item)
  const duration = video ? formatDuration(item.duration) : ''

  return (
    <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-200">
      {src && !failed ? (
        <img
          src={src}
          srcSet={getSrcSet(item)}
          sizes={sizes}
          alt=""
          loading="lazy"
          decoding="async"
          onLoad={(event) => setPortrait(event.target.naturalHeight > event.target.naturalWidth)}
          onError={() => setFailed(true)}
          className={`absolute inset-0 h-full w-full ${
            portrait && !crop ? 'object-contain' : 'object-cover object-[50%_25%]'
          }`}
        />
      ) : (
        !video && (
          <div className="absolute inset-0 flex items-center justify-center text-slate-400">
            <ImageOff size={36} aria-hidden="true" />
          </div>
        )
      )}
      {video && (
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-black/60 text-white">
            <Play size={28} fill="currentColor" aria-hidden="true" />
          </span>
          {duration && (
            <span dir="ltr" className="absolute bottom-2 left-2 rounded bg-black/70 px-2 py-0.5 text-sm text-white">
              {duration}
            </span>
          )}
        </div>
      )}
    </div>
  )
}

export default MediaThumb
