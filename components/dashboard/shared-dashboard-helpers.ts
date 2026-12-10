import {
  ensureCleanLaunchStorage,
  saveStudentLeaveRecordsLocalAndSync,
} from '@/components/dashboard/data'
import type { KitabCategory } from '@/components/dashboard/digital-library'
import type { SavedLeaveEntry } from '@/components/dashboard/leave-register'

export const LOCAL_UPLOADS_STORAGE_KEY = 'ics_digital_library_uploads_v1'

export const KITAB_CATEGORY_LABELS: Record<KitabCategory, string> = {
  fiqh: 'Fiqh & Usul (الْفِقْهُ وَأُصُولُهُ)',
  hadith: 'Hadith Studies (الْحَدِيثُ الشَّرِيفُ)',
  tafsir: 'Tafsir & Ulum (التَّفْسِيرُ وَعُلُومُ الْقُرْآنِ)',
  aqeedah: 'Aqeedah & Tasawwuf (الْعَقِيدَةُ وَالتَّصَوُّفُ)',
  nahw: 'Nahw & Sarf (النَّحْوُ وَالصَّرْفُ)',
  history: "History & Da'wa (التَّارِيخُ وَالدَّعْوَةُ)",
}

export function sanitizeDashboardId(raw: string, fallback = 'student'): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120) || fallback
}

export function getTodayDateString(): string {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function formatNowParts(): { dateString: string; timeString: string } {
  const d = new Date()
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  const day = String(d.getDate()).padStart(2, '0')
  const month = months[d.getMonth()]
  const year = d.getFullYear()
  const hours24 = d.getHours()
  const period = hours24 >= 12 ? 'PM' : 'AM'
  const hours12 = String(hours24 % 12 || 12).padStart(2, '0')
  const minutes = String(d.getMinutes()).padStart(2, '0')
  return {
    dateString: `${day} ${month} ${year}`,
    timeString: `${hours12}:${minutes} ${period}`,
  }
}

export function loadStudentLeaveEntriesFromStorage(studentId: string): SavedLeaveEntry[] {
  if (typeof window === 'undefined') return []
  try {
    ensureCleanLaunchStorage()
    const safeId = sanitizeDashboardId(studentId, `item_${Date.now()}`)
    const raw = window.localStorage.getItem(`ics_leave_records_v2_${safeId}`)
    if (!raw) return []
    const parsed = JSON.parse(raw) as SavedLeaveEntry[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function saveStudentLeaveEntriesToStorage(
  studentId: string,
  entries: SavedLeaveEntry[],
  maxEntries?: number,
) {
  if (typeof window === 'undefined') return
  try {
    ensureCleanLaunchStorage()
    const payload = typeof maxEntries === 'number' ? entries.slice(0, maxEntries) : entries
    saveStudentLeaveRecordsLocalAndSync(studentId, payload)
  } catch {
    // Ignore storage quota errors
  }
}
