// Small helpers for the Create Trip screen (cover image + documents)

export const MAX_DOC_BYTES = 5 * 1024 * 1024
export const DOC_ACCEPT = '.pdf,.png,.jpg,.jpeg,.webp,.gif,.txt,.doc,.docx,.xls,.xlsx'

const readAsDataUrl = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(new Error('Could not read the file.'))
    reader.readAsDataURL(file)
  })

// File -> base64 text (without the "data:...;base64," prefix)
export const fileToBase64 = async (file) => (await readAsDataUrl(file)).split(',')[1] || ''

// Shrink a picked image to a small JPEG data URL so it can be stored with the trip
export async function imageToCoverDataUrl(file, maxWidth = 900, quality = 0.8) {
  if (!file.type.startsWith('image/')) throw new Error('Please choose an image file.')
  const source = await readAsDataUrl(file)
  const img = await new Promise((resolve, reject) => {
    const el = new Image()
    el.onload = () => resolve(el)
    el.onerror = () => reject(new Error('That image could not be opened.'))
    el.src = source
  })
  const scale = Math.min(1, maxWidth / img.width)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(img.width * scale)
  canvas.height = Math.round(img.height * scale)
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', quality)
}

export const formatFileSize = (bytes) =>
  bytes === 0 ? '0 KB' : bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
