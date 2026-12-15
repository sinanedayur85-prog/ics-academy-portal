'use client'

import type React from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft,
  BarChart3,
  Check,
  Crown,
  Download,
  Forward,
  MapPin,
  MoreVertical,
  Navigation,
  Plus,
  RotateCcw,
  Search,
  Send,
  SmilePlus,
  Star,
  Trash2,
  User,
  Users,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { ACADEMY_CLASSES } from '@/components/dashboard/data'
import { ThemeSelect } from '@/components/ui/theme-select'
import { cn } from '@/lib/utils'
import { BACK_PRIORITY, useBackHandler } from '@/lib/app-back-navigation'
import {
  formatMessengerDisplayName,
  formatReceiptTimestamp,
  formatVoiceDuration,
  resolveActorDirectoryProfile,
} from '@/components/dashboard/messenger/helpers'
import type {
  ChatContactMeta,
  ChatCustomList,
  ChatLocationMeta,
  ChatMessage,
  ChatRoomDescriptor,
  ChatRoomMeta,
  LightboxImageState,
  ProfilePhotoViewerState,
} from '@/components/dashboard/messenger/types'

export function DeleteMessageDialog({
  messages,
  actorId,
  isStaff,
  onClose,
  onDeleteForEveryone,
  onDeleteForMe,
}: {
  messages: ChatMessage[]
  actorId: string
  isStaff: boolean
  onClose: () => void
  onDeleteForEveryone: (ids: string[]) => void
  onDeleteForMe: (ids: string[]) => void
}) {
  if (messages.length === 0) return null

  const canDeleteForEveryone =
    messages.some((m) => !m.isDeleted) &&
    messages.filter((m) => !m.isDeleted).every((m) => m.senderId === actorId || isStaff)

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[320px] overflow-hidden rounded-3xl bg-card p-5 shadow-2xl dark:bg-[#0B1014]"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-sm font-bold text-foreground">
          {messages.length === 1 ? 'Delete message?' : `Delete ${messages.length} messages?`}
        </h3>
        <p className="mt-1.5 text-xs text-muted-foreground">
          {messages.every((m) => m.isDeleted)
            ? 'Remove deleted messages from your chat screen.'
            : 'You can delete selected messages for everyone in this chat or only for yourself.'}
        </p>

        <div className="mt-5 flex flex-col gap-1.5">
          {canDeleteForEveryone && (
            <button
              type="button"
              onClick={() =>
                onDeleteForEveryone(messages.filter((m) => !m.isDeleted).map((m) => m.id))
              }
              className="w-full rounded-full bg-red-500/12 px-4 py-2.5 text-center text-xs font-bold text-red-500 transition-colors hover:bg-red-500/20"
            >
              Delete for everyone
            </button>
          )}

          <button
            type="button"
            onClick={() => onDeleteForMe(messages.map((m) => m.id))}
            className="w-full rounded-full bg-muted/70 px-4 py-2.5 text-center text-xs font-semibold text-red-500 transition-colors hover:bg-red-500/15 dark:bg-[#141A1F] dark:hover:bg-red-500/15"
          >
            Delete for me
          </button>

          <button
            type="button"
            onClick={onClose}
            className="w-full rounded-full px-4 py-2.5 text-center text-xs font-semibold text-[#0077CC] transition-colors hover:bg-[#0095F6]/12 dark:text-[#0095F6]"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}

export function ForwardToModal({
  forwardMessageIds,
  forwardTargetRoomIds,
  forwardSearchQuery,
  forwardBatchFilter,
  actorId,
  actorClassName,
  isStaff,
  allForwardRooms,
  roomsMeta,
  onClose,
  onSearchChange,
  onBatchFilterChange,
  onToggleTargetRoom,
  onConfirmForward,
}: {
  forwardMessageIds: string[]
  forwardTargetRoomIds: string[]
  forwardSearchQuery: string
  forwardBatchFilter: string
  actorId: string
  actorClassName: string
  isStaff: boolean
  allForwardRooms: ChatRoomDescriptor[]
  roomsMeta: Record<string, ChatRoomMeta>
  onClose: () => void
  onSearchChange: (q: string) => void
  onBatchFilterChange: (batch: string) => void
  onToggleTargetRoom: (roomId: string) => void
  onConfirmForward: () => void
}) {
  if (forwardMessageIds.length === 0) return null

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[86vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl bg-card shadow-2xl dark:bg-[#0B1014]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 pb-3 pt-5">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-full bg-[#0095F6]/15 text-[#0077CC] dark:text-[#0095F6]">
              <Forward className="size-4.5" aria-hidden="true" />
            </span>
            <div>
              <h3 className="font-poppins text-base font-bold text-foreground">Forward to...</h3>
              <p className="text-xs text-muted-foreground">
                {forwardMessageIds.length === 1
                  ? 'Forwarding 1 message'
                  : `Forwarding ${forwardMessageIds.length} messages`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close forward dialog"
            className="flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground dark:hover:bg-[#1C2329]"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-col gap-2.5 px-4 pb-3">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              type="search"
              value={forwardSearchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search groups, Usthads, or students..."
              className="h-10 w-full rounded-full border-0 bg-muted pl-9 pr-4 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none dark:bg-[#141A1F]"
            />
          </div>

          <div className="flex items-center justify-between gap-2.5">
            <span className="text-[11px] font-medium text-muted-foreground">Filter students:</span>
            <ThemeSelect
              value={forwardBatchFilter}
              onChange={(e) => onBatchFilterChange(e.target.value)}
              className="h-8 flex-1 rounded-full border-0 bg-muted px-3 text-[11px] font-semibold dark:bg-[#141A1F]"
            >
              <option value="ALL">All Classes &amp; Chats</option>
              <option value={actorClassName}>My Class ({actorClassName})</option>
              {ACADEMY_CLASSES.map((c) => (
                <option key={c.id} value={c.className}>
                  Class {c.className}
                </option>
              ))}
            </ThemeSelect>
          </div>
        </div>

        <div className="flex-1 space-y-1.5 overflow-y-auto px-3 pb-3">
          {allForwardRooms
            .filter((r) => {
              const meta = roomsMeta[r.roomId]
              const isTargetAdmin = isStaff || Boolean(meta?.adminActorIds?.includes(actorId))
              if (meta?.onlyAdminsCanPost && !isTargetAdmin) return false
              const fq = forwardSearchQuery.trim().toLowerCase()
              if (fq) {
                return (
                  r.title.toLowerCase().includes(fq) ||
                  (r.searchName || '').toLowerCase().includes(fq) ||
                  r.subtitle.toLowerCase().includes(fq) ||
                  (r.batchName || '').toLowerCase().includes(fq)
                )
              }
              if (r.type === 'direct_student' && forwardBatchFilter !== 'ALL') {
                return r.batchName === forwardBatchFilter
              }
              return true
            })
            .map((room) => {
              const checked = forwardTargetRoomIds.includes(room.roomId)
              return (
                <button
                  key={room.roomId}
                  type="button"
                  onClick={() => onToggleTargetRoom(room.roomId)}
                  className={cn(
                    'flex w-full items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 text-left transition-colors',
                    checked
                      ? 'bg-[#0095F6]/15'
                      : 'hover:bg-muted/70 dark:hover:bg-[#141A1F]',
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {room.avatarUrl ? (
                      <img
                        src={room.avatarUrl}
                        alt={room.title}
                        className="size-9 shrink-0 rounded-full object-cover object-top"
                      />
                    ) : (
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted font-poppins text-xs font-bold text-foreground dark:bg-[#141A1F] dark:text-zinc-200">
                        {room.type === 'batch_group' ? (
                          <Users className="size-4" aria-hidden="true" />
                        ) : room.type === 'staff_group' ? (
                          <Crown className="size-4" aria-hidden="true" />
                        ) : (
                          room.avatarText
                        )}
                      </span>
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-foreground">{room.title}</p>
                      <p className="truncate text-[10px] text-muted-foreground">{room.subtitle}</p>
                    </div>
                  </div>
                  <span
                    className={cn(
                      'flex size-6 shrink-0 items-center justify-center rounded-full transition-colors',
                      checked ? 'bg-[#0095F6] text-white' : 'bg-muted dark:bg-[#1C2329]',
                    )}
                  >
                    {checked && <Check className="size-3.5 stroke-[3]" aria-hidden="true" />}
                  </span>
                </button>
              )
            })}
        </div>

        <div className="flex items-center justify-between gap-3 bg-muted/40 px-4 py-3.5 dark:bg-black/40">
          <p className="min-w-0 truncate text-xs text-muted-foreground">
            {forwardTargetRoomIds.length === 0
              ? 'Select one or more chats'
              : allForwardRooms
                  .filter((r) => forwardTargetRoomIds.includes(r.roomId))
                  .map((r) => r.title)
                  .join(', ')}
          </p>
          <button
            type="button"
            disabled={forwardTargetRoomIds.length === 0}
            onClick={onConfirmForward}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#0095F6] px-5 py-2 text-xs font-bold text-white shadow-sm transition-all hover:bg-[#0084DC] active:scale-[0.98] disabled:opacity-40"
          >
            <Send className="size-3.5" aria-hidden="true" />
            <span>Forward ({forwardTargetRoomIds.length})</span>
          </button>
        </div>
      </div>
    </div>
  )
}

export function StarredMessagesModal({
  open,
  actorId,
  items,
  onClose,
  onUnstar,
  onJumpToMessage,
}: {
  open: boolean
  actorId: string
  items: Array<{ msg: ChatMessage; roomTitle: string; roomId: string }>
  onClose: () => void
  onUnstar: (msg: ChatMessage, roomId: string) => void
  onJumpToMessage: (roomId: string, messageId: string) => void
}) {
  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[86vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl bg-card shadow-2xl dark:bg-[#0B1014]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 pb-3 pt-5">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-full bg-amber-500/15 text-amber-500">
              <Star className="size-4.5 fill-amber-400" aria-hidden="true" />
            </span>
            <div>
              <h3 className="font-poppins text-base font-bold text-foreground">Starred Messages</h3>
              <p className="text-xs text-muted-foreground">
                {items.length === 0
                  ? 'Tap and hold any message, then press ★ to save it here'
                  : `${items.length} saved ${items.length === 1 ? 'message' : 'messages'}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Starred Messages"
            className="flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground dark:hover:bg-[#1C2329]"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-2.5 overflow-y-auto px-4 pb-5 pt-2">
          {items.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <Star className="size-10 text-muted-foreground/35" aria-hidden="true" />
              <p className="mt-3 text-sm font-semibold text-foreground">No starred messages yet</p>
              <p className="mt-1 max-w-xs text-xs text-muted-foreground">
                Select any message in a group or direct chat and tap the Star icon in the top bar to
                bookmark it for quick reference.
              </p>
            </div>
          ) : (
            items.map(({ msg, roomTitle, roomId }) => (
              <div
                key={`${roomId}:${msg.id}`}
                className="rounded-2xl bg-muted/60 p-3.5 transition-colors hover:bg-muted dark:bg-[#141A1F] dark:hover:bg-[#1C2329]"
              >
                <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px]">
                  <span className="truncate font-bold text-[#0077CC] dark:text-[#0095F6]">
                    {msg.senderId === actorId
                      ? 'You'
                      : formatMessengerDisplayName(msg.senderName, msg.senderRole)}{' '}
                    • {roomTitle}
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="text-[10px] text-muted-foreground">
                      {formatReceiptTimestamp(msg.createdAtMs)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onUnstar(msg, roomId)}
                      title="Remove star"
                      aria-label="Unstar message"
                      className="rounded-full p-1 text-amber-500 hover:bg-amber-500/15"
                    >
                      <Star className="size-3.5 fill-amber-400" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onJumpToMessage(roomId, msg.id)}
                  className="block w-full text-left"
                >
                  {msg.mediaType === 'image' && msg.mediaUrl && (
                    <img
                      src={msg.mediaUrl}
                      alt={msg.mediaName || 'Photo'}
                      className="mb-1.5 max-h-36 rounded-xl object-cover"
                    />
                  )}
                  {msg.mediaType === 'pdf' && (
                    <p className="text-xs font-semibold text-foreground">
                      📄 {msg.mediaName || 'PDF Document'}
                    </p>
                  )}
                  {msg.mediaType === 'voice' && (
                    <p className="text-xs font-semibold text-foreground">
                      🎤 Voice Note ({formatVoiceDuration(msg.mediaDurationSec || 4)})
                    </p>
                  )}
                  {msg.text && (
                    <p className="line-clamp-4 whitespace-pre-wrap break-words text-xs text-foreground">
                      {msg.text}
                    </p>
                  )}
                  <span className="mt-1.5 inline-block text-[10px] font-semibold text-[#0077CC] dark:text-[#0095F6]">
                    Jump to message →
                  </span>
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}

function formatLightboxTimestamp(createdAtMs?: number): string {
  if (!createdAtMs || !Number.isFinite(createdAtMs)) return ''
  try {
    const d = new Date(createdAtMs)
    const day = d.getDate()
    const month = d.toLocaleString('en-US', { month: 'long' })
    const time = d
      .toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      })
      .toLowerCase()
    return `${day} ${month}, ${time}`
  } catch {
    return ''
  }
}

const LIGHTBOX_QUICK_EMOJIS = ['❤️', '😂', '😮', '😢', '🙏', '👍']

export function PhotoLightboxModal({
  lightboxImage,
  isStarred = false,
  myReactions = [],
  canReply = false,
  onClose,
  onDeleteByMessageId,
  onForwardByMessageId,
  onToggleStarByMessageId,
  onReactByMessageId,
  onReplyByMessageId,
}: {
  lightboxImage: LightboxImageState | null
  isStarred?: boolean
  myReactions?: string[]
  canReply?: boolean
  onClose: () => void
  onDeleteByMessageId: (messageId: string) => void
  onForwardByMessageId?: (messageId: string) => void
  onToggleStarByMessageId?: (messageId: string) => void
  onReactByMessageId?: (messageId: string, emoji: string) => void
  onReplyByMessageId?: (messageId: string, replyText: string) => void
}) {
  const [scale, setScale] = useState(1)
  const [tx, setTx] = useState(0)
  const [ty, setTy] = useState(0)
  const [dismissY, setDismissY] = useState(0)
  const [isAnimating, setIsAnimating] = useState(false)
  const [showChrome, setShowChrome] = useState(true)
  const [showMoreMenu, setShowMoreMenu] = useState(false)
  const [showEmojiPicker, setShowEmojiPicker] = useState(false)
  const [captionExpanded, setCaptionExpanded] = useState(false)
  const [replyDraft, setReplyDraft] = useState('')
  const [toastText, setToastText] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)

  const stageRef = useRef<HTMLDivElement | null>(null)
  const imgRef = useRef<HTMLImageElement | null>(null)
  const toastTimerRef = useRef<number | null>(null)
  const singleTapTimerRef = useRef<number | null>(null)
  const animTimerRef = useRef<number | null>(null)

  // Live transform ref so multi-touch frames stay 60fps without stale closures
  const transformRef = useRef({ scale: 1, tx: 0, ty: 0, dismissY: 0 })
  transformRef.current = { scale, tx, ty, dismissY }

  const gestureRef = useRef<{
    mode: 'none' | 'pan' | 'pinch' | 'dismiss'
    startX: number
    startY: number
    startTx: number
    startTy: number
    startScale: number
    pinchStartDist: number
    pinchImgX: number
    pinchImgY: number
    moved: boolean
    hadPinch: boolean
    lastTapTime: number
    lastTapX: number
    lastTapY: number
    startTime: number
    mouseDown: boolean
  }>({
    mode: 'none',
    startX: 0,
    startY: 0,
    startTx: 0,
    startTy: 0,
    startScale: 1,
    pinchStartDist: 0,
    pinchImgX: 0,
    pinchImgY: 0,
    moved: false,
    hadPinch: false,
    lastTapTime: 0,
    lastTapX: 0,
    lastTapY: 0,
    startTime: 0,
    mouseDown: false,
  })

  const showToast = useCallback((msg: string) => {
    setToastText(msg)
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    toastTimerRef.current = window.setTimeout(() => setToastText(null), 2200)
  }, [])

  const triggerSmoothTransition = useCallback(() => {
    setIsAnimating(true)
    if (animTimerRef.current) window.clearTimeout(animTimerRef.current)
    animTimerRef.current = window.setTimeout(() => setIsAnimating(false), 220)
  }, [])

  const clampPan = useCallback((nextScale: number, rawTx: number, rawTy: number) => {
    if (nextScale <= 1.01) return { x: 0, y: 0 }
    const stage = stageRef.current
    const img = imgRef.current
    if (!stage) return { x: rawTx, y: rawTy }
    const stageRect = stage.getBoundingClientRect()
    const baseW = img && img.offsetWidth > 0 ? img.offsetWidth : stageRect.width
    const baseH = img && img.offsetHeight > 0 ? img.offsetHeight : stageRect.height * 0.7
    const maxX = Math.max(0, (baseW * nextScale - stageRect.width) / 2 + 24)
    const maxY = Math.max(0, (baseH * nextScale - stageRect.height) / 2 + 24)
    return {
      x: Math.max(-maxX, Math.min(maxX, rawTx)),
      y: Math.max(-maxY, Math.min(maxY, rawTy)),
    }
  }, [])

  const applyZoom = useCallback(
    (targetScale: number, focalClientX?: number, focalClientY?: number, animate = true) => {
      const clampedScale = Math.max(1, Math.min(5, targetScale))
      if (animate) triggerSmoothTransition()
      if (clampedScale <= 1.01) {
        setScale(1)
        setTx(0)
        setTy(0)
        setDismissY(0)
        return
      }
      const stage = stageRef.current
      const cur = transformRef.current
      if (stage && focalClientX !== undefined && focalClientY !== undefined) {
        const rect = stage.getBoundingClientRect()
        const relX = focalClientX - (rect.left + rect.width / 2)
        const relY = focalClientY - (rect.top + rect.height / 2)
        const imgX = (relX - cur.tx) / cur.scale
        const imgY = (relY - cur.ty) / cur.scale
        const clamped = clampPan(
          clampedScale,
          relX - imgX * clampedScale,
          relY - imgY * clampedScale,
        )
        setScale(clampedScale)
        setTx(clamped.x)
        setTy(clamped.y)
      } else {
        const ratio = clampedScale / cur.scale
        const clamped = clampPan(clampedScale, cur.tx * ratio, cur.ty * ratio)
        setScale(clampedScale)
        setTx(clamped.x)
        setTy(clamped.y)
      }
    },
    [clampPan, triggerSmoothTransition],
  )

  // Reset zoom & overlays whenever a new photo opens
  useEffect(() => {
    if (!lightboxImage) return
    setScale(1)
    setTx(0)
    setTy(0)
    setDismissY(0)
    setIsAnimating(false)
    setShowChrome(true)
    setShowMoreMenu(false)
    setShowEmojiPicker(false)
    setCaptionExpanded(false)
    setReplyDraft('')
    setToastText(null)
  }, [lightboxImage?.url, lightboxImage?.messageId])

  // Lock background scroll & support keyboard shortcuts
  useEffect(() => {
    if (!lightboxImage || typeof document === 'undefined') return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const handleKeyDown = (event: KeyboardEvent) => {
      const tag = (event.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') {
        if (event.key === 'Escape') {
          ;(event.target as HTMLElement).blur()
        }
        return
      }
      if (event.key === 'Escape') {
        if (showMoreMenu) {
          setShowMoreMenu(false)
          return
        }
        if (transformRef.current.scale > 1.05) {
          applyZoom(1)
          return
        }
        onClose()
      } else if (event.key === '+' || event.key === '=') {
        event.preventDefault()
        applyZoom(transformRef.current.scale + 0.65)
      } else if (event.key === '-') {
        event.preventDefault()
        applyZoom(transformRef.current.scale - 0.65)
      } else if (event.key === '0') {
        event.preventDefault()
        applyZoom(1)
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = prevOverflow
      document.removeEventListener('keydown', handleKeyDown)
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
      if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current)
      if (animTimerRef.current) window.clearTimeout(animTimerRef.current)
    }
  }, [lightboxImage, showMoreMenu, applyZoom, onClose])

  // Close full-screen photo lightbox (or reset zoom first) on Back press
  useBackHandler(BACK_PRIORITY.LIGHTBOX, Boolean(lightboxImage), () => {
    if (transformRef.current.scale > 1.08) {
      applyZoom(1)
      return true
    }
    onClose()
    return true
  })

  // Native non-passive wheel listener for smooth desktop zoom
  useEffect(() => {
    const stage = stageRef.current
    if (!lightboxImage || !stage) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const factor = event.deltaY < 0 ? 1.18 : 0.85
      const next = transformRef.current.scale * factor
      applyZoom(next < 1.04 ? 1 : next, event.clientX, event.clientY, false)
    }
    stage.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      stage.removeEventListener('wheel', onWheel)
    }
  }, [lightboxImage, applyZoom])

  const handleDownloadPhoto = useCallback(async () => {
    if (!lightboxImage || isSaving) return
    setIsSaving(true)
    setShowMoreMenu(false)
    const rawName = (lightboxImage.name || 'Campus_Photo.jpg').replace(/[^\w.-]+/g, '_')
    const hasExt = /\.(jpe?g|png|webp|gif)$/i.test(rawName)
    const safeFileName = hasExt ? rawName : `${rawName}.jpg`

    try {
      const nativeBridge =
        typeof window !== 'undefined' ? window.ICSNativeBridge : undefined

      if (typeof nativeBridge?.saveAndOpenFile === 'function') {
        let dataUrl = lightboxImage.url
        if (!dataUrl.startsWith('data:')) {
          const resp = await fetch(dataUrl)
          const blob = await resp.blob()
          dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader()
            reader.onloadend = () => resolve(String(reader.result || ''))
            reader.onerror = () => reject(new Error('read_failed'))
            reader.readAsDataURL(blob)
          })
        }
        const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/)
        if (match) {
          nativeBridge.saveAndOpenFile(match[2], safeFileName, match[1] || 'image/jpeg', 'download')
          showToast('Photo saved to device')
          return
        }
      }

      // Standard web / PWA download (fetches blob for remote URLs so download always triggers)
      let href = lightboxImage.url
      let revokeAfter = false
      if (!href.startsWith('data:') && !href.startsWith('blob:')) {
        try {
          const resp = await fetch(href)
          const blob = await resp.blob()
          href = URL.createObjectURL(blob)
          revokeAfter = true
        } catch {
          // Fall back directly to URL if CORS disallows fetch
        }
      }

      const link = document.createElement('a')
      link.href = href
      link.download = safeFileName
      link.rel = 'noopener'
      document.body.appendChild(link)
      link.click()
      link.remove()
      if (revokeAfter) {
        window.setTimeout(() => URL.revokeObjectURL(href), 2000)
      }
      showToast('Photo downloaded')
    } catch {
      showToast('Could not download photo')
    } finally {
      setIsSaving(false)
    }
  }, [lightboxImage, isSaving, showToast])

  if (!lightboxImage || typeof document === 'undefined') return null

  const beginPinchFromTouches = (t1: React.Touch, t2: React.Touch) => {
    const stage = stageRef.current
    if (!stage) return
    const rect = stage.getBoundingClientRect()
    const midX = (t1.clientX + t2.clientX) / 2 - (rect.left + rect.width / 2)
    const midY = (t1.clientY + t2.clientY) / 2 - (rect.top + rect.height / 2)
    const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY)
    const cur = transformRef.current
    const g = gestureRef.current
    g.mode = 'pinch'
    g.hadPinch = true
    g.moved = true
    g.pinchStartDist = Math.max(dist, 10)
    g.startScale = cur.scale
    g.pinchImgX = (midX - cur.tx) / cur.scale
    g.pinchImgY = (midY - cur.ty) / cur.scale
    setIsAnimating(false)
    setDismissY(0)
  }

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const g = gestureRef.current
    if (e.touches.length >= 2) {
      if (singleTapTimerRef.current) {
        window.clearTimeout(singleTapTimerRef.current)
        singleTapTimerRef.current = null
      }
      beginPinchFromTouches(e.touches[0], e.touches[1])
      return
    }
    if (e.touches.length === 1) {
      const t = e.touches[0]
      const cur = transformRef.current
      g.mode = cur.scale > 1.02 ? 'pan' : 'dismiss'
      g.startX = t.clientX
      g.startY = t.clientY
      g.startTx = cur.tx
      g.startTy = cur.ty
      g.startScale = cur.scale
      g.moved = false
      g.hadPinch = false
      g.startTime = Date.now()
      setIsAnimating(false)
    }
  }

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const g = gestureRef.current
    if (e.touches.length >= 2) {
      const stage = stageRef.current
      if (!stage) return
      if (g.mode !== 'pinch') {
        beginPinchFromTouches(e.touches[0], e.touches[1])
        return
      }
      const t1 = e.touches[0]
      const t2 = e.touches[1]
      const rect = stage.getBoundingClientRect()
      const midX = (t1.clientX + t2.clientX) / 2 - (rect.left + rect.width / 2)
      const midY = (t1.clientY + t2.clientY) / 2 - (rect.top + rect.height / 2)
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY)
      const rawScale = g.startScale * (dist / g.pinchStartDist)
      const nextScale = Math.max(0.85, Math.min(5, rawScale))
      const rawTx = midX - g.pinchImgX * nextScale
      const rawTy = midY - g.pinchImgY * nextScale
      const clamped =
        nextScale >= 1 ? clampPan(nextScale, rawTx, rawTy) : { x: rawTx * 0.35, y: rawTy * 0.35 }
      setScale(nextScale)
      setTx(clamped.x)
      setTy(clamped.y)
      return
    }

    if (e.touches.length === 1) {
      const t = e.touches[0]
      const dx = t.clientX - g.startX
      const dy = t.clientY - g.startY
      if (Math.hypot(dx, dy) > 8) {
        g.moved = true
      }
      if (g.mode === 'pan') {
        const clamped = clampPan(transformRef.current.scale, g.startTx + dx, g.startTy + dy)
        setTx(clamped.x)
        setTy(clamped.y)
      } else if (g.mode === 'dismiss') {
        if (dy > 10 && Math.abs(dy) > Math.abs(dx) * 1.1) {
          setDismissY(dy)
        } else if (dy <= 0 && transformRef.current.dismissY !== 0) {
          setDismissY(0)
        }
      }
    }
  }

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const g = gestureRef.current
    // Transition seamlessly from 2-finger pinch to 1-finger pan when 1 finger stays down
    if (e.touches.length === 1) {
      const t = e.touches[0]
      const cur = transformRef.current
      g.mode = cur.scale > 1.02 ? 'pan' : 'none'
      g.startX = t.clientX
      g.startY = t.clientY
      g.startTx = cur.tx
      g.startTy = cur.ty
      return
    }

    if (e.touches.length === 0) {
      const cur = transformRef.current
      if (g.mode === 'dismiss' && cur.dismissY > 0) {
        const elapsed = Math.max(1, Date.now() - g.startTime)
        const velocity = cur.dismissY / elapsed
        if (cur.dismissY > 105 || (cur.dismissY > 55 && velocity > 0.45)) {
          onClose()
          return
        }
        triggerSmoothTransition()
        setDismissY(0)
        g.mode = 'none'
        return
      }

      if (cur.scale <= 1.06) {
        if (cur.scale !== 1 || cur.tx !== 0 || cur.ty !== 0) {
          triggerSmoothTransition()
          setScale(1)
          setTx(0)
          setTy(0)
        }
      } else {
        const clamped = clampPan(cur.scale, cur.tx, cur.ty)
        if (clamped.x !== cur.tx || clamped.y !== cur.ty) {
          triggerSmoothTransition()
          setTx(clamped.x)
          setTy(clamped.y)
        }
      }

      // Single-tap vs double-tap detection
      if (!g.moved && !g.hadPinch && e.changedTouches.length > 0) {
        const touch = e.changedTouches[0]
        const now = Date.now()
        const isDoubleTap =
          now - g.lastTapTime < 280 &&
          Math.hypot(touch.clientX - g.lastTapX, touch.clientY - g.lastTapY) < 48

        if (isDoubleTap) {
          if (singleTapTimerRef.current) {
            window.clearTimeout(singleTapTimerRef.current)
            singleTapTimerRef.current = null
          }
          g.lastTapTime = 0
          if (cur.scale > 1.15) {
            applyZoom(1)
          } else {
            applyZoom(2.6, touch.clientX, touch.clientY, true)
          }
        } else {
          g.lastTapTime = now
          g.lastTapX = touch.clientX
          g.lastTapY = touch.clientY
          if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current)
          singleTapTimerRef.current = window.setTimeout(() => {
            setShowMoreMenu(false)
            setShowEmojiPicker(false)
            setShowChrome((prev) => !prev)
            singleTapTimerRef.current = null
          }, 250)
        }
      }

      g.mode = 'none'
      g.hadPinch = false
    }
  }

  // Desktop mouse drag-to-pan + double-click zoom + single-click chrome toggle
  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    const g = gestureRef.current
    const cur = transformRef.current
    g.mouseDown = true
    g.startX = e.clientX
    g.startY = e.clientY
    g.startTx = cur.tx
    g.startTy = cur.ty
    g.moved = false
    if (cur.scale > 1.02) {
      g.mode = 'pan'
      setIsAnimating(false)
    }
  }

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const g = gestureRef.current
    if (!g.mouseDown) return
    const dx = e.clientX - g.startX
    const dy = e.clientY - g.startY
    if (Math.hypot(dx, dy) > 6) {
      g.moved = true
    }
    if (g.mode === 'pan') {
      const clamped = clampPan(transformRef.current.scale, g.startTx + dx, g.startTy + dy)
      setTx(clamped.x)
      setTy(clamped.y)
    }
  }

  const handleMouseUp = (e: React.MouseEvent<HTMLDivElement>) => {
    const g = gestureRef.current
    if (!g.mouseDown) return
    g.mouseDown = false
    const wasMoved = g.moved
    g.mode = 'none'
    if (wasMoved) return

    const now = Date.now()
    const isDoubleClick =
      now - g.lastTapTime < 280 && Math.hypot(e.clientX - g.lastTapX, e.clientY - g.lastTapY) < 30
    if (isDoubleClick) {
      if (singleTapTimerRef.current) {
        window.clearTimeout(singleTapTimerRef.current)
        singleTapTimerRef.current = null
      }
      g.lastTapTime = 0
      if (transformRef.current.scale > 1.15) {
        applyZoom(1)
      } else {
        applyZoom(2.6, e.clientX, e.clientY, true)
      }
    } else {
      g.lastTapTime = now
      g.lastTapX = e.clientX
      g.lastTapY = e.clientY
      if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current)
      singleTapTimerRef.current = window.setTimeout(() => {
        setShowMoreMenu(false)
        setShowEmojiPicker(false)
        setShowChrome((prev) => !prev)
        singleTapTimerRef.current = null
      }, 240)
    }
  }

  const senderTitle =
    lightboxImage.senderName || (lightboxImage.isMine ? 'You' : lightboxImage.name || 'Photo')
  const timestampLabel = formatLightboxTimestamp(lightboxImage.createdAtMs)
  const captionText = (lightboxImage.caption || '').trim()
  const isLongCaption = captionText.length > 78 || captionText.includes('\n')
  const isZoomed = scale > 1.06
  const bgOpacity = dismissY > 0 ? Math.max(0.25, 1 - dismissY / 360) : 1
  const dismissScale = dismissY > 0 ? Math.max(0.84, 1 - dismissY / 950) : 1
  const effectiveScale = dismissY > 0 ? dismissScale : scale
  const effectiveTx = dismissY > 0 ? 0 : tx
  const effectiveTy = dismissY > 0 ? dismissY : ty

  const handleSubmitQuickReply = (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = replyDraft.trim()
    if (!trimmed || !lightboxImage.messageId || !onReplyByMessageId) return
    onReplyByMessageId(lightboxImage.messageId, trimmed)
    setReplyDraft('')
    showToast('Reply sent')
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Photo from ${senderTitle}`}
      className="fixed inset-0 z-[140] flex flex-col overflow-hidden text-white select-none"
      style={{ backgroundColor: `rgba(0, 0, 0, ${bgOpacity})` }}
    >
      {/* FULL-SCREEN INTERACTIVE PINCH-ZOOM & PAN STAGE */}
      <div
        ref={stageRef}
        data-allow-photo-zoom="true"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => {
          gestureRef.current.mouseDown = false
          gestureRef.current.mode = 'none'
        }}
        style={{ touchAction: 'none' }}
        className={cn(
          'relative flex h-full w-full flex-1 items-center justify-center overflow-hidden',
          isZoomed ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in',
        )}
      >
        <img
          ref={imgRef}
          src={lightboxImage.url}
          alt={lightboxImage.name || 'Shared photo'}
          draggable={false}
          referrerPolicy="no-referrer"
          className={cn(
            'max-h-full max-w-full object-contain will-change-transform',
            isAnimating && 'transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]',
          )}
          style={{
            transform: `translate3d(${effectiveTx}px, ${effectiveTy}px, 0) scale(${effectiveScale})`,
            transformOrigin: 'center center',
          }}
        />
      </div>

      {/* TOP OVERLAY HEADER BAR (WhatsApp-Style: Back + Sender/Time on Left · Download, Forward, Star, More on Right) */}
      <header
        onClick={(e) => e.stopPropagation()}
        style={{ paddingTop: 'max(var(--safe-top, env(safe-area-inset-top, 0px)), 0.5rem)' }}
        className={cn(
          'pointer-events-auto fixed inset-x-0 top-0 z-20 bg-gradient-to-b from-black/88 via-black/62 to-transparent pb-5 transition-all duration-200 ease-out',
          showChrome && dismissY === 0
            ? 'translate-y-0 opacity-100'
            : 'pointer-events-none -translate-y-3 opacity-0',
        )}
      >
        <div className="flex items-center justify-between gap-2 px-2 py-1.5 sm:px-4">
          {/* Left: Back Arrow + Sender Name & Timestamp */}
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <button
              type="button"
              onClick={onClose}
              aria-label="Back to chat"
              className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full text-white transition-colors hover:bg-white/12 active:scale-95"
            >
              <ArrowLeft className="size-6" aria-hidden="true" />
            </button>

            <div className="min-w-0 flex-1 pr-2">
              <p className="truncate text-[16px] font-semibold leading-tight tracking-tight text-white">
                {senderTitle}
              </p>
              <p className="mt-0.5 truncate text-[12px] leading-tight text-white/75 tabular-nums">
                {timestampLabel || lightboxImage.name}
                {lightboxImage.quality === 'hd' ? ' · HD' : ''}
              </p>
            </div>
          </div>

          {/* Right: Download, Forward, Star, More Menu */}
          <div className="relative flex shrink-0 items-center gap-0.5 sm:gap-1">
            <button
              type="button"
              onClick={() => void handleDownloadPhoto()}
              disabled={isSaving}
              aria-label="Download photo"
              title="Download"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-white transition-colors hover:bg-white/12 active:scale-95 disabled:opacity-60"
            >
              <Download className="size-[22px]" aria-hidden="true" />
            </button>

            {lightboxImage.messageId && onForwardByMessageId && (
              <button
                type="button"
                onClick={() => {
                  setShowMoreMenu(false)
                  onForwardByMessageId(lightboxImage.messageId!)
                }}
                aria-label="Forward photo"
                title="Forward"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-white transition-colors hover:bg-white/12 active:scale-95"
              >
                <Forward className="size-[22px]" aria-hidden="true" />
              </button>
            )}

            {lightboxImage.messageId && onToggleStarByMessageId && (
              <button
                type="button"
                onClick={() => {
                  setShowMoreMenu(false)
                  onToggleStarByMessageId(lightboxImage.messageId!)
                  showToast(isStarred ? 'Removed from starred' : 'Photo starred')
                }}
                aria-label={isStarred ? 'Unstar photo' : 'Star photo'}
                title={isStarred ? 'Unstar' : 'Star'}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-white transition-colors hover:bg-white/12 active:scale-95"
              >
                <Star
                  className={cn(
                    'size-[21px]',
                    isStarred ? 'fill-amber-400 text-amber-400' : 'text-white',
                  )}
                  aria-hidden="true"
                />
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowMoreMenu((prev) => !prev)}
              aria-label="More photo options"
              aria-expanded={showMoreMenu}
              title="More options"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-white transition-colors hover:bg-white/12 active:scale-95"
            >
              <MoreVertical className="size-[22px]" aria-hidden="true" />
            </button>

            {/* Anchored More Options Menu */}
            {showMoreMenu && (
              <div
                role="menu"
                className="absolute right-1 top-12 z-30 w-52 overflow-hidden rounded-2xl border border-white/12 bg-[#161C22]/96 py-1.5 text-sm text-white shadow-2xl backdrop-blur-md"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    applyZoom(transformRef.current.scale + 0.8)
                    setShowMoreMenu(false)
                  }}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-[13px] font-medium text-white transition-colors hover:bg-white/10"
                >
                  <ZoomIn className="size-4 text-white/80" aria-hidden="true" />
                  <span>Zoom in</span>
                  <span className="ml-auto text-[11px] text-white/50 tabular-nums">
                    {Math.round(scale * 100)}%
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  disabled={scale <= 1.02}
                  onClick={() => {
                    applyZoom(transformRef.current.scale - 0.8)
                    setShowMoreMenu(false)
                  }}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-[13px] font-medium text-white transition-colors hover:bg-white/10 disabled:opacity-40"
                >
                  <ZoomOut className="size-4 text-white/80" aria-hidden="true" />
                  <span>Zoom out</span>
                </button>

                {isZoomed && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      applyZoom(1)
                      setShowMoreMenu(false)
                    }}
                    className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-[13px] font-medium text-white transition-colors hover:bg-white/10"
                  >
                    <RotateCcw className="size-4 text-white/80" aria-hidden="true" />
                    <span>Reset zoom</span>
                  </button>
                )}

                <div className="my-1 border-t border-white/10" />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void handleDownloadPhoto()}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-[13px] font-medium text-white transition-colors hover:bg-white/10"
                >
                  <Download className="size-4 text-white/80" aria-hidden="true" />
                  <span>Download</span>
                </button>

                {lightboxImage.messageId && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowMoreMenu(false)
                      onDeleteByMessageId(lightboxImage.messageId!)
                    }}
                    className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-[13px] font-medium text-red-400 transition-colors hover:bg-red-500/15"
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                    <span>Delete</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* SUBTLE ZOOM RESET BUTTON WHEN ZOOMED IN */}
      {isZoomed && showChrome && (
        <div className="pointer-events-none fixed inset-x-0 top-20 z-20 flex justify-center">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              applyZoom(1)
            }}
            className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full bg-black/70 px-3 py-1 text-[11px] font-medium text-white/90 ring-1 ring-white/15 backdrop-blur-md transition-colors hover:bg-black/85 tabular-nums"
          >
            <span>{scale.toFixed(1)}×</span>
            <span aria-hidden="true">·</span>
            <span>Reset</span>
          </button>
        </div>
      )}

      {/* SUBTLE ACTION TOAST */}
      {toastText && (
        <div className="pointer-events-none fixed inset-x-0 bottom-24 z-30 flex justify-center px-4">
          <div className="rounded-full bg-[#1C242B]/95 px-4 py-2 text-xs font-medium text-white shadow-xl ring-1 ring-white/12 backdrop-blur-md">
            {toastText}
          </div>
        </div>
      )}

      {/* BOTTOM OVERLAY: CAPTION + QUICK REPLY & REACTION BAR (Matching Screenshot Layout) */}
      {(captionText || (lightboxImage.messageId && (canReply || onReactByMessageId))) && (
        <footer
          onClick={(e) => e.stopPropagation()}
          style={{
            paddingBottom: 'max(var(--safe-bottom, env(safe-area-inset-bottom, 0px)), 0.85rem)',
          }}
          className={cn(
            'pointer-events-auto fixed inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/92 via-black/72 to-transparent px-3 pt-8 transition-all duration-200 ease-out sm:px-6',
            showChrome && !isZoomed && dismissY === 0
              ? 'translate-y-0 opacity-100'
              : 'pointer-events-none translate-y-4 opacity-0',
          )}
        >
          <div className="mx-auto flex w-full max-w-xl flex-col gap-3">
            {/* Optional Caption with Read More */}
            {captionText && (
              <div className="px-2 text-center">
                <p
                  className={cn(
                    'whitespace-pre-wrap break-words text-[14px] leading-relaxed text-white/95',
                    !captionExpanded && isLongCaption && 'line-clamp-2',
                  )}
                >
                  {captionText}
                </p>
                {isLongCaption && (
                  <button
                    type="button"
                    onClick={() => setCaptionExpanded((prev) => !prev)}
                    className="mt-1 text-[13px] font-semibold text-white/90 hover:underline"
                  >
                    {captionExpanded ? 'Show less' : 'Read more ...'}
                  </button>
                )}
              </div>
            )}

            {/* Floating Quick Emoji Tray */}
            {showEmojiPicker && lightboxImage.messageId && onReactByMessageId && (
              <div className="flex items-center justify-center">
                <div className="flex items-center gap-1 rounded-full border border-white/12 bg-[#1B232A]/96 px-2.5 py-1.5 shadow-2xl backdrop-blur-md">
                  {LIGHTBOX_QUICK_EMOJIS.map((emoji) => {
                    const active = myReactions.includes(emoji)
                    return (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => {
                          onReactByMessageId(lightboxImage.messageId!, emoji)
                          setShowEmojiPicker(false)
                          showToast(active ? `Removed ${emoji}` : `Reacted ${emoji}`)
                        }}
                        className={cn(
                          'flex size-10 items-center justify-center rounded-full text-xl transition-transform hover:scale-115 active:scale-95',
                          active && 'bg-white/18',
                        )}
                      >
                        {emoji}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Quick Reply + Quick Reaction Pill Bar */}
            {lightboxImage.messageId && (canReply || onReactByMessageId) && (
              <form
                onSubmit={handleSubmitQuickReply}
                className="flex min-h-[48px] items-center gap-1.5 rounded-full border border-white/12 bg-[#1B2228]/92 pl-4 pr-2 shadow-lg backdrop-blur-md"
              >
                {canReply && onReplyByMessageId ? (
                  <input
                    type="text"
                    value={replyDraft}
                    onChange={(e) => setReplyDraft(e.target.value)}
                    placeholder="Reply"
                    aria-label="Reply to photo"
                    className="min-w-0 flex-1 bg-transparent py-2.5 text-[15px] text-white placeholder:text-white/55 focus:outline-none"
                  />
                ) : (
                  <span className="flex-1 py-2.5 text-[14px] text-white/55">
                    React to this photo
                  </span>
                )}

                {replyDraft.trim().length > 0 && canReply && onReplyByMessageId ? (
                  <button
                    type="submit"
                    aria-label="Send reply"
                    className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full bg-[#0095F6] text-white transition-colors hover:bg-[#0084DC] active:scale-95"
                  >
                    <Send className="size-4" aria-hidden="true" />
                  </button>
                ) : (
                  onReactByMessageId && (
                    <div className="flex shrink-0 items-center gap-0.5">
                      {['❤️', '😂'].map((emoji) => {
                        const active = myReactions.includes(emoji)
                        return (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => {
                              onReactByMessageId(lightboxImage.messageId!, emoji)
                              showToast(active ? `Removed ${emoji}` : `Reacted ${emoji}`)
                            }}
                            aria-label={`React with ${emoji}`}
                            className={cn(
                              'flex min-h-[42px] min-w-[42px] items-center justify-center rounded-full text-[20px] transition-transform hover:bg-white/10 active:scale-90',
                              active && 'bg-white/15',
                            )}
                          >
                            {emoji}
                          </button>
                        )
                      })}
                      <button
                        type="button"
                        onClick={() => setShowEmojiPicker((prev) => !prev)}
                        aria-label="More reactions"
                        className={cn(
                          'flex min-h-[42px] min-w-[42px] items-center justify-center rounded-full text-white/85 transition-colors hover:bg-white/10 active:scale-95',
                          showEmojiPicker && 'bg-white/15 text-white',
                        )}
                      >
                        <SmilePlus className="size-5" aria-hidden="true" />
                      </button>
                    </div>
                  )
                )}
              </form>
            )}
          </div>
        </footer>
      )}
    </div>,
    document.body,
  )
}

export function ProfilePhotoViewerModal({
  viewer,
  onClose,
}: {
  viewer: ProfilePhotoViewerState | null
  onClose: () => void
}) {
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const lastTapRef = useRef(0)
  const dragRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null)

  useEffect(() => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }, [viewer?.url])

  useBackHandler(BACK_PRIORITY.LIGHTBOX, Boolean(viewer), () => {
    if (zoom > 1) {
      setZoom(1)
      setPan({ x: 0, y: 0 })
      return true
    }
    onClose()
    return true
  })

  if (!viewer || typeof document === 'undefined') return null

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${viewer.name} profile photo`}
      onClick={onClose}
      className="fixed inset-0 z-[130] flex flex-col bg-black/95 text-white backdrop-blur-md animate-in fade-in-0 duration-200"
      style={{
        paddingTop: 'var(--safe-top, 0px)',
        paddingBottom: 'var(--safe-bottom, 0px)',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex shrink-0 items-center justify-between gap-3 px-4 py-3.5 sm:px-6"
      >
        <div className="min-w-0">
          <p className="truncate font-display text-base font-semibold text-white sm:text-lg">
            {viewer.name}
          </p>
          {viewer.subtitle ? (
            <p className="truncate text-xs text-white/65">{viewer.subtitle}</p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close profile photo"
          className="flex size-11 shrink-0 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 active:scale-95"
        >
          <X className="size-5" aria-hidden="true" />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center px-4 pb-8 pt-2">
        <div
          data-allow-photo-zoom="true"
          onPointerDown={(e) => {
            if (zoom <= 1) return
            e.currentTarget.setPointerCapture(e.pointerId)
            dragRef.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y }
          }}
          onPointerMove={(e) => {
            if (!dragRef.current || zoom <= 1) return
            setPan({
              x: Math.max(-220, Math.min(220, dragRef.current.px + (e.clientX - dragRef.current.x))),
              y: Math.max(-220, Math.min(220, dragRef.current.py + (e.clientY - dragRef.current.y))),
            })
          }}
          onPointerUp={() => {
            dragRef.current = null
          }}
          onPointerCancel={() => {
            dragRef.current = null
          }}
          onClick={(e) => {
            e.stopPropagation()
            const now = Date.now()
            if (now - lastTapRef.current < 320) {
              lastTapRef.current = 0
              if (zoom > 1) {
                setZoom(1)
                setPan({ x: 0, y: 0 })
              } else {
                setZoom(2.4)
                setPan({ x: 0, y: 0 })
              }
            } else {
              lastTapRef.current = now
            }
          }}
          className="flex max-h-full max-w-full items-center justify-center overflow-hidden rounded-2xl"
        >
          <img
            src={viewer.url}
            alt={`${viewer.name} profile photo`}
            referrerPolicy="no-referrer"
            draggable={false}
            style={{
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
              transition: dragRef.current ? 'none' : 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
            className="max-h-[78svh] w-auto max-w-[92vw] select-none rounded-2xl object-contain shadow-[0_24px_80px_rgba(0,0,0,0.8)] ring-1 ring-white/15 animate-in zoom-in-95 duration-200"
          />
        </div>
      </div>
    </div>,
    document.body,
  )
}

export function ClearChatModal({
  open,
  roomTitle,
  onClose,
  onConfirm,
}: {
  open: boolean
  roomTitle: string
  onClose: () => void
  onConfirm: () => void
}) {
  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-3xl bg-card p-5 shadow-2xl dark:bg-[#0B1014]"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="font-display text-base font-bold text-foreground">Clear this chat?</h3>
        <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
          Messages in &ldquo;{roomTitle}&rdquo; will be cleared from your view. Other members will
          still keep their copy.
        </p>
        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-muted/70 px-4 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted dark:bg-[#141A1F] dark:hover:bg-[#1C2329]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="rounded-full bg-rose-600 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-rose-700"
          >
            Clear chat
          </button>
        </div>
      </div>
    </div>
  )
}

export function AddToListModal({
  open,
  roomId,
  roomTitle,
  customLists,
  newListName,
  onClose,
  onToggleRoomInList,
  onNewListNameChange,
  onCreateList,
}: {
  open: boolean
  roomId: string
  roomTitle: string
  customLists: ChatCustomList[]
  newListName: string
  onClose: () => void
  onToggleRoomInList: (listId: string, roomId: string) => void
  onNewListNameChange: (val: string) => void
  onCreateList: () => void
}) {
  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm overflow-hidden rounded-3xl bg-card shadow-2xl dark:bg-[#0B1014]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 pb-3 pt-5">
          <div>
            <h3 className="font-display text-base font-bold text-foreground">Add to list</h3>
            <p className="truncate text-xs text-muted-foreground">{roomTitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground dark:hover:bg-[#1C2329]"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="max-h-64 space-y-1.5 overflow-y-auto px-4 py-2">
          {customLists.map((list) => {
            const included = list.roomIds.includes(roomId)
            return (
              <button
                key={list.id}
                type="button"
                onClick={() => onToggleRoomInList(list.id, roomId)}
                className={cn(
                  'flex w-full items-center justify-between rounded-2xl px-3.5 py-2.5 text-left transition-colors',
                  included
                    ? 'bg-[#0095F6]/15'
                    : 'bg-muted/50 hover:bg-muted dark:bg-[#141A1F] dark:hover:bg-[#1C2329]',
                )}
              >
                <div>
                  <p className="text-sm font-semibold text-foreground">{list.name}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {list.roomIds.length} {list.roomIds.length === 1 ? 'chat' : 'chats'}
                  </p>
                </div>
                <span
                  className={cn(
                    'flex size-5 items-center justify-center rounded-full transition-colors',
                    included ? 'bg-[#0095F6] text-white' : 'bg-muted dark:bg-[#1C2329]',
                  )}
                >
                  {included && <Check className="size-3.5 stroke-[3]" aria-hidden="true" />}
                </span>
              </button>
            )
          })}
        </div>

        <div className="bg-muted/40 p-4 dark:bg-black/40">
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={newListName}
              onChange={(e) => onNewListNameChange(e.target.value)}
              placeholder="Create new list (e.g. Study)..."
              maxLength={32}
              className="h-9 flex-1 rounded-full border-0 bg-muted px-3.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none dark:bg-[#141A1F]"
            />
            <button
              type="button"
              disabled={!newListName.trim()}
              onClick={onCreateList}
              className="inline-flex h-9 items-center gap-1 rounded-full bg-[#0095F6] px-4 text-xs font-bold text-white transition-colors hover:bg-[#0084DC] disabled:opacity-40"
            >
              <Plus className="size-3.5" aria-hidden="true" />
              <span>Add</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export function SendLocationModal({
  open,
  locLoading,
  locCoords,
  locError,
  locLabel,
  locAddress,
  onClose,
  onDetectGps,
  onLabelChange,
  onAddressChange,
  onSendLocation,
}: {
  open: boolean
  locLoading: boolean
  locCoords: { lat: number; lng: number } | null
  locError: string | null
  locLabel: string
  locAddress: string
  onClose: () => void
  onDetectGps: () => void
  onLabelChange: (val: string) => void
  onAddressChange: (val: string) => void
  onSendLocation: (loc: ChatLocationMeta) => void
}) {
  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-3xl bg-card shadow-2xl dark:bg-[#0B1014]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 pb-3 pt-5">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-full bg-[#0095F6]/15 text-[#0077CC] dark:text-[#0095F6]">
              <MapPin className="size-4" aria-hidden="true" />
            </span>
            <h3 className="font-display text-base font-bold text-foreground">Share Location</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground dark:hover:bg-[#1C2329]"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-3 px-5 pb-5 pt-2">
          <button
            type="button"
            disabled={locLoading}
            onClick={onDetectGps}
            className="flex w-full items-center gap-3 rounded-2xl bg-[#0095F6]/12 p-3 text-left transition-colors hover:bg-[#0095F6]/20"
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[#0095F6] text-white">
              <Navigation className="size-4.5" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-foreground">
                {locLoading ? 'Detecting GPS location...' : 'Detect my current GPS location'}
              </p>
              <p className="text-[11px] text-muted-foreground">
                {locCoords
                  ? `Locked: ${locCoords.lat.toFixed(5)}, ${locCoords.lng.toFixed(5)}`
                  : 'Tap to capture exact coordinates from your phone'}
              </p>
            </div>
          </button>

          {locError && (
            <p className="rounded-2xl bg-amber-500/15 px-3.5 py-2 text-[11px] text-amber-600 dark:text-amber-300">
              {locError}
            </p>
          )}

          <div className="space-y-2">
            <label className="block text-[11px] font-semibold text-muted-foreground">
              Place Name
            </label>
            <input
              type="text"
              value={locLabel}
              onChange={(e) => onLabelChange(e.target.value)}
              maxLength={120}
              className="h-10 w-full rounded-xl border-0 bg-muted px-3.5 text-xs text-foreground focus:outline-none dark:bg-[#141A1F]"
            />
            <label className="block text-[11px] font-semibold text-muted-foreground">
              Address / Note
            </label>
            <input
              type="text"
              value={locAddress}
              onChange={(e) => onAddressChange(e.target.value)}
              maxLength={180}
              className="h-10 w-full rounded-xl border-0 bg-muted px-3.5 text-xs text-foreground focus:outline-none dark:bg-[#141A1F]"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full bg-muted/70 px-4 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted dark:bg-[#141A1F] dark:hover:bg-[#1C2329]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() =>
                onSendLocation({
                  label: locLabel.trim() || 'ICS Academy Manhappatta',
                  address: locAddress.trim() || undefined,
                  latitude: locCoords?.lat ?? 11.1495,
                  longitude: locCoords?.lng ?? 76.1225,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-full bg-[#0095F6] px-5 py-2 text-xs font-bold text-white transition-colors hover:bg-[#0084DC]"
            >
              <Send className="size-3.5" aria-hidden="true" />
              <span>Send Location</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export function ShareContactModal({
  open,
  allRooms,
  searchQuery,
  onClose,
  onSearchChange,
  onSendContact,
}: {
  open: boolean
  allRooms: ChatRoomDescriptor[]
  searchQuery: string
  onClose: () => void
  onSearchChange: (val: string) => void
  onSendContact: (contact: ChatContactMeta) => void
}) {
  if (!open) return null

  const normalizedQuery = searchQuery.trim().toLowerCase()

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[82vh] w-full max-w-md flex-col overflow-hidden rounded-3xl bg-card shadow-2xl dark:bg-[#0B1014]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 pb-3 pt-5">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-full bg-[#0095F6]/15 text-[#0077CC] dark:text-[#0095F6]">
              <User className="size-4" aria-hidden="true" />
            </span>
            <h3 className="font-display text-base font-bold text-foreground">Share Contact</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground dark:hover:bg-[#1C2329]"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="px-4 pb-3">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search Usthads or students..."
              className="h-10 w-full rounded-full border-0 bg-muted pl-9 pr-4 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none dark:bg-[#141A1F]"
            />
          </div>
        </div>

        <div className="flex-1 space-y-1 overflow-y-auto px-3 pb-4">
          {allRooms
            .filter(
              (r) =>
                (r.type === 'direct_usthad' || r.type === 'direct_student') &&
                Boolean(r.peerId) &&
                (!normalizedQuery ||
                  r.title.toLowerCase().includes(normalizedQuery) ||
                  (r.searchName || '').toLowerCase().includes(normalizedQuery) ||
                  r.subtitle.toLowerCase().includes(normalizedQuery)),
            )
            .map((r) => (
              <button
                key={r.roomId}
                type="button"
                onClick={() =>
                  onSendContact({
                    actorId: r.peerId!,
                    name: r.title,
                    role: r.peerRole || 'student',
                    subtitle: r.subtitle,
                    avatarUrl: r.avatarUrl,
                  })
                }
                className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors hover:bg-muted/70 dark:hover:bg-[#141A1F]"
              >
                <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#0095F6]/15 font-poppins text-xs font-bold text-[#0077CC] dark:text-[#0095F6]">
                  {r.avatarUrl ? (
                    <img
                      src={r.avatarUrl}
                      alt={r.title}
                      className="size-full object-cover object-top"
                    />
                  ) : (
                    r.avatarText
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-bold text-foreground">{r.title}</p>
                  <p className="truncate text-[11px] text-muted-foreground">{r.subtitle}</p>
                </div>
                <Send className="size-3.5 shrink-0 text-[#0095F6]" aria-hidden="true" />
              </button>
            ))}
        </div>
      </div>
    </div>
  )
}

export function CreatePollModal({
  open,
  question,
  options,
  allowMultiple,
  onClose,
  onQuestionChange,
  onOptionsChange,
  onAllowMultipleChange,
  onSendPoll,
}: {
  open: boolean
  question: string
  options: string[]
  allowMultiple: boolean
  onClose: () => void
  onQuestionChange: (val: string) => void
  onOptionsChange: (updater: string[] | ((prev: string[]) => string[])) => void
  onAllowMultipleChange: (val: boolean) => void
  onSendPoll: () => void
}) {
  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-3xl bg-card shadow-2xl dark:bg-[#0B1014]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 pb-3 pt-5">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-full bg-[#0095F6]/15 text-[#0077CC] dark:text-[#0095F6]">
              <BarChart3 className="size-4" aria-hidden="true" />
            </span>
            <h3 className="font-display text-base font-bold text-foreground">Create Poll</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground dark:hover:bg-[#1C2329]"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-3.5 overflow-y-auto px-5 pb-4 pt-2">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
              Question
            </label>
            <input
              type="text"
              value={question}
              onChange={(e) => onQuestionChange(e.target.value)}
              placeholder="Ask a question..."
              maxLength={220}
              className="h-10 w-full rounded-xl border-0 bg-muted px-3.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none dark:bg-[#141A1F]"
            />
          </div>

          <div className="space-y-2">
            <label className="block text-[11px] font-semibold text-muted-foreground">Options</label>
            {options.map((opt, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  type="text"
                  value={opt}
                  onChange={(e) => {
                    const next = [...options]
                    next[idx] = e.target.value
                    onOptionsChange(next)
                  }}
                  placeholder={`Option ${idx + 1}`}
                  maxLength={100}
                  className="h-10 flex-1 rounded-xl border-0 bg-muted px-3.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none dark:bg-[#141A1F]"
                />
                {options.length > 2 && (
                  <button
                    type="button"
                    onClick={() => onOptionsChange((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label="Remove option"
                    className="flex size-8 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-rose-500 dark:hover:bg-[#1C2329]"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            ))}
            {options.length < 6 && (
              <button
                type="button"
                onClick={() => onOptionsChange((prev) => [...prev, ''])}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#0095F6]/15 px-3.5 py-1.5 text-[11px] font-semibold text-[#0077CC] transition-colors hover:bg-[#0095F6]/25 dark:text-[#0095F6]"
              >
                <Plus className="size-3.5" aria-hidden="true" />
                <span>Add option</span>
              </button>
            )}
          </div>

          <label className="flex cursor-pointer items-center justify-between rounded-2xl bg-muted/60 px-3.5 py-3 dark:bg-[#141A1F]">
            <span className="text-xs font-medium text-foreground">Allow multiple answers</span>
            <input
              type="checkbox"
              checked={allowMultiple}
              onChange={(e) => onAllowMultipleChange(e.target.checked)}
              className="size-4 accent-[#0095F6]"
            />
          </label>
        </div>

        <div className="flex justify-end gap-2 bg-muted/40 p-4 dark:bg-black/40">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-muted/70 px-4 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted dark:bg-[#141A1F] dark:hover:bg-[#1C2329]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!question.trim() || options.filter((o) => o.trim()).length < 2}
            onClick={onSendPoll}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#0095F6] px-5 py-2 text-xs font-bold text-white transition-colors hover:bg-[#0084DC] disabled:opacity-40"
          >
            <Send className="size-3.5" aria-hidden="true" />
            <span>Send Poll</span>
          </button>
        </div>
      </div>
    </div>
  )
}

export function PollVotesModal({
  pollMessage,
  actorId,
  onClose,
}: {
  pollMessage: ChatMessage | null
  actorId: string
  onClose: () => void
}) {
  if (!pollMessage?.pollMeta) return null
  const pm = pollMessage.pollMeta

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[80vh] w-full max-w-md flex-col overflow-hidden rounded-3xl bg-card shadow-2xl dark:bg-[#0B1014]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 pb-3 pt-5">
          <div className="min-w-0 pr-2">
            <h3 className="font-display text-base font-bold text-foreground">Poll votes</h3>
            <p className="truncate text-xs text-muted-foreground">{pm.question}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground dark:hover:bg-[#1C2329]"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 pb-5 pt-2">
          {pm.options.map((opt) => {
            const voters = Array.isArray(pm.votes?.[opt.id]) ? pm.votes[opt.id] : []
            return (
              <div key={opt.id} className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-foreground">{opt.text}</p>
                  <span className="text-[11px] font-semibold text-[#0077CC] dark:text-[#0095F6] tabular-nums">
                    {voters.length} {voters.length === 1 ? 'vote' : 'votes'}
                  </span>
                </div>
                {voters.length === 0 ? (
                  <p className="text-[11px] italic text-muted-foreground">No votes yet</p>
                ) : (
                  <div className="space-y-1">
                    {voters.map((voterId) => {
                      const profile = resolveActorDirectoryProfile(voterId)
                      return (
                        <div
                          key={voterId}
                          className="flex items-center gap-2 rounded-xl bg-muted/60 px-3 py-2 dark:bg-[#141A1F]"
                        >
                          <span className="flex size-6 items-center justify-center rounded-full bg-[#0095F6]/15 text-[10px] font-bold text-[#0077CC] dark:text-[#0095F6]">
                            {profile.avatarText}
                          </span>
                          <span className="truncate text-xs font-medium text-foreground">
                            {voterId === actorId ? `${profile.name} (You)` : profile.name}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
