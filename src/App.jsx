import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  Add01Icon,
  Camera01Icon,
  Comment01Icon,
  FavouriteIcon,
  Home01Icon,
  Image01Icon,
  Menu01Icon,
  Moon02Icon,
  Sun03Icon,
  Video01Icon,
  VolumeHighIcon,
  VolumeMute01Icon,
} from '@hugeicons/core-free-icons'
import {
  deleteMedia,
  deleteMediaForProfile,
  getAllMedia,
  getAppState,
  pickMedia,
  putAppState,
  putMedia,
  setSystemTheme,
} from './nativeGallery.js'
import './App.css'

const DEFAULT_PROFILE = { id: 'my-profile', name: 'My profile', avatarId: null }

function createId() {
  return crypto.randomUUID()
}

function shuffleMedia(items) {
  const shuffled = [...items]
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1))
    const item = shuffled[index]
    shuffled[index] = shuffled[swapIndex]
    shuffled[swapIndex] = item
  }
  return shuffled
}

function normalizeSavedState(saved) {
  const profiles = Array.isArray(saved?.profiles)
    ? saved.profiles.filter((profile) => profile && typeof profile.id === 'string' && typeof profile.name === 'string')
      .map((profile) => ({ id: profile.id, name: profile.name, avatarId: profile.avatarId || null }))
    : []
  const storedComments = saved?.commentsByMediaId
    && typeof saved.commentsByMediaId === 'object'
    && !Array.isArray(saved.commentsByMediaId)
    ? saved.commentsByMediaId
    : {}
  const commentsByMediaId = Object.fromEntries(Object.entries(storedComments).map(([mediaId, comments]) => [
    mediaId,
    Array.isArray(comments)
      ? comments.filter((comment) => (
        comment
        && typeof comment.id === 'string'
        && typeof comment.text === 'string'
        && typeof comment.profileName === 'string'
      )).map((comment) => ({
        id: comment.id,
        profileId: typeof comment.profileId === 'string' ? comment.profileId : '',
        profileName: comment.profileName,
        text: comment.text,
      }))
      : [],
  ]))
  const collections = Array.isArray(saved?.collections)
    ? saved.collections.filter((collection) => (
      collection
      && typeof collection.id === 'string'
      && typeof collection.profileId === 'string'
      && typeof collection.name === 'string'
    )).map((collection) => ({
      id: collection.id,
      profileId: collection.profileId,
      name: collection.name,
      mediaIds: Array.isArray(collection.mediaIds)
        ? [...new Set(collection.mediaIds.filter((mediaId) => typeof mediaId === 'string'))]
        : [],
    }))
    : []

  return {
    profiles: profiles.length ? profiles : [{ ...DEFAULT_PROFILE }],
    activeProfileId: saved?.activeProfileId,
    darkMode: saved?.darkMode === true,
    likedMediaIds: Array.isArray(saved?.likedMediaIds) ? saved.likedMediaIds : [],
    commentsByMediaId,
    collections,
  }
}

function Icon({ icon, size = 22 }) {
  return <HugeiconsIcon icon={icon} size={size} strokeWidth={1.8} aria-hidden="true" />
}

function ProfileAvatar({ profile, imageUrl, className = '' }) {
  const [unavailableImageUrl, setUnavailableImageUrl] = useState('')
  const imageUnavailable = imageUrl && unavailableImageUrl === imageUrl

  return (
    <span className={`avatar ${className}`}>
      {imageUrl && !imageUnavailable
        ? <img src={Capacitor.convertFileSrc(imageUrl)} alt={`${profile.name} profile`} onError={() => setUnavailableImageUrl(imageUrl)} />
        : <span aria-label={`${profile.name} initials`}>{profile.name.slice(0, 1).toUpperCase()}</span>}
    </span>
  )
}

function MediaContent({ item, compact = false }) {
  const [unavailableUri, setUnavailableUri] = useState('')
  const [thumbnailFailed, setThumbnailFailed] = useState(false)
  const mediaUnavailable = item.available === false || unavailableUri === item.uri

  if (mediaUnavailable) {
    return <span className="media-unavailable" role="status">Original media is unavailable</span>
  }

  if (item.mediaType === 'video') {
    if (compact && item.thumbnailUri && !thumbnailFailed) {
      return (
        <img
          className="media-content"
          src={Capacitor.convertFileSrc(item.thumbnailUri)}
          alt=""
          onError={() => setThumbnailFailed(true)}
        />
      )
    }

    return (
      <video
        className="media-content"
        src={Capacitor.convertFileSrc(item.uri)}
        poster={item.thumbnailUri ? Capacitor.convertFileSrc(item.thumbnailUri) : undefined}
        controls={!compact}
        muted={compact}
        playsInline
        preload="metadata"
        aria-label={item.fileName}
        onError={() => setUnavailableUri(item.uri)}
      />
    )
  }

  if (item.mediaType === 'audio') {
    return compact
      ? (
        <span className="media-audio-preview">
          <Icon icon={VolumeHighIcon} size={26} />
          <span>Audio</span>
        </span>
      )
      : <audio className="media-content" src={Capacitor.convertFileSrc(item.uri)} controls preload="metadata" aria-label={item.caption || item.fileName} />
  }

  return <img className="media-content" src={Capacitor.convertFileSrc(item.uri)} alt={item.caption || item.fileName} onError={() => setUnavailableUri(item.uri)} />
}

function useVisibleVideo(videoRef, rootRef, itemId, onPlaybackError) {
  useEffect(() => {
    const video = videoRef.current
    const root = rootRef?.current || null
    if (!video || !('IntersectionObserver' in window)) return undefined

    const visibilityThreshold = 0.65
    let isVisible = false

    function playWhenReady() {
      if (!isVisible || !video.paused || video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) return
      video.removeEventListener('canplay', playWhenReady)
      video.play().catch((error) => {
        if (error.name !== 'AbortError') onPlaybackError()
      })
    }

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        isVisible = entry.isIntersecting && entry.intersectionRatio >= visibilityThreshold
        if (isVisible) {
          if (video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) {
            playWhenReady()
          } else {
            video.addEventListener('canplay', playWhenReady)
          }
        } else {
          video.removeEventListener('canplay', playWhenReady)
          video.pause()
        }
      })
    }, { root, threshold: [visibilityThreshold] })

    observer.observe(video)
    return () => {
      isVisible = false
      observer.disconnect()
      video.removeEventListener('canplay', playWhenReady)
      video.pause()
    }
  }, [itemId, onPlaybackError, rootRef, videoRef])
}

function ReelVideo({ item, rootRef, muted, onPlaybackError }) {
  const videoRef = useRef(null)
  useVisibleVideo(videoRef, rootRef, item.id, onPlaybackError)

  return (
    <video
      ref={videoRef}
      className="reel-video"
      src={Capacitor.convertFileSrc(item.uri)}
      controls
      loop
      muted={muted}
      playsInline
      preload="metadata"
      poster={item.thumbnailUri ? Capacitor.convertFileSrc(item.thumbnailUri) : undefined}
      aria-label={item.fileName}
      onError={onPlaybackError}
    />
  )
}

function FeedVideoPreview({ item, onOpen, onPlaybackError }) {
  const videoRef = useRef(null)
  useVisibleVideo(videoRef, null, item.id, onPlaybackError)

  return (
    <button
      className="video-open-button"
      type="button"
      onClick={onOpen}
      aria-label={`Open ${item.caption || item.fileName} in Reels`}
    >
      {item.available === false
        ? <span className="media-unavailable" role="status">Original media is unavailable</span>
        : (
          <video
            ref={videoRef}
            className="media-content"
            src={Capacitor.convertFileSrc(item.uri)}
            loop
            muted
            playsInline
            preload="metadata"
            poster={item.thumbnailUri ? Capacitor.convertFileSrc(item.thumbnailUri) : undefined}
            aria-hidden="true"
            onError={onPlaybackError}
          />
        )}
      <span className="video-open-indicator"><Icon icon={Video01Icon} size={20} /></span>
    </button>
  )
}

