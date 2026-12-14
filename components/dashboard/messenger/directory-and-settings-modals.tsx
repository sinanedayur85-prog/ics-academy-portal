'use client'

import { useRef, useState } from 'react'
import {
  CheckCheck,
  ChevronRight,
  CloudOff,
  CornerDownLeft,
  Download,
  Eye,
  HardDrive,
  Laptop,
  Loader2,
  RefreshCw,
  Search,
  Settings,
  Smartphone,
  Star,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react'
import {
  ACADEMY_CLASSES,
  OFFICIAL_CLASS_USTHADS,
  compareAcademyClassOrder,
  students,
} from '@/components/dashboard/data'
import { ThemeSelect } from '@/components/ui/theme-select'
import { cn } from '@/lib/utils'
import {
  formatMessengerDisplayName,
  formatMessengerStudentName,
  getMessengerAvatarText,
  makeDirectRoomId,
} from '@/components/dashboard/messenger/helpers'
import {
  formatStorageBytes,
  type MessengerStorageStats,
} from '@/components/dashboard/messenger/local-storage-db'
import {
  CLOUD_MEDIA_RETENTION_DAYS,
  CLOUD_TEXT_RETENTION_DAYS,
} from '@/components/dashboard/messenger/cloud-retention'
import type { ChatUserSettings, MessengerRole } from '@/components/dashboard/messenger/types'

const VIOLET_GRADIENT_BTN =
  'bg-gradient-to-tr from-[#7C3AED] via-[#8B5CF6] to-[#C026D3] text-white shadow-sm shadow-violet-600/20 hover:brightness-110 active:scale-[0.98]'

function MessengerSwitch({
  checked,
  onChange,
  ariaLabel,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  ariaLabel: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={(e) => {
        e.stopPropagation()
        onChange(!checked)
      }}
      className={cn(
        'relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black',
        checked
          ? 'bg-gradient-to-r from-[#7C3AED] via-[#8B5CF6] to-[#C026D3]'
          : 'bg-zinc-300 dark:bg-white/15',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none block size-5 rounded-full bg-white shadow-sm transition-transform duration-200 ease-out',
          checked ? 'translate-x-5' : 'translate-x-0',
        )}
      />
    </button>
  )
}

export function NewChatDirectoryModal({
  open,
  actorId,
  actorClassName,
  searchQuery,
  studentBatchFilter,
  onClose,
  onSearchChange,
  onBatchFilterChange,
  onSelectDirectRoom,
}: {
  open: boolean
  actorId: string
  actorClassName: string
  searchQuery: string
  studentBatchFilter: string
  onClose: () => void
  onSearchChange: (val: string) => void
  onBatchFilterChange: (val: string) => void
  onSelectDirectRoom: (roomId: string) => void
}) {
  if (!open) return null

  const nq = searchQuery.trim().toLowerCase()
  const matchingUsthads = OFFICIAL_CLASS_USTHADS.filter(
    (u) =>
      u.id !== actorId &&
      (!nq ||
        u.name.toLowerCase().includes(nq) ||
        (u.designation || '').toLowerCase().includes(nq) ||
        u.className.toLowerCase().includes(nq)),
  )
  const matchingStudents = students
    .filter(
      (s) =>
        s.id !== actorId &&
        (nq
          ? s.name.toLowerCase().includes(nq) ||
            s.className.toLowerCase().includes(nq) ||
            s.admissionNo.toLowerCase().includes(nq)
          : studentBatchFilter === 'ALL' || s.className === studentBatchFilter),
    )
    .sort((a, b) => compareAcademyClassOrder(a.className, b.className))

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[86vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-zinc-200 bg-white shadow-2xl dark:border-white/10 dark:bg-[#050507]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-zinc-200/80 px-5 py-4 dark:border-white/[0.08]">
          <div className="min-w-0">
            <h3 className="truncate font-poppins text-base font-bold text-zinc-950 dark:text-white">
              Start Direct Chat
            </h3>
            <p className="mt-0.5 truncate text-xs text-zinc-500 dark:text-zinc-400">
              Select any Usthad or Student to open a 1-to-1 chat
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close directory"
            className="flex size-9 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-zinc-600 transition-colors hover:bg-zinc-200 hover:text-zinc-950 dark:bg-white/10 dark:text-zinc-300 dark:hover:bg-white/15 dark:hover:text-white"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="px-4 pb-3 pt-3.5">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-zinc-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search Usthad or Student by name or class..."
              className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-100/80 pl-10 pr-4 text-xs text-zinc-950 placeholder:text-zinc-500 focus:border-violet-500/60 focus:outline-none focus:ring-2 focus:ring-violet-500/25 dark:border-white/10 dark:bg-[#111116] dark:text-white dark:placeholder:text-zinc-400"
            />
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 pb-5">
          {matchingUsthads.length > 0 && (
            <div>
              <p className="mb-2 px-1 text-[11px] font-semibold tracking-wide text-zinc-500 dark:text-zinc-400">
                Teaching &amp; Class Usthads ({matchingUsthads.length})
              </p>
              <div className="grid gap-1.5">
                {matchingUsthads.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => onSelectDirectRoom(makeDirectRoomId(actorId, u.id))}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200/70 bg-zinc-50/80 px-3.5 py-2.5 text-left transition-colors hover:bg-zinc-100 dark:border-white/[0.06] dark:bg-[#111116] dark:hover:bg-[#191922]"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {u.avatarUrl ? (
                        <img
                          src={u.avatarUrl}
                          alt={u.name}
                          className="size-9 shrink-0 rounded-full object-cover object-top ring-1 ring-black/10 dark:ring-white/10"
                        />
                      ) : (
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-violet-500/15 font-poppins text-[11px] font-bold text-violet-700 dark:bg-violet-500/20 dark:text-violet-300">
                          {getMessengerAvatarText(u.name)}
                        </span>
                      )}
                      <p className="truncate text-xs font-semibold text-zinc-950 dark:text-white">
                        {u.name}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-xl bg-violet-500/12 px-3 py-1 text-[11px] font-semibold text-violet-700 dark:bg-violet-500/20 dark:text-violet-300">
                      Message
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <div className="mb-2 flex items-center justify-between gap-2 px-1">
              <p className="text-[11px] font-semibold tracking-wide text-zinc-500 dark:text-zinc-400">
                Students ({matchingStudents.length})
              </p>
              <ThemeSelect
                value={studentBatchFilter}
                onChange={(e) => onBatchFilterChange(e.target.value)}
                className="h-8 rounded-xl border border-zinc-200 bg-zinc-100 px-3 text-[11px] font-semibold text-zinc-900 dark:border-white/10 dark:bg-[#111116] dark:text-white"
              >
                <option value={actorClassName}>My Class ({actorClassName})</option>
                <option value="ALL">All Classes ({students.length})</option>
                {ACADEMY_CLASSES.map((c) => (
                  <option key={c.id} value={c.className}>
                    Class {c.className}
                  </option>
                ))}
              </ThemeSelect>
            </div>
            <div className="grid gap-1.5">
              {matchingStudents.map((st) => {
                const messengerStudentName = formatMessengerStudentName(st.name)
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => onSelectDirectRoom(makeDirectRoomId(actorId, st.id))}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200/70 bg-zinc-50/80 px-3.5 py-2.5 text-left transition-colors hover:bg-zinc-100 dark:border-white/[0.06] dark:bg-[#111116] dark:hover:bg-[#191922]"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {st.avatarUrl ? (
                        <img
                          src={st.avatarUrl}
                          alt={messengerStudentName}
                          className="size-9 shrink-0 rounded-full object-cover object-top ring-1 ring-black/10 dark:ring-white/10"
                        />
                      ) : (
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-violet-500/15 font-poppins text-[11px] font-bold text-violet-700 dark:bg-violet-500/20 dark:text-violet-300">
                          {getMessengerAvatarText(messengerStudentName)}
                        </span>
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-zinc-950 dark:text-white">
                          {messengerStudentName}
                        </p>
                        <p className="truncate text-[10.5px] text-zinc-500 dark:text-zinc-400">
                          Class {st.className} ·{' '}
                          <span className="font-mono tabular-nums">{st.admissionNo}</span>
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-xl bg-violet-500/12 px-3 py-1 text-[11px] font-semibold text-violet-700 dark:bg-violet-500/20 dark:text-violet-300">
                      Chat
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export function ChatSettingsModal({
  open,
  actorId,
  actorName,
  actorRole,
  publicChatName,
  settingsChatNameInput,
  starredCount,
  chatSettings,
  settingsToast,
  storageStats,
  roomTitleLookup,
  deviceSyncBusy,
  deviceSyncStatusText,
  cloudCleanupBusy,
  onClose,
  onChatNameInputChange,
  onSaveOwnChatDisplayName,
  onOpenStarred,
  onUpdateChatSetting,
  onClearRoomMedia,
  onClearAllCachedMedia,
  onRunCloudCleanupNow,
  onRequestHistoryFromPhone,
  onPushHistoryToWeb,
  onDownloadBackup,
  onRestoreBackupFile,
  onClearCurrentChat,
  onClearAllChats,
}: {
  open: boolean
  actorId: string
  actorName: string
  actorRole: MessengerRole
  publicChatName?: string
  settingsChatNameInput: string
  starredCount: number
  chatSettings: ChatUserSettings
  settingsToast: string | null
  storageStats?: MessengerStorageStats
  roomTitleLookup?: Record<string, string>
  deviceSyncBusy?: boolean
  deviceSyncStatusText?: string | null
  cloudCleanupBusy?: boolean
  onClose: () => void
  onChatNameInputChange: (val: string) => void
  onSaveOwnChatDisplayName: (val: string) => void
  onOpenStarred: () => void
  onUpdateChatSetting: <K extends keyof ChatUserSettings>(
    key: K,
    value: ChatUserSettings[K],
  ) => void
  onClearRoomMedia?: (roomId: string) => void
  onClearAllCachedMedia?: () => void
  onRunCloudCleanupNow?: () => void
  onRequestHistoryFromPhone?: (includeMedia: boolean) => void
  onPushHistoryToWeb?: (includeMedia: boolean) => void
  onDownloadBackup?: (includeMedia: boolean) => void
  onRestoreBackupFile?: (file: File) => void
  onClearCurrentChat: () => void
  onClearAllChats: () => void
}) {
  void actorId
  const [includeMediaInTransfer, setIncludeMediaInTransfer] = useState(true)
  const backupFileInputRef = useRef<HTMLInputElement | null>(null)
  if (!open) return null

  const topMediaRooms = (storageStats?.rooms ?? []).filter((r) => r.mediaBytes > 0).slice(0, 6)

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/78 p-3.5 backdrop-blur-xs sm:p-5"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Chat Settings"
        className="flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-zinc-200 bg-white text-zinc-950 shadow-2xl dark:border-white/10 dark:bg-[#050507] dark:text-white"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header — Black & White + Violet Gradient */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-zinc-200/80 px-5 py-4 dark:border-white/[0.08]">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-tr from-[#7C3AED] via-[#8B5CF6] to-[#C026D3] text-white shadow-sm shadow-violet-600/25">
              <Settings className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h3 className="truncate font-poppins text-base font-bold leading-tight text-zinc-950 dark:text-white">
                Chat Settings
              </h3>
              <p className="mt-0.5 truncate text-xs text-zinc-500 dark:text-zinc-400">
                Privacy, display, storage &amp; web sync
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Chat Settings"
            className="flex size-9 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-zinc-600 transition-colors hover:bg-zinc-200 hover:text-zinc-950 active:scale-95 dark:bg-white/10 dark:text-zinc-300 dark:hover:bg-white/15 dark:hover:text-white"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Settings Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-5">
          {/* Display Name */}
          <div className="space-y-3 rounded-2xl border border-zinc-200/80 bg-zinc-50/90 p-4 dark:border-white/[0.07] dark:bg-[#111116]">
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-zinc-950 dark:text-white">
                My Chat Display Name
              </p>
              <p className="mt-0.5 text-[11.5px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                Shown to everyone in Chats. Your official academy name stays unchanged.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={settingsChatNameInput}
                onChange={(e) => onChatNameInputChange(e.target.value)}
                maxLength={48}
                placeholder={formatMessengerDisplayName(actorName, actorRole)}
                className="h-10 min-w-0 flex-1 rounded-xl border border-zinc-200 bg-white px-3.5 text-xs font-medium text-zinc-950 placeholder:text-zinc-400 focus:border-violet-500/70 focus:outline-none focus:ring-2 focus:ring-violet-500/25 dark:border-white/10 dark:bg-black dark:text-white dark:placeholder:text-zinc-500"
              />
              <button
                type="button"
                onClick={() => onSaveOwnChatDisplayName(settingsChatNameInput)}
                className={cn(
                  'h-10 shrink-0 rounded-xl px-4 text-xs font-semibold transition-all whitespace-nowrap',
                  VIOLET_GRADIENT_BTN,
                )}
              >
                Save
              </button>
            </div>
            {publicChatName && (
              <button
                type="button"
                onClick={() => {
                  onChatNameInputChange('')
                  onSaveOwnChatDisplayName('')
                }}
                className="text-[11.5px] font-medium text-violet-600 transition-colors hover:underline dark:text-violet-400"
              >
                Reset to official name ({formatMessengerDisplayName(actorName, actorRole)})
              </button>
            )}
          </div>

          {/* Starred Messages */}
          <button
            type="button"
            onClick={onOpenStarred}
            className="flex w-full items-center justify-between gap-3 rounded-2xl border border-zinc-200/80 bg-zinc-50/90 p-3.5 text-left transition-colors hover:bg-zinc-100 dark:border-white/[0.07] dark:bg-[#111116] dark:hover:bg-[#181820]"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-violet-500/12 text-violet-600 dark:bg-violet-500/18 dark:text-violet-300">
                <Star className="size-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-[13px] font-semibold text-zinc-950 dark:text-white">
                  Starred Messages
                </p>
                <p className="truncate text-[11.5px] text-zinc-500 dark:text-zinc-400">
                  {starredCount === 0
                    ? 'No saved messages yet'
                    : `${starredCount} saved ${starredCount === 1 ? 'message' : 'messages'}`}
                </p>
              </div>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-violet-500/12 px-3 py-1.5 text-[11px] font-semibold text-violet-700 dark:bg-violet-500/18 dark:text-violet-300">
              <span>View</span>
              <ChevronRight className="size-3.5" aria-hidden="true" />
            </span>
          </button>

          {/* 1. Privacy & Presence */}
          <section className="space-y-2.5">
            <h4 className="px-1 text-xs font-semibold text-zinc-500 dark:text-zinc-400">
              Privacy &amp; Presence
            </h4>

            <div
              onClick={() => onUpdateChatSetting('showOnlineStatus', !chatSettings.showOnlineStatus)}
              className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-zinc-200/80 bg-zinc-50/90 p-3.5 transition-colors hover:bg-zinc-100 dark:border-white/[0.07] dark:bg-[#111116] dark:hover:bg-[#181820]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-zinc-200/75 text-zinc-700 dark:bg-white/[0.07] dark:text-zinc-300">
                  <Eye className="size-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-zinc-950 dark:text-white">
                    Show Online &amp; Last Seen
                  </p>
                  <p className="mt-0.5 text-[11.5px] leading-snug text-zinc-500 dark:text-zinc-400">
                    Display &ldquo;online&rdquo; in chat header while active
                  </p>
                </div>
              </div>
              <MessengerSwitch
                checked={chatSettings.showOnlineStatus}
                onChange={(next) => onUpdateChatSetting('showOnlineStatus', next)}
                ariaLabel="Show Online and Last Seen status"
              />
            </div>

            <div
              onClick={() => onUpdateChatSetting('sendReadReceipts', !chatSettings.sendReadReceipts)}
              className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-zinc-200/80 bg-zinc-50/90 p-3.5 transition-colors hover:bg-zinc-100 dark:border-white/[0.07] dark:bg-[#111116] dark:hover:bg-[#181820]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-zinc-200/75 text-zinc-700 dark:bg-white/[0.07] dark:text-zinc-300">
                  <CheckCheck className="size-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-zinc-950 dark:text-white">
                    Read Receipts
                  </p>
                  <p className="mt-0.5 text-[11.5px] leading-snug text-zinc-500 dark:text-zinc-400">
                    Show double ticks when messages are opened and read
                  </p>
                </div>
              </div>
              <MessengerSwitch
                checked={chatSettings.sendReadReceipts}
                onChange={(next) => onUpdateChatSetting('sendReadReceipts', next)}
                ariaLabel="Read Receipts"
              />
            </div>
          </section>

          {/* 2. Appearance & Font */}
          <section className="space-y-2.5">
            <h4 className="px-1 text-xs font-semibold text-zinc-500 dark:text-zinc-400">
              Appearance &amp; Font
            </h4>

            <div className="rounded-2xl border border-zinc-200/80 bg-zinc-50/90 p-4 dark:border-white/[0.07] dark:bg-[#111116]">
              <p className="text-[13px] font-semibold text-zinc-950 dark:text-white">
                Message Font Size
              </p>
              <div className="mt-3 grid grid-cols-3 gap-1.5 rounded-2xl border border-zinc-200/80 bg-white p-1 dark:border-white/[0.08] dark:bg-black">
                {(
                  [
                    { id: 'small', label: 'Small' },
                    { id: 'medium', label: 'Medium' },
                    { id: 'large', label: 'Large' },
                  ] as const
                ).map((opt) => {
                  const active = chatSettings.chatFontSize === opt.id
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateChatSetting('chatFontSize', opt.id)}
                      className={cn(
                        'h-9 rounded-xl px-2.5 text-xs font-semibold transition-all whitespace-nowrap',
                        active
                          ? VIOLET_GRADIENT_BTN
                          : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-white',
                      )}
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="rounded-2xl border border-zinc-200/80 bg-zinc-50/90 p-4 dark:border-white/[0.07] dark:bg-[#111116]">
              <p className="text-[13px] font-semibold text-zinc-950 dark:text-white">
                Chat Background Theme
              </p>
              <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-2xl border border-zinc-200/80 bg-white p-1 dark:border-white/[0.08] dark:bg-black">
                {(
                  [
                    { id: 'default', label: 'Default Clean' },
                    { id: 'pitch_dark', label: 'Pitch Black' },
                    { id: 'soft_mint', label: 'Soft Mint' },
                    { id: 'warm_slate', label: 'Warm Paper' },
                  ] as const
                ).map((opt) => {
                  const active = chatSettings.chatWallpaper === opt.id
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateChatSetting('chatWallpaper', opt.id)}
                      className={cn(
                        'h-9 rounded-xl px-2.5 text-xs font-semibold transition-all whitespace-nowrap',
                        active
                          ? VIOLET_GRADIENT_BTN
                          : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-white',
                      )}
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>
            </div>
          </section>

          {/* 3. Keyboard, Sound & Media */}
          <section className="space-y-2.5">
            <h4 className="px-1 text-xs font-semibold text-zinc-500 dark:text-zinc-400">
              Keyboard, Sound &amp; Media
            </h4>

            <div
              onClick={() => onUpdateChatSetting('enterToSend', !chatSettings.enterToSend)}
              className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-zinc-200/80 bg-zinc-50/90 p-3.5 transition-colors hover:bg-zinc-100 dark:border-white/[0.07] dark:bg-[#111116] dark:hover:bg-[#181820]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-zinc-200/75 text-zinc-700 dark:bg-white/[0.07] dark:text-zinc-300">
                  <CornerDownLeft className="size-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-zinc-950 dark:text-white">
                    Enter Key Sends Message
                  </p>
                  <p className="mt-0.5 text-[11.5px] leading-snug text-zinc-500 dark:text-zinc-400">
                    Pressing Enter immediately sends your message
                  </p>
                </div>
              </div>
              <MessengerSwitch
                checked={chatSettings.enterToSend}
                onChange={(next) => onUpdateChatSetting('enterToSend', next)}
                ariaLabel="Enter key sends message"
              />
            </div>

            <div
              onClick={() => onUpdateChatSetting('soundEffects', !chatSettings.soundEffects)}
              className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-zinc-200/80 bg-zinc-50/90 p-3.5 transition-colors hover:bg-zinc-100 dark:border-white/[0.07] dark:bg-[#111116] dark:hover:bg-[#181820]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-zinc-200/75 text-zinc-700 dark:bg-white/[0.07] dark:text-zinc-300">
                  <Volume2 className="size-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-zinc-950 dark:text-white">
                    Message Sound Effects
                  </p>
                  <p className="mt-0.5 text-[11.5px] leading-snug text-zinc-500 dark:text-zinc-400">
                    Play a subtle tone when sending messages
                  </p>
                </div>
              </div>
              <MessengerSwitch
                checked={chatSettings.soundEffects}
                onChange={(next) => onUpdateChatSetting('soundEffects', next)}
                ariaLabel="Message sound effects"
              />
            </div>

            <div className="rounded-2xl border border-zinc-200/80 bg-zinc-50/90 p-4 dark:border-white/[0.07] dark:bg-[#111116]">
              <p className="text-[13px] font-semibold text-zinc-950 dark:text-white">
                Default Photo Upload Quality
              </p>
              <p className="mt-0.5 text-[11.5px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                Choose default quality when sharing photos in chats
              </p>
              <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-2xl border border-zinc-200/80 bg-white p-1 dark:border-white/[0.08] dark:bg-black">
                {(
                  [
                    { id: 'standard', label: 'Standard' },
                    { id: 'hd', label: 'HD Quality' },
                  ] as const
                ).map((opt) => {
                  const active = chatSettings.defaultImageQuality === opt.id
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateChatSetting('defaultImageQuality', opt.id)}
                      className={cn(
                        'h-9 rounded-xl px-3 text-xs font-semibold transition-all whitespace-nowrap',
                        active
                          ? VIOLET_GRADIENT_BTN
                          : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-white',
                      )}
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>
            </div>
          </section>

          {/* 4. Device Storage, Web Sync & Backup */}
          <section className="space-y-2.5">
            <h4 className="px-1 text-xs font-semibold text-zinc-500 dark:text-zinc-400">
              Device Storage, Web Sync &amp; Backup
            </h4>

            {/* On-Device IndexedDB Storage Summary */}
            <div className="space-y-3.5 rounded-2xl border border-zinc-200/80 bg-zinc-50/90 p-4 dark:border-white/[0.07] dark:bg-[#111116]">
              <div className="flex items-center gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-violet-500/12 text-violet-600 dark:bg-violet-500/18 dark:text-violet-300">
                  <HardDrive className="size-4" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold text-zinc-950 dark:text-white">
                    Saved on This Device ·{' '}
                    <span className="font-mono tabular-nums text-violet-600 dark:text-violet-300">
                      {formatStorageBytes(storageStats?.totalBytes ?? 0)}
                    </span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                    {storageStats?.totalMessages ?? 0} messages ·{' '}
                    {storageStats?.totalMediaCount ?? 0} media · Cloud {CLOUD_MEDIA_RETENTION_DAYS}d
                    media / {CLOUD_TEXT_RETENTION_DAYS}d text
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 divide-x divide-zinc-200/80 rounded-xl border border-zinc-200/80 bg-white py-2.5 text-center dark:divide-white/[0.08] dark:border-white/[0.08] dark:bg-black">
                <div className="px-2">
                  <p className="text-[10.5px] text-zinc-500 dark:text-zinc-400">Photos</p>
                  <p className="mt-0.5 font-mono text-xs font-bold text-zinc-950 tabular-nums dark:text-white">
                    {formatStorageBytes(storageStats?.imagesBytes ?? 0)}
                  </p>
                </div>
                <div className="px-2">
                  <p className="text-[10.5px] text-zinc-500 dark:text-zinc-400">Voice</p>
                  <p className="mt-0.5 font-mono text-xs font-bold text-zinc-950 tabular-nums dark:text-white">
                    {formatStorageBytes(storageStats?.voiceBytes ?? 0)}
                  </p>
                </div>
                <div className="px-2">
                  <p className="text-[10.5px] text-zinc-500 dark:text-zinc-400">Files &amp; Text</p>
                  <p className="mt-0.5 font-mono text-xs font-bold text-zinc-950 tabular-nums dark:text-white">
                    {formatStorageBytes(
                      (storageStats?.pdfBytes ?? 0) +
                        (storageStats?.otherMediaBytes ?? 0) +
                        (storageStats?.textBytes ?? 0),
                    )}
                  </p>
                </div>
              </div>

              {topMediaRooms.length > 0 && onClearRoomMedia && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                    Media by Chat (keeps text messages)
                  </p>
                  <div className="space-y-1.5">
                    {topMediaRooms.map((r) => (
                      <div
                        key={r.roomId}
                        className="flex items-center justify-between gap-2.5 rounded-xl border border-zinc-200/70 bg-white px-3 py-2 text-xs dark:border-white/[0.07] dark:bg-black"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-zinc-950 dark:text-white">
                            {roomTitleLookup?.[r.roomId] || r.roomId}
                          </p>
                          <p className="font-mono text-[10.5px] text-zinc-500 tabular-nums dark:text-zinc-400">
                            {r.mediaCount} media · {formatStorageBytes(r.mediaBytes)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onClearRoomMedia(r.roomId)}
                          className="shrink-0 rounded-lg border border-zinc-200 bg-zinc-100 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-800 transition-colors hover:bg-zinc-200 whitespace-nowrap dark:border-white/10 dark:bg-white/[0.08] dark:text-zinc-200 dark:hover:bg-white/15"
                        >
                          Clear Media
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {onClearAllCachedMedia && (storageStats?.totalMediaCount ?? 0) > 0 && (
                  <button
                    type="button"
                    onClick={onClearAllCachedMedia}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white px-3.5 text-xs font-semibold text-zinc-800 transition-colors hover:bg-zinc-100 dark:border-white/12 dark:bg-black dark:text-zinc-200 dark:hover:bg-white/[0.08]"
                  >
                    <Trash2 className="size-3.5 shrink-0 text-zinc-500 dark:text-zinc-400" aria-hidden="true" />
                    <span className="truncate">Free Device Media</span>
                  </button>
                )}
                {onRunCloudCleanupNow && (
                  <button
                    type="button"
                    disabled={cloudCleanupBusy}
                    onClick={onRunCloudCleanupNow}
                    className={cn(
                      'inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white px-3.5 text-xs font-semibold text-zinc-900 transition-colors hover:bg-zinc-100 disabled:opacity-60 dark:border-white/12 dark:bg-black dark:text-white dark:hover:bg-white/[0.08]',
                      !(onClearAllCachedMedia && (storageStats?.totalMediaCount ?? 0) > 0) &&
                        'sm:col-span-2',
                    )}
                  >
                    {cloudCleanupBusy ? (
                      <Loader2 className="size-3.5 shrink-0 animate-spin text-violet-500" aria-hidden="true" />
                    ) : (
                      <CloudOff className="size-3.5 shrink-0 text-violet-600 dark:text-violet-400" aria-hidden="true" />
                    )}
                    <span className="truncate">Clean Expired Cloud Media</span>
                  </button>
                )}
              </div>
            </div>

            {/* Phone ↔ Web Live Sync */}
            {(onRequestHistoryFromPhone || onPushHistoryToWeb) && (
              <div className="space-y-3 rounded-2xl border border-zinc-200/80 bg-zinc-50/90 p-4 dark:border-white/[0.07] dark:bg-[#111116]">
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-zinc-950 dark:text-white">
                    Phone ↔ Web History Sync
                  </p>
                  <p className="mt-0.5 text-[11.5px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                    Transfer older messages &amp; media from your phone to Web. Temporary cloud
                    relay clears right after sync.
                  </p>
                </div>

                <div
                  onClick={() => setIncludeMediaInTransfer((prev) => !prev)}
                  className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-zinc-200/70 bg-white px-3 py-2.5 dark:border-white/[0.07] dark:bg-black"
                >
                  <span className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                    Include photos &amp; voice notes
                  </span>
                  <MessengerSwitch
                    checked={includeMediaInTransfer}
                    onChange={setIncludeMediaInTransfer}
                    ariaLabel="Include photos and voice notes in sync and backup"
                  />
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {onRequestHistoryFromPhone && (
                    <button
                      type="button"
                      disabled={deviceSyncBusy}
                      onClick={() => onRequestHistoryFromPhone(includeMediaInTransfer)}
                      className={cn(
                        'inline-flex h-10 items-center justify-center gap-2 rounded-xl px-3.5 text-xs font-semibold transition-all disabled:opacity-60',
                        VIOLET_GRADIENT_BTN,
                      )}
                    >
                      {deviceSyncBusy ? (
                        <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden="true" />
                      ) : (
                        <Laptop className="size-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span className="truncate">Sync from Phone</span>
                    </button>
                  )}
                  {onPushHistoryToWeb && (
                    <button
                      type="button"
                      disabled={deviceSyncBusy}
                      onClick={() => onPushHistoryToWeb(includeMediaInTransfer)}
                      className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white px-3.5 text-xs font-semibold text-zinc-900 transition-colors hover:bg-zinc-100 disabled:opacity-60 dark:border-white/12 dark:bg-black dark:text-white dark:hover:bg-white/[0.08]"
                    >
                      <Smartphone className="size-3.5 shrink-0 text-violet-600 dark:text-violet-400" aria-hidden="true" />
                      <span className="truncate">Push Phone to Web</span>
                    </button>
                  )}
                </div>

                {deviceSyncStatusText && (
                  <p className="flex items-center gap-2 rounded-xl border border-violet-500/25 bg-violet-500/10 px-3 py-2 text-[11.5px] font-medium text-violet-700 dark:text-violet-300">
                    <RefreshCw
                      className={cn('size-3.5 shrink-0', deviceSyncBusy && 'animate-spin')}
                      aria-hidden="true"
                    />
                    <span>{deviceSyncStatusText}</span>
                  </p>
                )}
              </div>
            )}

            {/* Local File Backup & Restore */}
            {(onDownloadBackup || onRestoreBackupFile) && (
              <div className="space-y-3 rounded-2xl border border-zinc-200/80 bg-zinc-50/90 p-4 dark:border-white/[0.07] dark:bg-[#111116]">
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-zinc-950 dark:text-white">
                    Local Chat Backup &amp; Restore
                  </p>
                  <p className="mt-0.5 text-[11.5px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                    Export a backup file to your device so you never lose messages when switching
                    phones.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {onDownloadBackup && (
                    <button
                      type="button"
                      onClick={() => onDownloadBackup(includeMediaInTransfer)}
                      className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white px-3 text-xs font-semibold text-zinc-900 transition-colors hover:bg-zinc-100 dark:border-white/12 dark:bg-black dark:text-white dark:hover:bg-white/[0.08]"
                    >
                      <Download className="size-3.5 shrink-0 text-violet-600 dark:text-violet-400" aria-hidden="true" />
                      <span className="truncate">Download</span>
                    </button>
                  )}
                  {onRestoreBackupFile && (
                    <>
                      <input
                        ref={backupFileInputRef}
                        type="file"
                        accept=".json,application/json"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0]
                          if (file) onRestoreBackupFile(file)
                          e.target.value = ''
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => backupFileInputRef.current?.click()}
                        className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white px-3 text-xs font-semibold text-zinc-900 transition-colors hover:bg-zinc-100 dark:border-white/12 dark:bg-black dark:text-white dark:hover:bg-white/[0.08]"
                      >
                        <Upload className="size-3.5 shrink-0 text-violet-600 dark:text-violet-400" aria-hidden="true" />
                        <span className="truncate">Restore</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* 5. Chat History Management */}
          <section className="space-y-2.5">
            <h4 className="px-1 text-xs font-semibold text-zinc-500 dark:text-zinc-400">
              Chat History Management
            </h4>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onClearCurrentChat}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-xs font-semibold text-zinc-900 transition-colors hover:bg-zinc-100 dark:border-white/10 dark:bg-[#111116] dark:text-white dark:hover:bg-[#181820]"
              >
                <Trash2 className="size-3.5 shrink-0 text-zinc-500 dark:text-zinc-400" aria-hidden="true" />
                <span className="truncate">Clear This Chat</span>
              </button>

              <button
                type="button"
                onClick={onClearAllChats}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 text-xs font-semibold text-rose-600 transition-colors hover:bg-rose-500/18 dark:text-rose-400"
              >
                <Trash2 className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">Clear All Chats</span>
              </button>
            </div>

            {settingsToast && (
              <p className="rounded-xl border border-violet-500/25 bg-violet-500/10 px-3.5 py-2.5 text-xs font-semibold text-violet-700 dark:text-violet-300">
                {settingsToast}
              </p>
            )}
          </section>
        </div>

        {/* Sticky Footer */}
        <div className="flex shrink-0 items-center justify-end border-t border-zinc-200/80 bg-zinc-50/90 px-5 py-3.5 dark:border-white/[0.08] dark:bg-black/80">
          <button
            type="button"
            onClick={onClose}
            className={cn(
              'h-10 rounded-xl px-6 text-xs font-bold transition-all whitespace-nowrap',
              VIOLET_GRADIENT_BTN,
            )}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  )
}
