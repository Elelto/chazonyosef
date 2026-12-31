// Shrinks a video in the admin's browser before it is uploaded: MP4 (H.264), 720p, 30fps.
// Uses the browser's own encoder (WebCodecs) through Mediabunny, loaded only when needed.

const MAX_LONG_SIDE = 1280
const MAX_FRAME_RATE = 30
const VIDEO_BITRATE = 2_000_000 // about 16MB per minute with sound
const AUDIO_BITRATE = 128_000
const LIGHT_ENOUGH = 2_500_000 // total bits per second below which an MP4 is left alone

const even = (value) => Math.max(2, Math.round(value / 2) * 2) // H.264 needs even sizes

/** True when a video is already small and plays everywhere, so encoding would only hurt it. */
export const isLightEnough = ({ file, type, duration, hevc }) =>
  type === 'video/mp4' && !hevc && duration > 0 && (file.size * 8) / duration <= LIGHT_ENOUGH

/**
 * Returns the compressed MP4 as a File. Throws when this browser cannot do it without
 * losing the picture or the sound, and an AbortError when cancelled.
 */
export const compressVideo = async (file, { onProgress, signal } = {}) => {
  if (!('VideoEncoder' in window)) throw new Error('WebCodecs is not available')
  const {
    ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output, Quality
  } = await import('mediabunny')
  signal?.throwIfAborted()

  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
  let conversion
  const onAbort = () => conversion?.cancel()
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track) throw new Error('No video track')
    const width = await track.getDisplayWidth()
    const height = await track.getDisplayHeight()
    const { averagePacketRate } = await track.computePacketStats(120)
    const hasSound = Boolean(await input.getPrimaryAudioTrack())
    const scale = Math.min(1, MAX_LONG_SIDE / Math.max(width, height))

    const target = new BufferTarget()
    conversion = await Conversion.init({
      input,
      output: new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target }),
      tracks: 'primary',
      video: {
        codec: 'avc',
        width: even(width * scale),
        height: even(height * scale),
        fit: 'fill', // the size already has the right proportions
        ...(averagePacketRate > MAX_FRAME_RATE + 1 ? { frameRate: MAX_FRAME_RATE } : {}),
        quality: new Quality({ bitrate: VIDEO_BITRATE }),
        forceTranscode: true
      },
      // Phone sound is already AAC and is copied as is; anything else is converted
      audio: { codec: 'aac', quality: new Quality({ bitrate: AUDIO_BITRATE }) },
      tags: {}, // drops the location and device details phones store in the file
      showWarnings: false
    })
    const kept = conversion.utilizedTracks
    if (!conversion.isValid || !kept.some((used) => used.isVideoTrack()) ||
        (hasSound && !kept.some((used) => used.isAudioTrack()))) {
      const reasons = conversion.discardedTracks.map(({ reason }) => reason).join(', ')
      throw new Error(`This browser cannot convert the video (${reasons})`)
    }

    signal?.throwIfAborted()
    signal?.addEventListener('abort', onAbort, { once: true })
    conversion.onProgress = (progress) => onProgress?.(progress)
    await conversion.execute()

    const name = `${file.name.replace(/\.[^/.]+$/, '')}.mp4`
    return new File([target.buffer], name, { type: 'video/mp4' })
  } catch (error) {
    signal?.throwIfAborted() // a cancelled conversion reports its own error type
    throw error
  } finally {
    signal?.removeEventListener('abort', onAbort)
    input.dispose()
  }
}
