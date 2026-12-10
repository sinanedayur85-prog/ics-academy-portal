'use client'

import { createPortal } from 'react-dom'
import {
  BarChart3,
  Check,
  Crown,
  Download,
  Forward,
  MapPin,
  Navigation,
  Plus,
  Search,
  Send,
  Star,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react'
import { ACADEMY_CLASSES } from '@/components/dashboard/data'
import { ThemeSelect } from '@/components/ui/theme-select'
import { cn } from '@/lib/utils'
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
              placeholder="Search groups, teachers, or students..."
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

export function PhotoLightboxModal({
  lightboxImage,
  onClose,
  onDeleteByMessageId,
}: {
  lightboxImage: LightboxImageState | null
  onClose: () => void
  onDeleteByMessageId: (messageId: string) => void
}) {
  if (!lightboxImage) return null

  return (
    <div
      className="fixed inset-0 z-[70] flex flex-col items-center justify-center bg-black/92 px-4 pt-[max(var(--safe-top),2.75rem)] pb-[max(env(safe-area-inset-bottom,0px),1rem)]"
      onClick={onClose}
    >
      <div
        className="relative flex max-h-full w-full max-w-4xl flex-col overflow-hidden rounded-3xl bg-[#0B1014] p-2.5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 px-3 py-2 text-xs text-white">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate font-semibold">{lightboxImage.name}</span>
            {lightboxImage.quality === 'hd' && (
              <span className="rounded-full bg-[#0095F6]/20 px-2 py-0.5 font-poppins text-[9px] font-bold tracking-wider text-[#0095F6]">
                HD
              </span>
            )}
            {lightboxImage.dimensions && (
              <span className="text-[11px] text-zinc-400 tabular-nums">
                ({lightboxImage.dimensions})
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {lightboxImage.messageId && (
              <button
                type="button"
                onClick={() => onDeleteByMessageId(lightboxImage.messageId!)}
                className="inline-flex items-center gap-1 rounded-full bg-red-500/20 px-3 py-1.5 text-[11px] font-bold text-red-300 transition-colors hover:bg-red-500/30"
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
                <span>Delete</span>
              </button>
            )}
            <a
              href={lightboxImage.url}
              download={lightboxImage.name}
              className="inline-flex items-center gap-1 rounded-full bg-[#0095F6] px-3.5 py-1.5 text-[11px] font-bold text-white transition-colors hover:bg-[#0084DC]"
            >
              <Download className="size-3.5" aria-hidden="true" />
              <span>Download</span>
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close photo viewer"
              className="flex size-8 items-center justify-center rounded-full bg-[#141A1F] text-white transition-colors hover:bg-[#1C2329]"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-1">
          <img
            src={lightboxImage.url}
            alt={lightboxImage.name}
            referrerPolicy="no-referrer"
            className="max-h-[72vh] w-auto rounded-2xl object-contain"
          />
        </div>
      </div>
    </div>
  )
}

export function ProfilePhotoViewerModal({
  viewer,
  onClose,
}: {
  viewer: ProfilePhotoViewerState | null
  onClose: () => void
}) {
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
        <img
          src={viewer.url}
          alt={`${viewer.name} profile photo`}
          referrerPolicy="no-referrer"
          onClick={(e) => e.stopPropagation()}
          className="max-h-[78svh] w-auto max-w-[92vw] rounded-2xl object-contain shadow-[0_24px_80px_rgba(0,0,0,0.8)] ring-1 ring-white/15 animate-in zoom-in-95 duration-200"
        />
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