function App() {
  const [profiles, setProfiles] = useState([])
  const [activeProfileId, setActiveProfileId] = useState('')
  const [media, setMedia] = useState([])
  const [likedMediaIds, setLikedMediaIds] = useState([])
  const [commentsByMediaId, setCommentsByMediaId] = useState({})
  const [collections, setCollections] = useState([])
  const [darkMode, setDarkMode] = useState(false)
  const [activeNav, setActiveNav] = useState('Home')
  const [ready, setReady] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [storageError, setStorageError] = useState('')
  const [notice, setNotice] = useState('')
  const [profileDialogOpen, setProfileDialogOpen] = useState(false)
  const [profileDeleteDialogOpen, setProfileDeleteDialogOpen] = useState(false)
  const [profileDeleting, setProfileDeleting] = useState(false)
  const [collectionDialogOpen, setCollectionDialogOpen] = useState(false)
  const [collectionPickerOpen, setCollectionPickerOpen] = useState(false)
  const [collectionName, setCollectionName] = useState('')
  const [selectedCollectionId, setSelectedCollectionId] = useState('')
  const [newProfileName, setNewProfileName] = useState('')
  const [profileNameDialogOpen, setProfileNameDialogOpen] = useState(false)
  const [profileNameDraft, setProfileNameDraft] = useState('')
  const [storyProfileId, setStoryProfileId] = useState('')
  const [storyItemIndex, setStoryItemIndex] = useState(0)
  const [commentMediaId, setCommentMediaId] = useState('')
  const [commentDraft, setCommentDraft] = useState('')
  const [editingTitleMediaId, setEditingTitleMediaId] = useState('')
  const [titleDraft, setTitleDraft] = useState('')
  const [viewingImageId, setViewingImageId] = useState('')
  const [mediaDeleteTargetId, setMediaDeleteTargetId] = useState('')
  const [mediaDeleting, setMediaDeleting] = useState(false)
  const [moreMenuOpen, setMoreMenuOpen] = useState(false)
  const [muted, setMuted] = useState(true)
  const [reelTargetId, setReelTargetId] = useState('')
  const reelFeedRef = useRef(null)
  const reelCardRefs = useRef(new Map())
  const backActionRef = useRef(null)

  useEffect(() => {
    let cancelled = false

    async function restoreSavedData() {
      let savedState = null
      try {
        savedState = await getAppState()
      } catch (error) {
        if (!cancelled) setStorageError(`Saved settings could not be opened: ${error.message}`)
      }

      let records = []
      try {
        records = await getAllMedia()
      } catch (error) {
        if (!cancelled) {
          setStorageError(`Local media could not be opened: ${error.message}`)
        }
      }

      if (cancelled) return

      const restoredMedia = records
      const saved = normalizeSavedState(savedState)
      const selectedProfile = saved.profiles.some((profile) => profile.id === saved.activeProfileId)
        ? saved.activeProfileId
        : saved.profiles[0].id

      setProfiles(saved.profiles)
      setActiveProfileId(selectedProfile)
      setDarkMode(saved.darkMode)
      setLikedMediaIds(saved.likedMediaIds)
      setCommentsByMediaId(saved.commentsByMediaId)
      setCollections(saved.collections)
      setMedia(restoredMedia)
      setReady(true)
    }

    restoreSavedData()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!ready) return

    const savedState = {
      profiles,
      activeProfileId,
      darkMode,
      likedMediaIds,
      commentsByMediaId,
      collections,
    }

    Promise.resolve().then(async () => {
      try {
        await putAppState(savedState)
      } catch (error) {
        setStorageError(`App data could not be saved: ${error.message}`)
      }
    })
  }, [profiles, activeProfileId, darkMode, likedMediaIds, commentsByMediaId, collections, ready])

  useEffect(() => {
    setSystemTheme(darkMode).catch((error) => {
      setStorageError(`System bars could not be updated: ${error.message}`)
    })
  }, [darkMode])

  useEffect(() => {
    if (!notice) return undefined
    const timer = window.setTimeout(() => setNotice(''), 3200)
    return () => window.clearTimeout(timer)
  }, [notice])

  const activeProfile = profiles.find((profile) => profile.id === activeProfileId)
  const profileMedia = useMemo(
    () => media
      .filter((item) => item.profileId === activeProfileId && item.kind === 'upload')
      .sort((left, right) => right.createdAt - left.createdAt),
    [media, activeProfileId],
  )
  const homeMedia = useMemo(() => shuffleMedia(profileMedia), [profileMedia])
  const profileVideos = useMemo(
    () => shuffleMedia(profileMedia.filter((item) => item.mediaType === 'video')),
    [profileMedia],
  )
  const likedMedia = useMemo(
    () => media
      .filter((item) => item.kind === 'upload' && likedMediaIds.includes(item.id))
      .sort((left, right) => right.createdAt - left.createdAt),
    [media, likedMediaIds],
  )
  const profileCollections = collections.filter((collection) => collection.profileId === activeProfileId)
  const selectedCollection = profileCollections.find((collection) => collection.id === selectedCollectionId)
  const selectedCollectionMedia = (selectedCollection?.mediaIds || [])
    .map((id) => profileMedia.find((item) => item.id === id))
    .filter(Boolean)
  const activeAvatar = media.find((item) => item.id === activeProfile?.avatarId)
  const avatarUrl = activeAvatar?.available === false ? undefined : activeAvatar?.uri
  const storyProfile = profiles.find((profile) => profile.id === storyProfileId)
  const storyMedia = media
    .filter((item) => item.profileId === storyProfileId && item.kind === 'upload')
    .sort((left, right) => left.createdAt - right.createdAt)
  const currentStory = storyMedia[storyItemIndex]

  useEffect(() => {
    if (activeNav !== 'Reels' || !reelTargetId) return
    const feed = reelFeedRef.current
    const target = reelCardRefs.current.get(reelTargetId)
    if (!feed || !target) return

    const feedTop = feed.getBoundingClientRect().top
    const targetTop = target.getBoundingClientRect().top
    feed.scrollTop += targetTop - feedTop
    setReelTargetId('')
  }, [activeNav, profileVideos, reelTargetId])

  const commentsMedia = media.find((item) => item.id === commentMediaId)
  const editingTitleMedia = media.find((item) => item.id === editingTitleMediaId)
  const viewingImage = media.find((item) => item.id === viewingImageId && item.mediaType === 'image')
  const mediaDeleteTarget = media.find((item) => item.id === mediaDeleteTargetId)

  useEffect(() => {
    if (
      !commentMediaId
      && !editingTitleMediaId
      && !viewingImageId
      && !mediaDeleteTargetId
      && !profileDeleteDialogOpen
      && !profileNameDialogOpen
      && !collectionDialogOpen
      && !collectionPickerOpen
    ) return undefined

    function handleOverlayKeyDown(event) {
      if (event.key !== 'Escape') return
      if (mediaDeleteTargetId) {
        if (!mediaDeleting) setMediaDeleteTargetId('')
        return
      }
      setCommentMediaId('')
      setEditingTitleMediaId('')
      setViewingImageId('')
      if (!profileDeleting) setProfileDeleteDialogOpen(false)
      setProfileNameDialogOpen(false)
      setCollectionDialogOpen(false)
      setCollectionPickerOpen(false)
    }

    window.addEventListener('keydown', handleOverlayKeyDown)
    return () => window.removeEventListener('keydown', handleOverlayKeyDown)
  }, [
    commentMediaId,
    editingTitleMediaId,
    viewingImageId,
    mediaDeleteTargetId,
    mediaDeleting,
    profileDeleteDialogOpen,
    profileDeleting,
    profileNameDialogOpen,
    collectionDialogOpen,
    collectionPickerOpen,
  ])

  function showMessage(message) {
    setNotice(message)
  }

  useEffect(() => {
    backActionRef.current = () => {
      if (mediaDeleting || profileDeleting) return true
      if (mediaDeleteTargetId) {
        setMediaDeleteTargetId('')
      } else if (profileDeleteDialogOpen) {
        setProfileDeleteDialogOpen(false)
      } else if (profileNameDialogOpen) {
        setProfileNameDialogOpen(false)
      } else if (profileDialogOpen) {
        setProfileDialogOpen(false)
      } else if (collectionPickerOpen) {
        setCollectionPickerOpen(false)
      } else if (collectionDialogOpen) {
        setCollectionDialogOpen(false)
      } else if (commentMediaId) {
        setCommentMediaId('')
      } else if (editingTitleMediaId) {
        setEditingTitleMediaId('')
      } else if (viewingImageId) {
        setViewingImageId('')
      } else if (storyProfileId) {
        setStoryProfileId('')
      } else if (moreMenuOpen) {
        setMoreMenuOpen(false)
      } else if (activeNav !== 'Home') {
        setActiveNav('Home')
        setReelTargetId('')
        setSelectedCollectionId('')
      } else {
        return false
      }

      return true
    }
  }, [
    activeNav,
    collectionDialogOpen,
    collectionPickerOpen,
    commentMediaId,
    editingTitleMediaId,
    mediaDeleteTargetId,
    mediaDeleting,
    moreMenuOpen,
    profileDeleteDialogOpen,
    profileDeleting,
    profileDialogOpen,
    profileNameDialogOpen,
    storyProfileId,
    viewingImageId,
  ])

  useEffect(() => {
    const backGuardState = { loveGalleryBackGuard: true }
    window.history.pushState(backGuardState, '', window.location.href)

    function handlePopState() {
      if (!backActionRef.current?.()) return
      window.history.pushState(backGuardState, '', window.location.href)
    }

    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  const reportPlaybackError = useCallback(() => {
    setNotice('This media may have been moved or access may have been revoked.')
  }, [])

  async function chooseMedia(kind = 'upload') {
    if (!activeProfile || uploading) return

    setUploading(true)
    setStorageError('')
    try {
      const selectedItems = await pickMedia({
        profileId: activeProfile.id,
        kind,
        maxItems: kind === 'avatar' ? 1 : undefined,
      })
      if (!selectedItems.length) return

      if (kind === 'avatar') {
        const [avatar] = selectedItems
        if (avatar.mediaType !== 'image') {
          throw new Error('Choose an image for the profile picture.')
        }
        setMedia((current) => [
          avatar,
          ...current.filter((item) => item.id !== activeProfile.avatarId && item.id !== avatar.id),
        ])
        setProfiles((current) => current.map((profile) => (
          profile.id === activeProfile.id ? { ...profile, avatarId: avatar.id } : profile
        )))
        if (activeProfile.avatarId && activeProfile.avatarId !== avatar.id) {
          try {
            await deleteMedia(activeProfile.avatarId)
          } catch (error) {
            setStorageError(`New profile photo saved, but the previous reference could not be removed: ${error.message}`)
          }
        }
        showMessage('Profile photo updated')
      } else {
        setMedia((current) => [
          ...selectedItems.filter((selected) => !current.some((item) => item.id === selected.id)),
          ...current,
        ])
        showMessage(`${selectedItems.length} ${selectedItems.length === 1 ? 'item' : 'items'} added to ${activeProfile.name}`)
      }
    } catch (error) {
      setStorageError(`Selected media could not be added: ${error.message}`)
    } finally {
      setUploading(false)
    }
  }

  async function removeUpload(item) {
    try {
      await deleteMedia(item.id)
      setMedia((current) => current.filter((entry) => entry.id !== item.id))
      setLikedMediaIds((current) => current.filter((id) => id !== item.id))
      setCommentsByMediaId((current) => {
        const next = { ...current }
        delete next[item.id]
        return next
      })
      setCollections((current) => current.map((collection) => ({
        ...collection,
        mediaIds: collection.mediaIds.filter((id) => id !== item.id),
      })))
      if (commentMediaId === item.id) setCommentMediaId('')
      if (editingTitleMediaId === item.id) setEditingTitleMediaId('')
      if (viewingImageId === item.id) setViewingImageId('')
      if (reelTargetId === item.id) setReelTargetId('')
      setMediaDeleteTargetId((current) => (current === item.id ? '' : current))
      showMessage('Media removed from this profile')
      return true
    } catch (error) {
      setStorageError(`Media could not be removed: ${error.message}`)
      return false
    }
  }

  function requestMediaDeletion(item) {
    setMediaDeleteTargetId(item.id)
  }

  async function confirmMediaDeletion() {
    if (!mediaDeleteTarget || mediaDeleting) return

    setMediaDeleting(true)
    try {
      await removeUpload(mediaDeleteTarget)
    } finally {
      setMediaDeleting(false)
    }
  }

  async function deleteActiveProfile() {
    if (!activeProfile || profiles.length <= 1 || profileDeleting || uploading) return

    const deletedProfileId = activeProfile.id
    const deletedProfileName = activeProfile.name
    const profileMediaItems = media.filter((item) => item.profileId === deletedProfileId)
    const deletedMediaIds = new Set(profileMediaItems.map((item) => item.id))
    setProfileDeleting(true)
    setStorageError('')

    try {
      await deleteMediaForProfile(deletedProfileId)

      const remainingProfiles = profiles.filter((profile) => profile.id !== deletedProfileId)
      setProfiles(remainingProfiles)
      setActiveProfileId(remainingProfiles[0].id)
      setMedia((current) => current.filter((item) => item.profileId !== deletedProfileId))
      setLikedMediaIds((current) => current.filter((id) => !deletedMediaIds.has(id)))
      setCommentsByMediaId((current) => Object.fromEntries(
        Object.entries(current).filter(([mediaId]) => !deletedMediaIds.has(mediaId)),
      ))
      setCollections((current) => current.filter((collection) => collection.profileId !== deletedProfileId))
      setSelectedCollectionId('')
      setStoryProfileId('')
      setCommentMediaId('')
      setEditingTitleMediaId('')
      setViewingImageId('')
      setProfileDeleteDialogOpen(false)
      setActiveNav('Home')
      showMessage(`${deletedProfileName} and its media were deleted`)
    } catch (error) {
      setStorageError(`Profile could not be deleted: ${error.message}`)
      setProfileDeleteDialogOpen(false)
    } finally {
      setProfileDeleting(false)
    }
  }

  function createProfile(event) {
    event.preventDefault()
    const name = newProfileName.trim()
    if (!name) return

    const profile = { id: createId(), name, avatarId: null }
    setProfiles((current) => [...current, profile])
    setActiveProfileId(profile.id)
    setNewProfileName('')
    setProfileDialogOpen(false)
    setSelectedCollectionId('')
    setActiveNav('Profile')
    showMessage(`Profile “${name}” created`)
  }

  function openProfileNameEditor() {
    if (!activeProfile) return
    setProfileNameDraft(activeProfile.name)
    setProfileNameDialogOpen(true)
  }

  function saveProfileName(event) {
    event.preventDefault()
    if (!activeProfile) return
    const name = profileNameDraft.trim()
    if (!name) return

    setProfiles((current) => current.map((profile) => (
      profile.id === activeProfile.id ? { ...profile, name } : profile
    )))
    setProfileNameDialogOpen(false)
    showMessage('Profile name updated')
  }

  function switchToNextProfile() {
    if (profiles.length < 2) return
    const currentIndex = profiles.findIndex((profile) => profile.id === activeProfileId)
    const nextProfile = profiles[(currentIndex + 1) % profiles.length]
    setActiveProfileId(nextProfile.id)
    setSelectedCollectionId('')
    setReelTargetId('')
    setActiveNav('Home')
    showMessage(`Switched to ${nextProfile.name}`)
  }

  function toggleLike(itemId) {
    setLikedMediaIds((current) => (
      current.includes(itemId) ? current.filter((id) => id !== itemId) : [...current, itemId]
    ))
  }

  function openStory(profile) {
    setStoryProfileId(profile.id)
    setStoryItemIndex(0)
  }

  function createCollection(event) {
    event.preventDefault()
    const name = collectionName.trim()
    if (!name || !activeProfile) return

    const collection = {
      id: createId(),
      profileId: activeProfile.id,
      name,
      mediaIds: [],
    }
    setCollections((current) => [...current, collection])
    setCollectionName('')
    setCollectionDialogOpen(false)
    setSelectedCollectionId(collection.id)
    setActiveNav('Collections')
    showMessage(`Collection “${name}” created`)
  }

  function toggleSelectedCollectionMedia(mediaId) {
    if (!selectedCollection) return
    setCollections((current) => current.map((collection) => {
      if (collection.id !== selectedCollection.id) return collection
      const mediaIds = collection.mediaIds.includes(mediaId)
        ? collection.mediaIds.filter((id) => id !== mediaId)
        : [...collection.mediaIds, mediaId]
      return { ...collection, mediaIds }
    }))
  }

  function openMedia(item) {
    if (item.mediaType === 'image') {
      setViewingImageId(item.id)
    } else {
      setActiveProfileId(item.profileId)
      setSelectedCollectionId('')
      if (item.mediaType === 'video') {
        setReelTargetId(item.id)
        setActiveNav('Reels')
      } else {
        setReelTargetId('')
        setActiveNav('Home')
      }
    }
  }

  function openTitleEditor(item) {
    setEditingTitleMediaId(item.id)
    setTitleDraft(item.caption || '')
  }

  async function saveMediaTitle(event) {
    event.preventDefault()
    if (!editingTitleMedia) return

    const title = titleDraft.trim()
    const record = { ...editingTitleMedia }
    try {
      await putMedia({ ...record, caption: title })
      setMedia((current) => current.map((item) => (
        item.id === editingTitleMedia.id ? { ...item, caption: title } : item
      )))
      setEditingTitleMediaId('')
      showMessage('Photo title updated')
    } catch (error) {
      setStorageError(`Photo title could not be saved: ${error.message}`)
    }
  }

  function submitComment(event) {
    event.preventDefault()
    const text = commentDraft.trim()
    if (!text || !commentsMedia || !activeProfile) return

    const comment = {
      id: createId(),
      profileId: activeProfile.id,
      profileName: activeProfile.name,
      text,
    }
    setCommentsByMediaId((current) => ({
      ...current,
      [commentsMedia.id]: [...(current[commentsMedia.id] || []), comment],
    }))
    setCommentDraft('')
  }

  function handleNavigation(name) {
    if (name === 'Create') {
      chooseMedia('upload')
      return
    }
    setReelTargetId('')
    setActiveNav(name)
  }

  const navigation = [
    { name: 'Home', icon: Home01Icon },
    { name: 'Reels', icon: Video01Icon },
    { name: 'Liked', icon: FavouriteIcon },
    { name: 'Create', icon: Add01Icon },
  ]
  const visibleMedia = activeNav === 'Reels'
    ? profileVideos
    : activeNav === 'Liked'
      ? likedMedia
      : activeNav === 'Home'
        ? homeMedia
        : profileMedia
  const isProfileRoute = activeNav === 'Profile' || activeNav === 'Collections'
  const pageTitle = isProfileRoute
    ? activeProfile?.name
    : activeNav === 'Liked'
      ? 'Liked posts'
      : activeNav

  if (!ready) {
    return <main className="loading-screen" aria-live="polite">Opening your local gallery…</main>
  }

  return (
    <div className={`app-shell ${darkMode ? 'theme-dark' : 'theme-light'}`}>
      <aside className="left-sidebar" aria-label="Main navigation">
        <a className="wordmark" href="#" aria-label="Jibeshgram home">Jibeshgram</a>
        <nav className="primary-nav">
          {navigation.map(({ name, icon }) => (
            <button
              className={`nav-item ${activeNav === name ? 'is-active' : ''}`}
              key={name}
              onClick={() => handleNavigation(name)}
              type="button"
              aria-current={activeNav === name ? 'page' : undefined}
            >
              <Icon icon={icon} />
              <span>{name}</span>
            </button>
          ))}
          <button
            className={`nav-item profile-nav ${activeNav === 'Profile' ? 'is-active' : ''}`}
            type="button"
            onClick={() => setActiveNav('Profile')}
            onDoubleClick={switchToNextProfile}
            title="Double-click to switch profiles"
          >
            <ProfileAvatar profile={activeProfile || DEFAULT_PROFILE} imageUrl={avatarUrl} />
            <span>Profile</span>
          </button>
        </nav>
        <div className="more-wrap">
          {moreMenuOpen && (
            <div className="sidebar-menu">
              <div className="profile-switch-list" aria-label="Switch profiles">
                {profiles.map((profile) => (
                  <button
                    className={`profile-switch-option ${profile.id === activeProfileId ? 'is-current' : ''}`}
                    type="button"
                    key={profile.id}
                    aria-current={profile.id === activeProfileId ? 'true' : undefined}
                    onClick={() => {
                      setActiveProfileId(profile.id)
                      setSelectedCollectionId('')
                      setReelTargetId('')
                      setActiveNav('Home')
                      setMoreMenuOpen(false)
                    }}
                  >
                    <ProfileAvatar
                      profile={profile}
                      imageUrl={media.find((item) => item.id === profile.avatarId)?.uri}
                    />
                    <span>{profile.name}</span>
                    {profile.id === activeProfileId && <span className="current-profile-label">Current</span>}
                  </button>
                ))}
              </div>
              <div className="sidebar-menu-divider" role="separator" />
              <button type="button" onClick={() => setDarkMode((current) => !current)}>
                <Icon icon={darkMode ? Sun03Icon : Moon02Icon} size={19} />
                <span>{darkMode ? 'Switch to light mode' : 'Switch to dark mode'}</span>
              </button>
              <button type="button" onClick={() => {
                setProfileDialogOpen(true)
                setMoreMenuOpen(false)
              }}>
                <Icon icon={Add01Icon} size={19} />
                <span>Create profile</span>
              </button>
            </div>
          )}
          <button className="nav-item more-nav" type="button" onClick={() => setMoreMenuOpen((current) => !current)} aria-expanded={moreMenuOpen}>
            <Icon icon={Menu01Icon} />
            <span>More</span>
          </button>
        </div>
      </aside>

      <main className={`main-content ${activeNav === 'Reels' ? 'is-reels' : ''}`}>
        <header className="topbar">
          <a className="wordmark mobile-wordmark" href="#" aria-label="Jibeshgram home">Jibeshgram</a>
          <div className="topbar-profile">
            <ProfileAvatar profile={activeProfile || DEFAULT_PROFILE} imageUrl={avatarUrl} />
            <label className="profile-picker-label" htmlFor="profile-picker">Switch profile</label>
            <select
              id="profile-picker"
              className="profile-picker"
              value={activeProfileId}
              onChange={(event) => {
                setActiveProfileId(event.target.value)
                setSelectedCollectionId('')
                setReelTargetId('')
                setActiveNav('Home')
              }}
              aria-label="Switch profile"
            >
              {profiles.map((profile) => <option value={profile.id} key={profile.id}>{profile.name}</option>)}
            </select>
            <button className="quiet-button" type="button" onClick={() => setProfileDialogOpen(true)}>
              <Icon icon={Add01Icon} size={18} />
              <span>New profile</span>
            </button>
          </div>
          <div className="topbar-actions">
            <button
              className="quiet-button theme-toggle"
              type="button"
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              onClick={() => setDarkMode((current) => !current)}
            >
              <Icon icon={darkMode ? Sun03Icon : Moon02Icon} size={18} />
              <span>{darkMode ? 'Light mode' : 'Dark mode'}</span>
            </button>
            <button
              className="primary-button"
              type="button"
              aria-label="Add media"
              onClick={() => chooseMedia('upload')}
              disabled={uploading}
            >
              <Icon icon={Camera01Icon} size={18} />
              <span>{uploading ? 'Adding…' : 'Add media'}</span>
            </button>
          </div>
        </header>

        <section className={`content-area ${activeNav === 'Reels' ? 'reels-page' : ''}`}>
          <div className="content-grid">
          <div className="primary-column">
          {activeNav === 'Home' && (
            <div className="stories-row" aria-label="Highlights">
              {profiles.map((profile) => {
                const profileAvatar = media.find((item) => item.id === profile.avatarId)?.uri
                const hasHighlights = media.some((item) => item.profileId === profile.id && item.kind === 'upload')
                return (
                  <button className="story" type="button" key={profile.id} onClick={() => openStory(profile)}>
                    <span className={`story-ring ${hasHighlights ? 'has-highlights' : ''}`}>
                      <ProfileAvatar profile={profile} imageUrl={profileAvatar} />
                      {profile.id === activeProfileId && <span className="story-add">+</span>}
                    </span>
                    <span className="story-name">{profile.name}</span>
                  </button>
                )
              })}
              <button className="story add-story" type="button" onClick={() => setProfileDialogOpen(true)}>
                <span className="story-ring"><Icon icon={Add01Icon} size={24} /></span>
                <span className="story-name">Add profile</span>
              </button>
            </div>
          )}

          {activeNav !== 'Home' && activeNav !== 'Reels' && !isProfileRoute && (
          <div className="page-heading">
            <div>
              <p className="eyebrow">{activeNav.toUpperCase()}</p>
              <h1>{pageTitle || 'Your gallery'}</h1>
              <p className="page-subtitle">
                {activeNav === 'Liked' ? 'Liked posts from every profile.' : 'Videos from this profile.'}
              </p>
            </div>
            <div className="profile-summary">
              {activeNav === 'Liked'
                ? <span><strong>{likedMedia.length}</strong> posts</span>
                : (
                  <>
                    <span><strong>{profileMedia.length}</strong> posts</span>
                    <span><strong>{profileVideos.length}</strong> reels</span>
                  </>
                )}
            </div>
          </div>
          )}

          {storageError && (
            <div className="storage-message" role="alert">
              <span>{storageError}</span>
              <button type="button" onClick={() => setStorageError('')} aria-label="Dismiss storage message">Dismiss</button>
            </div>
          )}

          {isProfileRoute ? (
            <section className="profile-section" aria-label={`${activeProfile?.name} media`}>
              <div className="profile-cover">
                <button className="profile-photo-button" type="button" onClick={() => chooseMedia('avatar')} aria-label="Change profile photo">
                  <ProfileAvatar profile={activeProfile || DEFAULT_PROFILE} imageUrl={avatarUrl} className="profile-avatar-large" />
                </button>
                <div className="profile-cover-details">
                  <h1>{activeProfile?.name}</h1>
                  <div className="profile-stats" aria-label="Album statistics">
                    <span><strong>{profileMedia.length}</strong> posts</span>
                    <span><strong>{profileVideos.length}</strong> reels</span>
                    <span><strong>{profileMedia.length}</strong> highlights</span>
                  </div>
                  <p>Your photos and videos remain in their original locations.</p>
                  <div className="profile-actions">
                    <button className="quiet-button profile-edit-button" type="button" onClick={() => chooseMedia('avatar')}>
                      Edit profile photo
                    </button>
                    <button className="quiet-button profile-edit-button" type="button" onClick={openProfileNameEditor}>
                      Change name
                    </button>
                    <button
                      className="profile-delete-button"
                      type="button"
                      onClick={() => {
                        setStorageError('')
                        setProfileDeleteDialogOpen(true)
                      }}
                      disabled={profiles.length <= 1 || uploading || profileDeleting}
                      aria-describedby={profiles.length <= 1 ? 'last-profile-note' : undefined}
                    >
                      Delete profile
                    </button>
                  </div>
                  {profiles.length <= 1 && <p className="profile-delete-note" id="last-profile-note">Keep at least one profile in your gallery.</p>}
                </div>
              </div>
              <nav className="profile-tabs" aria-label="Album media">
                <button
                  className={`profile-tab ${activeNav === 'Profile' ? 'is-active' : ''}`}
                  type="button"
                  aria-current={activeNav === 'Profile' ? 'page' : undefined}
                  onClick={() => {
                    setSelectedCollectionId('')
                    setActiveNav('Profile')
                  }}
                >
                  <Icon icon={Image01Icon} size={17} />
                  <span>Posts</span>
                </button>
                <button className="profile-tab" type="button" onClick={() => {
                  setSelectedCollectionId('')
                  setReelTargetId('')
                  setActiveNav('Reels')
                }}>
                  <Icon icon={Video01Icon} size={17} />
                  <span>Reels</span>
                </button>
                <button
                  className={`profile-tab ${activeNav === 'Collections' ? 'is-active' : ''}`}
                  type="button"
                  aria-current={activeNav === 'Collections' ? 'page' : undefined}
                  onClick={() => setActiveNav('Collections')}
                >
                  <span>Collections</span>
                </button>
                {activeNav === 'Profile' && (
                  <button className="quiet-button" type="button" onClick={() => chooseMedia('upload')}>
                    <Icon icon={Add01Icon} size={18} />
                    <span>Add media</span>
                  </button>
                )}
              </nav>
              {activeNav === 'Collections' ? (
                <section className="collections-section" aria-label={`${activeProfile?.name} collections`}>
                  {selectedCollection ? (
                    <>
                      <div className="collection-heading">
                        <button className="collection-back" type="button" onClick={() => setSelectedCollectionId('')}>
                          All collections
                        </button>
                        <h2>{selectedCollection.name}</h2>
                        <button
                          className="quiet-button"
                          type="button"
                          onClick={() => setCollectionPickerOpen(true)}
                          disabled={!profileMedia.length}
                        >
                          <Icon icon={Add01Icon} size={17} />
                          <span>Add posts</span>
                        </button>
                      </div>
                      {selectedCollectionMedia.length ? (
                        <div className="media-grid">
                          {selectedCollectionMedia.map((item) => (
                            <div className="media-grid-item" key={item.id}>
                              <button className="grid-preview" type="button" onClick={() => openMedia(item)} aria-label={`Open ${item.caption || item.fileName}`}>
                                <MediaContent item={item} compact />
                                {item.mediaType !== 'image' && (
                                  <span className="video-indicator">
                                    <Icon icon={item.mediaType === 'audio' ? VolumeHighIcon : Video01Icon} size={20} />
                                  </span>
                                )}
                              </button>
                              <div className="grid-item-footer">
                                <span title={item.caption || item.fileName}>{item.caption || item.fileName}</span>
                                <button type="button" onClick={() => toggleSelectedCollectionMedia(item.id)}>Remove</button>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="collection-empty">
                          <h3>This collection is empty</h3>
                          <p>Add posts from this profile to organize them in this folder.</p>
                          <button
                            className="primary-button"
                            type="button"
                            onClick={() => setCollectionPickerOpen(true)}
                            disabled={!profileMedia.length}
                          >
                            Add posts
                          </button>
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="collection-heading">
                        <div>
                          <h2>Collections</h2>
                          <p>Folders for posts in this profile.</p>
                        </div>
                        <button className="primary-button" type="button" onClick={() => setCollectionDialogOpen(true)}>
                          <Icon icon={Add01Icon} size={17} />
                          <span>New folder</span>
                        </button>
                      </div>
                      {profileCollections.length ? (
                        <div className="collections-grid">
                          {profileCollections.map((collection) => (
                            <button
                              className="collection-folder"
                              type="button"
                              key={collection.id}
                              onClick={() => setSelectedCollectionId(collection.id)}
                            >
                              <span className="collection-folder-icon"><Icon icon={Image01Icon} size={24} /></span>
                              <strong>{collection.name}</strong>
                              <span>{collection.mediaIds.length} {collection.mediaIds.length === 1 ? 'post' : 'posts'}</span>
                            </button>
                          ))}
                        </div>
                      ) : (
                        <div className="collection-empty">
                          <h3>No collections yet</h3>
                          <p>Create a folder to group posts from this profile.</p>
                        </div>
                      )}
                    </>
                  )}
                </section>
              ) : profileMedia.length ? (
                <div className="media-grid">
                  {profileMedia.map((item) => (
                    <div className="media-grid-item" key={item.id}>
                      <button className="grid-preview" type="button" onClick={() => openMedia(item)} aria-label={`Open ${item.caption || item.fileName}`}>
                        <MediaContent item={item} compact />
                        {item.mediaType !== 'image' && <span className="video-indicator"><Icon icon={item.mediaType === 'audio' ? VolumeHighIcon : Video01Icon} size={20} /></span>}
                      </button>
                      <div className="grid-item-footer">
                        <span title={item.caption || item.fileName}>{item.caption || item.fileName}</span>
                        <button type="button" onClick={() => openTitleEditor(item)} aria-label={`Edit title for ${item.fileName}`}>Edit</button>
                        <button type="button" onClick={() => requestMediaDeletion(item)} aria-label={`Remove ${item.fileName}`}>Remove</button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState
                  title="Share your first post"
                  description="Choose photos or videos from your device. Only their references are added to this profile."
                  onUpload={() => chooseMedia('upload')}
                  uploading={uploading}
                />
              )}
            </section>
          ) : (
            <section
              ref={activeNav === 'Reels' ? reelFeedRef : null}
              className={`feed-section ${activeNav === 'Reels' ? 'reels-feed' : ''}`}
            aria-label={activeNav === 'Reels' ? 'Your reels' : activeNav === 'Liked' ? 'Liked posts' : 'Your posts'}
            >
              {visibleMedia.length ? (
                <div className="feed-list">
                {visibleMedia.map((item) => {
                  const itemProfile = activeNav === 'Liked'
                    ? profiles.find((profile) => profile.id === item.profileId) || DEFAULT_PROFILE
                    : activeProfile || DEFAULT_PROFILE
                  const itemAvatarUrl = media.find((entry) => entry.id === itemProfile.avatarId)?.uri
                  return (
                    <article
                      className={`feed-card ${activeNav === 'Reels' ? 'reel-card' : ''}`}
                      key={item.id}
                      ref={activeNav === 'Reels' ? (element) => {
                        if (element) reelCardRefs.current.set(item.id, element)
                        else reelCardRefs.current.delete(item.id)
                      } : undefined}
                    >
                      {activeNav === 'Reels' ? (
                        <>
                          <div className="reel-unit">
                            <div className="reel-stage">
                              {item.available === false
                                ? <span className="media-unavailable reel-unavailable" role="status">Original media is unavailable</span>
                                : (
                                  <ReelVideo
                                    item={item}
                                    rootRef={reelFeedRef}
                                    muted={muted}
                                    onPlaybackError={reportPlaybackError}
                                  />
                                )}
                              <header className="reel-author">
                                <ProfileAvatar profile={itemProfile} imageUrl={itemAvatarUrl} />
                                <strong>{itemProfile.name}</strong>
                                <button
                                  className="reel-remove"
                                  type="button"
                                  onClick={() => requestMediaDeletion(item)}
                                  aria-label={`Remove ${item.fileName}`}
                                >
                                  Remove
                                </button>
                              </header>
                              <div className="reel-caption">
                                <strong>{itemProfile.name}</strong>
                                <span>{item.caption}</span>
                              </div>
                            </div>
                            <div className="reel-action-rail" aria-label="Reel actions">
                              <button
                                className={`reel-action ${likedMediaIds.includes(item.id) ? 'is-liked' : ''}`}
                                type="button"
                                onClick={() => toggleLike(item.id)}
                                aria-label={likedMediaIds.includes(item.id) ? 'Unlike reel' : 'Like reel'}
                              >
                                <Icon icon={FavouriteIcon} size={26} />
                                <span>{likedMediaIds.includes(item.id) ? 'Liked' : 'Like'}</span>
                              </button>
                              <button
                                className="reel-action"
                                type="button"
                                onClick={() => {
                                  setCommentMediaId(item.id)
                                  setCommentDraft('')
                                }}
                                aria-label={`View comments (${(commentsByMediaId[item.id] || []).length})`}
                              >
                                <Icon icon={Comment01Icon} size={24} />
                                <span>Comment</span>
                              </button>
                              <button
                                className="reel-action"
                                type="button"
                                onClick={() => setMuted((current) => !current)}
                                aria-label={muted ? 'Unmute reel' : 'Mute reel'}
                              >
                                <Icon icon={muted ? VolumeMute01Icon : VolumeHighIcon} size={24} />
                                <span>{muted ? 'Muted' : 'Sound'}</span>
                              </button>
                              <button className="reel-action reel-owner" type="button" onClick={() => setActiveNav('Profile')} aria-label="View profile">
                                <ProfileAvatar profile={itemProfile} imageUrl={itemAvatarUrl} />
                              </button>
                            </div>
                          </div>
                        </>
                      ) : (
                        <>
                      <header className="feed-card-header">
                        <ProfileAvatar profile={itemProfile} imageUrl={itemAvatarUrl} />
                        <div className="feed-author">
                          <strong>{itemProfile.name}</strong>
                        </div>
                        {activeNav !== 'Liked' && (
                          <button className="remove-button" type="button" onClick={() => requestMediaDeletion(item)} aria-label={`Remove ${item.fileName}`}>Remove</button>
                        )}
                      </header>
                      <div className={`feed-media ${item.mediaType === 'video' ? 'is-video' : ''} ${item.mediaType === 'audio' ? 'is-audio' : ''}`}>
                        {item.mediaType === 'image' ? (
                          <button
                            className="image-open-button"
                            type="button"
                            onClick={() => setViewingImageId(item.id)}
                            aria-label={`View full image: ${item.caption || item.fileName}`}
                          >
                            <MediaContent item={item} />
                          </button>
                        ) : item.mediaType === 'video' ? (
                          <FeedVideoPreview
                            item={item}
                            onOpen={() => openMedia(item)}
                            onPlaybackError={reportPlaybackError}
                          />
                        ) : <MediaContent item={item} />}
                      </div>
                      <div className="feed-card-footer">
                        <div className="feed-card-actions">
                          <button
                            className={`like-button ${likedMediaIds.includes(item.id) ? 'is-liked' : ''}`}
                            type="button"
                            aria-label={likedMediaIds.includes(item.id) ? 'Unlike post' : 'Like post'}
                            onClick={() => toggleLike(item.id)}
                          >
                            <Icon icon={FavouriteIcon} size={22} />
                            <span>{likedMediaIds.includes(item.id) ? 'Liked' : 'Like'}</span>
                          </button>
                          <button
                            className="comment-button"
                            type="button"
                            onClick={() => {
                              setCommentMediaId(item.id)
                              setCommentDraft('')
                            }}
                            aria-label={`View comments (${(commentsByMediaId[item.id] || []).length})`}
                          >
                            <Icon icon={Comment01Icon} size={21} />
                            <span>Comments {(commentsByMediaId[item.id] || []).length}</span>
                          </button>
                        </div>
                        <p><strong>{itemProfile.name}</strong> {item.caption}</p>
                        <button className="title-edit-button" type="button" onClick={() => openTitleEditor(item)}>
                          Edit title
                        </button>
                        {item.mediaType !== 'image' && <span className="media-kind">{item.mediaType === 'audio' ? 'Audio' : 'Reel'}</span>}
                      </div>
                        </>
                      )}
                    </article>
                    )
                  })}
                </div>
              ) : (
                <EmptyState
                  title={activeNav === 'Reels' ? 'Your Reels start here' : activeNav === 'Liked' ? 'No liked posts yet' : 'Your gallery is empty'}
                  description={activeNav === 'Reels'
                    ? 'Add a video from your camera roll to see it in this profile’s Reels feed.'
                    : activeNav === 'Liked'
                      ? 'Posts you like from any profile will appear here.'
                      : 'Add photos, videos, or audio to build this profile’s feed. Nothing from other profiles is mixed in.'}
                  onUpload={() => chooseMedia('upload')}
                  uploading={uploading}
                  hideAction={activeNav === 'Liked'}
                  // hideAction={activeNav === 'Liked'}
                />
              )}
            </section>
          )}

          <p className="local-storage-note">Only selected media references are shown here. Originals remain in their existing locations.</p>
          </div>

          <aside className="right-sidebar" aria-label="Profile shortcuts">
            <div className="right-profile">
              <ProfileAvatar profile={activeProfile || DEFAULT_PROFILE} imageUrl={avatarUrl} className="right-profile-avatar" />
              <div className="right-profile-copy">
                <strong>{activeProfile?.name}</strong>
                <span>Your profile</span>
              </div>
              <button type="button" onClick={() => setActiveNav('Profile')}>Profile</button>
            </div>
            <div className="right-rail-heading">
              <strong>Your profiles</strong>
              <button type="button" onClick={() => setProfileDialogOpen(true)}>See all</button>
            </div>
            <div className="profile-shortcuts">
              {profiles.filter((profile) => profile.id !== activeProfileId).map((profile) => (
                <div className="profile-shortcut" key={profile.id}>
                  <ProfileAvatar
                    profile={profile}
                    imageUrl={media.find((item) => item.id === profile.avatarId)?.uri}
                  />
                  <div className="right-profile-copy">
                    <strong>{profile.name}</strong>
                    <span>Profile</span>
                  </div>
                  <button type="button" onClick={() => setActiveProfileId(profile.id)}>Switch</button>
                </div>
              ))}
              <button className="create-profile-link" type="button" onClick={() => setProfileDialogOpen(true)}>
                <Icon icon={Add01Icon} size={17} />
                <span>Create another profile</span>
              </button>
            </div>
            <p className="right-rail-footer">Your profiles and media references are stored on this device.</p>
          </aside>
          </div>
        </section>

        <nav className="mobile-nav" aria-label="Mobile navigation">
          <button type="button" aria-label="Home" onClick={() => setActiveNav('Home')}><Icon icon={Home01Icon} /></button>
          <button type="button" aria-label="Liked" onClick={() => setActiveNav('Liked')}><Icon icon={FavouriteIcon} /></button>
          <button type="button" aria-label="Add media" onClick={() => chooseMedia('upload')}><Icon icon={Add01Icon} /></button>
          <button type="button" aria-label="Reels" onClick={() => handleNavigation('Reels')}><Icon icon={Video01Icon} /></button>
          <button
            type="button"
            aria-label="Profile"
            onClick={() => setActiveNav('Profile')}
            onDoubleClick={switchToNextProfile}
            title="Double-click to switch profiles"
          >
            <ProfileAvatar profile={activeProfile || DEFAULT_PROFILE} imageUrl={avatarUrl} />
          </button>
        </nav>
      </main>

      {profileNameDialogOpen && activeProfile && (
        <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setProfileNameDialogOpen(false)
        }}>
          <form className="profile-dialog" role="dialog" aria-modal="true" aria-labelledby="edit-profile-name-title" onSubmit={saveProfileName}>
            <button className="dialog-close" type="button" onClick={() => setProfileNameDialogOpen(false)} aria-label="Close dialog">×</button>
            <span className="eyebrow">EDIT PROFILE</span>
            <h2 id="edit-profile-name-title">Change profile name</h2>
            <label htmlFor="profile-name">Profile name</label>
            <input
              id="profile-name"
              autoFocus
              maxLength={32}
              value={profileNameDraft}
              onChange={(event) => setProfileNameDraft(event.target.value)}
              required
            />
            <div className="delete-profile-actions">
              <button className="quiet-button" type="button" onClick={() => setProfileNameDialogOpen(false)}>Cancel</button>
              <button className="primary-button" type="submit" disabled={!profileNameDraft.trim()}>Save name</button>
            </div>
          </form>
        </div>
      )}

      {profileDialogOpen && (
        <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setProfileDialogOpen(false)
        }}>
          <form className="profile-dialog" role="dialog" aria-modal="true" aria-labelledby="create-profile-title" onSubmit={createProfile}>
            <button className="dialog-close" type="button" onClick={() => setProfileDialogOpen(false)} aria-label="Close dialog">×</button>
            <span className="eyebrow">NEW PROFILE</span>
            <h2 id="create-profile-title">Create a profile</h2>
            <p>Each profile has its own photo, posts, stories, and Reels.</p>
            <label htmlFor="new-profile-name">Profile name</label>
            <input
              id="new-profile-name"
              autoFocus
              maxLength={32}
              value={newProfileName}
              onChange={(event) => setNewProfileName(event.target.value)}
              placeholder="e.g. Weekend trips"
              required
            />
            <button className="primary-button dialog-submit" type="submit" disabled={!newProfileName.trim()}>Create profile</button>
          </form>
        </div>
      )}

      {collectionDialogOpen && activeProfile && (
        <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setCollectionDialogOpen(false)
        }}>
          <form className="profile-dialog" role="dialog" aria-modal="true" aria-labelledby="create-collection-title" onSubmit={createCollection}>
            <button className="dialog-close" type="button" onClick={() => setCollectionDialogOpen(false)} aria-label="Close dialog">×</button>
            <span className="eyebrow">PROFILE COLLECTION</span>
            <h2 id="create-collection-title">Create a folder</h2>
            <p>Folders organize posts saved to {activeProfile.name}.</p>
            <label htmlFor="collection-name">Folder name</label>
            <input
              id="collection-name"
              autoFocus
              maxLength={40}
              value={collectionName}
              onChange={(event) => setCollectionName(event.target.value)}
              placeholder="e.g. Favorites"
              required
            />
            <div className="delete-profile-actions">
              <button className="quiet-button" type="button" onClick={() => setCollectionDialogOpen(false)}>Cancel</button>
              <button className="primary-button" type="submit" disabled={!collectionName.trim()}>Create folder</button>
            </div>
          </form>
        </div>
      )}

      {collectionPickerOpen && selectedCollection && (
        <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setCollectionPickerOpen(false)
        }}>
          <section className="collection-picker" role="dialog" aria-modal="true" aria-labelledby="collection-picker-title">
            <header className="collection-picker-header">
              <h2 id="collection-picker-title">Add posts to {selectedCollection.name}</h2>
              <button type="button" onClick={() => setCollectionPickerOpen(false)} aria-label="Close post picker">×</button>
            </header>
            {profileMedia.length ? (
              <div className="collection-picker-list">
                {profileMedia.map((item) => {
                  const isIncluded = selectedCollection.mediaIds.includes(item.id)
                  return (
                    <label className="collection-picker-option" key={item.id}>
                      <input
                        type="checkbox"
                        checked={isIncluded}
                        onChange={() => toggleSelectedCollectionMedia(item.id)}
                      />
                      <span className="collection-picker-thumbnail"><MediaContent item={item} compact /></span>
                      <span className="collection-picker-title">{item.caption || item.fileName}</span>
                    </label>
                  )
                })}
              </div>
            ) : (
              <p className="collection-picker-empty">Add media to this profile before adding it to a folder.</p>
            )}
            <footer className="collection-picker-footer">
              <span>{selectedCollection.mediaIds.length} selected</span>
              <button className="quiet-button" type="button" onClick={() => setCollectionPickerOpen(false)}>Done</button>
            </footer>
          </section>
        </div>
      )}

      {profileDeleteDialogOpen && activeProfile && (
        <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !profileDeleting) setProfileDeleteDialogOpen(false)
        }}>
          <section className="profile-dialog" role="dialog" aria-modal="true" aria-labelledby="delete-profile-title">
            <button
              className="dialog-close"
              type="button"
              onClick={() => setProfileDeleteDialogOpen(false)}
              aria-label="Close dialog"
              disabled={profileDeleting}
            >
              ×
            </button>
            <span className="eyebrow">DELETE PROFILE</span>
            <h2 id="delete-profile-title">Delete {activeProfile.name}?</h2>
            <p>This permanently removes this profile, its posts, videos, profile photo, likes, and comments from this device.</p>
            <div className="delete-profile-actions">
              <button
                className="quiet-button"
                type="button"
                onClick={() => setProfileDeleteDialogOpen(false)}
                disabled={profileDeleting}
              >
                Cancel
              </button>
              <button
                className="primary-button"
                type="button"
                onClick={deleteActiveProfile}
                disabled={profileDeleting || uploading || profiles.length <= 1}
              >
                {profileDeleting ? 'Deleting…' : 'Delete profile'}
              </button>
            </div>
          </section>
        </div>
      )}

      {storyProfile && (
        <div className="dialog-backdrop story-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setStoryProfileId('')
        }}>
          <section className="story-dialog" role="dialog" aria-modal="true" aria-label={`${storyProfile.name} highlights`}>
            <button className="dialog-close story-close" type="button" onClick={() => setStoryProfileId('')} aria-label="Close highlights">×</button>
            <header className="story-dialog-header">
              <ProfileAvatar
                profile={storyProfile}
                imageUrl={media.find((item) => item.id === storyProfile.avatarId)?.uri}
              />
              <strong>{storyProfile.name}</strong>
              <span>{storyMedia.length} highlights</span>
            </header>
            {currentStory ? (
              <>
                <div className="story-media">
                  <MediaContent item={currentStory} />
                </div>
                <div className="story-dialog-footer">
                  <span>{storyItemIndex + 1} / {storyMedia.length}</span>
                  <div>
                    <button type="button" disabled={storyItemIndex === 0} onClick={() => setStoryItemIndex((index) => index - 1)}>Previous</button>
                    <button type="button" disabled={storyItemIndex === storyMedia.length - 1} onClick={() => setStoryItemIndex((index) => index + 1)}>Next</button>
                  </div>
                </div>
              </>
            ) : (
              <div className="story-empty">
                <Icon icon={Image01Icon} size={34} />
                <p>No highlights in this profile yet.</p>
                {storyProfile.id === activeProfileId && (
                  <button className="primary-button" type="button" onClick={() => {
                    setStoryProfileId('')
                    chooseMedia('upload')
                  }}>Add media</button>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {editingTitleMedia && (
        <div className="dialog-backdrop title-editor-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setEditingTitleMediaId('')
        }}>
          <form className="profile-dialog" role="dialog" aria-modal="true" aria-labelledby="edit-title-heading" onSubmit={saveMediaTitle}>
            <button className="dialog-close" type="button" onClick={() => setEditingTitleMediaId('')} aria-label="Close dialog">×</button>
            <span className="eyebrow">EDIT POST</span>
            <h2 id="edit-title-heading">
              Edit {editingTitleMedia.mediaType === 'image' ? 'photo' : 'reel'} title
            </h2>
            <label htmlFor="media-title">Title</label>
            <input
              id="media-title"
              autoFocus
              maxLength={120}
              value={titleDraft}
              onChange={(event) => setTitleDraft(event.target.value)}
            />
            <button className="primary-button dialog-submit" type="submit">Save title</button>
          </form>
        </div>
      )}

      {commentsMedia && (
        <div className="comments-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setCommentMediaId('')
        }}>
          <section className="comments-sheet" role="dialog" aria-modal="true" aria-labelledby="comments-heading">
            <header className="comments-header">
              <h2 id="comments-heading">Comments</h2>
              <button type="button" onClick={() => setCommentMediaId('')} aria-label="Close comments">×</button>
            </header>
            <div className="comments-list" aria-live="polite">
              {(commentsByMediaId[commentsMedia.id] || []).length ? (
                commentsByMediaId[commentsMedia.id].map((comment) => (
                  <article className="comment-entry" key={comment.id}>
                    <strong>{comment.profileName}</strong>
                    <p>{comment.text}</p>
                  </article>
                ))
              ) : (
                <p className="comments-empty">No comments yet.</p>
              )}
            </div>
            <form className="comment-compose" onSubmit={submitComment}>
              <ProfileAvatar profile={activeProfile || DEFAULT_PROFILE} imageUrl={avatarUrl} />
              <label className="visually-hidden" htmlFor="comment-draft">Write a comment</label>
              <input
                id="comment-draft"
                maxLength={500}
                value={commentDraft}
                onChange={(event) => setCommentDraft(event.target.value)}
                placeholder="Add a comment..."
              />
              <button type="submit" disabled={!commentDraft.trim()}>Post</button>
            </form>
          </section>
        </div>
      )}

      {viewingImage && (
        <div className="image-viewer-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setViewingImageId('')
        }}>
          <button className="image-viewer-close" type="button" onClick={() => setViewingImageId('')} aria-label="Close image">×</button>
          {viewingImage.available === false
            ? <span className="media-unavailable" role="status">Original media is unavailable</span>
            : (
              <img
                className="image-viewer-image"
                src={Capacitor.convertFileSrc(viewingImage.uri)}
                alt={viewingImage.caption || viewingImage.fileName}
                onError={() => {
                  setStorageError('This original photo is unavailable. It may have been moved or access revoked.')
                  setViewingImageId('')
                }}
              />
            )}
          <div className="image-viewer-footer">
            <p className="image-viewer-title">{viewingImage.caption || viewingImage.fileName}</p>
            <div className="image-viewer-actions">
              <button type="button" onClick={() => openTitleEditor(viewingImage)}>Edit title</button>
              <button type="button" onClick={() => requestMediaDeletion(viewingImage)}>Delete image</button>
            </div>
          </div>
        </div>
      )}

      {mediaDeleteTarget && (
        <div className="dialog-backdrop media-delete-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !mediaDeleting) setMediaDeleteTargetId('')
        }}>
          <section className="profile-dialog" role="dialog" aria-modal="true" aria-labelledby="delete-media-title">
            <button
              className="dialog-close"
              type="button"
              onClick={() => setMediaDeleteTargetId('')}
              aria-label="Close dialog"
              disabled={mediaDeleting}
            >
              ×
            </button>
            <span className="eyebrow">DELETE MEDIA</span>
            <h2 id="delete-media-title">
              Delete {mediaDeleteTarget.mediaType === 'image' ? 'image' : mediaDeleteTarget.mediaType === 'video' ? 'reel' : 'audio'}?
            </h2>
            <p>
              This permanently deletes “{mediaDeleteTarget.caption || mediaDeleteTarget.fileName}” and removes its likes, comments, and collection links from this device.
            </p>
            <div className="delete-profile-actions">
              <button
                className="quiet-button"
                type="button"
                onClick={() => setMediaDeleteTargetId('')}
                disabled={mediaDeleting}
              >
                Cancel
              </button>
              <button
                className="primary-button"
                type="button"
                onClick={confirmMediaDeletion}
                disabled={mediaDeleting}
              >
                {mediaDeleting ? 'Deleting…' : 'Delete media'}
              </button>
            </div>
          </section>
        </div>
      )}

      {notice && <div className="notice" role="status">{notice}</div>}
    </div>
  )
}

function EmptyState({ title, description, onUpload, uploading, hideAction = false }) {
  return (
    <div className="empty-state">
      <span className="empty-icon"><Icon icon={Image01Icon} size={30} /></span>
      <h2>{title}</h2>
      <p>{description}</p>
      {!hideAction && (
        <button className="primary-button" type="button" onClick={onUpload} disabled={uploading}>
          <Icon icon={Camera01Icon} size={18} />
          <span>{uploading ? 'Adding media…' : 'Choose from device'}</span>
        </button>
      )}
    </div>
  )
}

export default App
