export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024
const MAX_SIDE = 2048
const QUALITY = 0.85

export class ImageTooLargeError extends Error {}
export class UnreadableImageError extends Error {}

const canCompress = () => typeof createImageBitmap === 'function' && typeof document !== 'undefined'

export async function compressImage(file: File): Promise<File> {
  if (!file.type.startsWith('image/')) throw new UnreadableImageError(file.name)
  if (!canCompress()) {
    if (file.size > MAX_UPLOAD_BYTES) throw new ImageTooLargeError(file.name)
    return file
  }
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new UnreadableImageError(file.name)
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  if (scale === 1 && file.size <= MAX_UPLOAD_BYTES / 2 && file.type === 'image/jpeg') {
    bitmap.close()
    return file
  }
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', QUALITY))
  if (!blob) throw new UnreadableImageError(file.name)
  if (blob.size > MAX_UPLOAD_BYTES) throw new ImageTooLargeError(file.name)
  return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg', lastModified: file.lastModified })
}
