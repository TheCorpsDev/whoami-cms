/**
 * The photo, or null when it is missing or unreadable. A temporary error throws instead:
 * an automatic update must not publish a CV that lost its photo.
 */
async function loadPhoto(url: string): Promise<ImageBitmap | null> {
  const response = await fetch(url, { credentials: 'same-origin' }).catch(() => null)
  if (!response || response.status === 429 || response.status >= 500) throw new Error('foto non raggiungibile')
  if (!response.ok) return null
  return createImageBitmap(await response.blob()).catch(() => null)
}

/**
 * Round photo for the CV: the image cropped to a circle with a white ring, as a JPEG data URL
 * (pdfmake cannot clip images itself). The corners take the colour of the sidebar: JPEG has no
 * transparency, and pdfmake decodes PNG with a Web Worker that the site's CSP forbids.
 * Without a photo, the initials on a coloured disc.
 */
export async function circlePhoto(url: string | null, initials: string, background: string, size = 360): Promise<string> {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas non disponibile')

  ctx.fillStyle = background
  ctx.fillRect(0, 0, size, size)

  ctx.save()
  ctx.beginPath()
  ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2)
  ctx.closePath()
  ctx.clip()

  const bitmap = url ? await loadPhoto(url) : null
  if (bitmap) {
    // "Cover" crop, a little above centre: portraits keep the face.
    const scale = Math.max(size / bitmap.width, size / bitmap.height)
    const w = bitmap.width * scale
    const h = bitmap.height * scale
    ctx.drawImage(bitmap, (size - w) / 2, (size - h) * 0.3, w, h)
  } else {
    ctx.fillStyle = '#8b7cf6'
    ctx.fillRect(0, 0, size, size)
    ctx.fillStyle = '#ffffff'
    ctx.font = `600 ${size * 0.38}px sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(initials, size / 2, size / 2 + size * 0.02)
  }

  ctx.restore()

  ctx.lineWidth = size * 0.045
  ctx.strokeStyle = '#ffffff'
  ctx.beginPath()
  ctx.arc(size / 2, size / 2, size / 2 - ctx.lineWidth / 2, 0, Math.PI * 2)
  ctx.stroke()

  return canvas.toDataURL('image/jpeg', 0.92)
}
