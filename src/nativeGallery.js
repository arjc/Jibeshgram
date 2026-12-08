import { registerPlugin } from '@capacitor/core'

const GalleryMedia = registerPlugin('GalleryMedia')

function requireItems(result, operation) {
  if (!Array.isArray(result.items)) {
    throw new Error(`The native media plugin returned an invalid response for ${operation}.`)
  }
  return result.items
}

export async function getAllMedia() {
  return requireItems(await GalleryMedia.getMedia(), 'loading media')
}

export async function pickMedia(options) {
  return requireItems(await GalleryMedia.pickMedia(options), 'selecting media')
}

export async function putMedia(item) {
  await GalleryMedia.putMedia({ item })
}

export async function deleteMedia(id) {
  await GalleryMedia.deleteMedia({ id })
}

export async function deleteMediaForProfile(profileId) {
  await GalleryMedia.deleteMediaForProfile({ profileId })
}

export async function getAppState() {
  const result = await GalleryMedia.getAppState()
  return result.state ?? null
}

export async function putAppState(state) {
  await GalleryMedia.putAppState({ state })
}

export async function setSystemTheme(darkMode) {
  await GalleryMedia.setSystemTheme({ darkMode })
}
