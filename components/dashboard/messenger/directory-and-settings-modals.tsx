'use client'

import { Search, Settings, Star, Trash2, Volume2, X } from 'lucide-react'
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
import type { ChatUserSettings, MessengerRole } from '@/components/dashboard/messenger/types'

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
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl bg-card shadow-2xl dark:bg-[#0B1014]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 pb-3 pt-5">
          <div>
            <h3 className="font-display text-base font-bold text-foreground">
              Start Direct Chat (Usthads &amp; Students)
            </h3>
            <p className="text-xs text-muted-foreground">
              Select any Usthad or Student from any class to open a 1-to-1 chat
            </p>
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
              placeholder="Search any Usthad or Student by name or class..."
              className="h-10 w-full rounded-full border-0 bg-muted pl-9 pr-4 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none dark:bg-[#141A1F]"
            />
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 pb-5">
          {matchingUsthads.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Teaching &amp; Class Usthads ({matchingUsthads.length})
              </p>
              <div className="grid gap-1.5">
                {matchingUsthads.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => onSelectDirectRoom(makeDirectRoomId(actorId, u.id))}
                    className="flex items-center justify-between rounded-2xl bg-muted/60 px-3.5 py-2.5 text-left transition-colors hover:bg-muted dark:bg-[#141A1F] dark:hover:bg-[#1C2329]"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {u.avatarUrl ? (
                        <img
                          src={u.avatarUrl}
                          alt={u.name}
                          className="size-8 shrink-0 rounded-full object-cover object-top"
                        />
                      ) : null}
                      <p className="truncate text-xs font-bold text-foreground">{u.name}</p>
                    </div>
                    <span className="rounded-full bg-[#0095F6]/15 px-3 py-1 text-[10px] font-bold text-[#0077CC] dark:text-[#0095F6]">
                      Message
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Students ({matchingStudents.length})
              </p>
              <ThemeSelect
                value={studentBatchFilter}
                onChange={(e) => onBatchFilterChange(e.target.value)}
                className="h-8 rounded-full border-0 bg-muted px-3 text-[11px] font-semibold dark:bg-[#141A1F]"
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
                    className="flex items-center justify-between rounded-2xl bg-muted/60 px-3.5 py-2.5 text-left transition-colors hover:bg-muted dark:bg-[#141A1F] dark:hover:bg-[#1C2329]"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {st.avatarUrl ? (
                        <img
                          src={st.avatarUrl}
                          alt={messengerStudentName}
                          className="size-8 shrink-0 rounded-full object-cover object-top"
                        />
                      ) : (
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#0095F6]/15 font-poppins text-[11px] font-bold text-[#0077CC] dark:text-[#0095F6]">
                          {getMessengerAvatarText(messengerStudentName)}
                        </span>
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-foreground">
                          {messengerStudentName}
                        </p>
                        <p className="truncate text-[10px] text-muted-foreground">
                          Class {st.className} •{' '}
                          <span className="font-mono tabular-nums">{st.admissionNo}</span>
                        </p>
                      </div>
                    </div>
                    <span className="rounded-full bg-[#0095F6]/15 px-3 py-1 text-[10px] font-bold text-[#0077CC] dark:text-[#0095F6]">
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
  onClose,
  onChatNameInputChange,
  onSaveOwnChatDisplayName,
  onOpenStarred,
  onUpdateChatSetting,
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
  onClose: () => void
  onChatNameInputChange: (val: string) => void
  onSaveOwnChatDisplayName: (val: string) => void
  onOpenStarred: () => void
  onUpdateChatSetting: <K extends keyof ChatUserSettings>(
    key: K,
    value: ChatUserSettings[K],
  ) => void
  onClearCurrentChat: () => void
  onClearAllChats: () => void
}) {
  void actorId
  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl bg-card shadow-2xl dark:bg-[#0B1014]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 pb-3 pt-5">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-full bg-[#0095F6]/15 text-[#0077CC] dark:text-[#0095F6]">
              <Settings className="size-4.5" aria-hidden="true" />
            </span>
            <div>
              <h3 className="font-poppins text-base font-bold text-foreground">Chat Settings</h3>
              <p className="text-xs text-muted-foreground">
                Privacy, display, font size &amp; chat history controls
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Chat Settings"
            className="flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground dark:hover:bg-[#1C2329]"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 pb-5 pt-2">
          <div className="space-y-3 rounded-2xl bg-muted/60 p-3.5 dark:bg-[#141A1F]">
            <div className="min-w-0">
              <p className="text-xs font-bold text-foreground">
                My Chat Display Name (Chats Only)
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Everyone sees this name in Chats. Your official academy name stays unchanged.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={settingsChatNameInput}
                onChange={(e) => onChatNameInputChange(e.target.value)}
                maxLength={48}
                placeholder={formatMessengerDisplayName(actorName, actorRole)}
                className="h-9 flex-1 rounded-xl bg-background px-3 text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-[#0095F6] dark:bg-black"
              />
              <button
                type="button"
                onClick={() => onSaveOwnChatDisplayName(settingsChatNameInput)}
                className="h-9 rounded-xl bg-[#0095F6] px-3.5 text-xs font-bold text-white transition-colors hover:bg-[#0084DC]"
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
                className="text-[11px] font-semibold text-rose-500 hover:underline"
              >
                Reset to official name ({formatMessengerDisplayName(actorName, actorRole)})
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenStarred}
            className="flex w-full items-center justify-between gap-3 rounded-2xl bg-muted/60 p-3.5 text-left transition-colors hover:bg-muted dark:bg-[#141A1F] dark:hover:bg-[#1C2329]"
          >
            <div className="flex items-center gap-3">
              <span className="flex size-9 items-center justify-center rounded-full bg-amber-500/15 text-amber-500">
                <Star className="size-4" aria-hidden="true" />
              </span>
              <div>
                <p className="text-xs font-bold text-foreground">Starred Messages</p>
                <p className="text-[11px] text-muted-foreground">
                  {starredCount === 0
                    ? 'No saved messages yet'
                    : `${starredCount} saved ${starredCount === 1 ? 'message' : 'messages'} synced across devices`}
                </p>
              </div>
            </div>
            <span className="rounded-full bg-[#0095F6]/15 px-3 py-1 text-[11px] font-semibold text-[#0077CC] dark:text-[#0095F6]">
              View
            </span>
          </button>

          <div className="space-y-2.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              1. Privacy &amp; Presence
            </p>

            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl bg-muted/60 p-3.5 transition-colors hover:bg-muted dark:bg-[#141A1F] dark:hover:bg-[#1C2329]">
              <div className="min-w-0">
                <p className="text-xs font-bold text-foreground">
                  Show Online &amp; Last Seen Status
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Display &ldquo;online&rdquo; in the chat header only while actively using the app
                </p>
              </div>
              <input
                type="checkbox"
                checked={chatSettings.showOnlineStatus}
                onChange={(e) => onUpdateChatSetting('showOnlineStatus', e.target.checked)}
                className="size-4 shrink-0 accent-[#0095F6]"
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl bg-muted/60 p-3.5 transition-colors hover:bg-muted dark:bg-[#141A1F] dark:hover:bg-[#1C2329]">
              <div className="min-w-0">
                <p className="text-xs font-bold text-foreground">Read Receipts / Blue Ticks</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Show blue double ticks when messages are opened and read
                </p>
              </div>
              <input
                type="checkbox"
                checked={chatSettings.sendReadReceipts}
                onChange={(e) => onUpdateChatSetting('sendReadReceipts', e.target.checked)}
                className="size-4 shrink-0 accent-[#0095F6]"
              />
            </label>
          </div>

          <div className="space-y-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              2. Appearance &amp; Font
            </p>

            <div className="rounded-2xl bg-muted/60 p-3.5 dark:bg-[#141A1F]">
              <p className="text-xs font-bold text-foreground">Message Font Size</p>
              <div className="mt-2.5 grid grid-cols-3 gap-2">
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
                        'rounded-full px-2.5 py-2 text-xs font-semibold transition-all active:scale-[0.98]',
                        active
                          ? 'bg-[#0095F6] text-white'
                          : 'bg-card text-muted-foreground hover:text-foreground dark:bg-[#0B1014] dark:hover:bg-[#1C2329]',
                      )}
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="rounded-2xl bg-muted/60 p-3.5 dark:bg-[#141A1F]">
              <p className="text-xs font-bold text-foreground">Chat Background Theme</p>
              <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {(
                  [
                    { id: 'default', label: 'Default Clean' },
                    { id: 'pitch_dark', label: 'Pitch Dark / Slate' },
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
                        'rounded-full px-2.5 py-2 text-[11px] font-semibold transition-all active:scale-[0.98]',
                        active
                          ? 'bg-[#0095F6] text-white'
                          : 'bg-card text-muted-foreground hover:text-foreground dark:bg-[#0B1014] dark:hover:bg-[#1C2329]',
                      )}
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              3. Keyboard &amp; Sound
            </p>

            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl bg-muted/60 p-3.5 transition-colors hover:bg-muted dark:bg-[#141A1F] dark:hover:bg-[#1C2329]">
              <div className="min-w-0">
                <p className="text-xs font-bold text-foreground">Enter Key Sends Message</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Pressing Enter on the keyboard immediately sends the message
                </p>
              </div>
              <input
                type="checkbox"
                checked={chatSettings.enterToSend}
                onChange={(e) => onUpdateChatSetting('enterToSend', e.target.checked)}
                className="size-4 shrink-0 accent-[#0095F6]"
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl bg-muted/60 p-3.5 transition-colors hover:bg-muted dark:bg-[#141A1F] dark:hover:bg-[#1C2329]">
              <div className="flex min-w-0 items-center gap-2.5">
                <Volume2 className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-foreground">Message Sound Effects</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    Play a subtle notification sound when sending messages
                  </p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={chatSettings.soundEffects}
                onChange={(e) => onUpdateChatSetting('soundEffects', e.target.checked)}
                className="size-4 shrink-0 accent-[#0095F6]"
              />
            </label>

            <div className="rounded-2xl bg-muted/60 p-3.5 dark:bg-[#141A1F]">
              <p className="text-xs font-bold text-foreground">Default Photo Upload Quality</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Choose default quality when sharing photos (you can also switch between Standard and
                HD on every photo)
              </p>
              <div className="mt-2.5 grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'standard', label: 'Standard quality' },
                    { id: 'hd', label: 'HD quality' },
                  ] as const
                ).map((opt) => {
                  const active = chatSettings.defaultImageQuality === opt.id
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateChatSetting('defaultImageQuality', opt.id)}
                      className={cn(
                        'rounded-full px-3 py-2 text-xs font-semibold transition-all active:scale-[0.98]',
                        active
                          ? 'bg-[#0095F6] text-white'
                          : 'bg-card text-muted-foreground hover:text-foreground dark:bg-[#0B1014] dark:hover:bg-[#1C2329]',
                      )}
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              4. Chat History Management
            </p>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onClearCurrentChat}
                className="inline-flex items-center gap-1.5 rounded-full bg-muted/80 px-4 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted dark:bg-[#141A1F] dark:hover:bg-[#1C2329]"
              >
                <Trash2 className="size-3.5 text-amber-500" aria-hidden="true" />
                <span>Clear Current Chat</span>
              </button>

              <button
                type="button"
                onClick={onClearAllChats}
                className="inline-flex items-center gap-1.5 rounded-full bg-red-500/15 px-4 py-2 text-xs font-semibold text-red-500 transition-colors hover:bg-red-500/25"
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
                <span>Clear All Chats</span>
              </button>
            </div>

            {settingsToast && (
              <p className="rounded-2xl bg-[#0095F6]/15 px-3.5 py-2 text-xs font-semibold text-[#0077CC] dark:text-[#0095F6]">
                {settingsToast}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end bg-muted/40 px-5 py-3.5 dark:bg-black/40">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-[#0095F6] px-6 py-2 text-xs font-bold text-white transition-all hover:bg-[#0084DC] active:scale-[0.98]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  )
}
