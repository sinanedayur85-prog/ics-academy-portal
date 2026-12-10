'use client'

import type { FormEvent, RefObject } from 'react'
import {
  BookMarked,
  CalendarClock,
  CalendarDays,
  Download,
  FileUp,
  Globe,
  Library,
  Printer,
  Upload,
} from 'lucide-react'
import {
  CLASS_USTHADS,
  getActiveSemester,
  type PrincipalProfile,
  type Student,
} from '@/components/dashboard/data'
import {
  DigitalLibrary,
  type DigitalKitabItem,
  type KitabCategory,
} from '@/components/dashboard/digital-library'
import { ExamResultCard } from '@/components/dashboard/exam-result-card'
import { getPdfBlobPageCount } from '@/components/dashboard/kitab-pdf-viewer'
import { LibraryBooks } from '@/components/dashboard/library-books'
import { Panel } from '@/components/dashboard/panel'
import { Timetable } from '@/components/dashboard/timetable'
import { Button } from '@/components/ui/button'
import { DeleteActionMenu } from '@/components/ui/delete-action-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ThemeSelect } from '@/components/ui/theme-select'
import { cn } from '@/lib/utils'

export type PrincipalLibrarySubTab = 'library' | 'digital-library' | 'timetable' | 'exam-results'

export interface PrincipalLibraryHubProps {
  principal: PrincipalProfile
  librarySubTab: PrincipalLibrarySubTab
  onSelectLibrarySubTab: (tab: PrincipalLibrarySubTab) => void
  selectedClassName: string
  onSelectClassName: (className: string) => void
  selectedClassRepresentativeStudent: Student
  localKitabUploads: DigitalKitabItem[]
  kitabTitle: string
  kitabArabicTitle: string
  kitabAuthor: string
  kitabCategory: KitabCategory
  kitabBatchLabel: string
  kitabPages: string
  kitabSummary: string
  uploadingKitab: boolean
  kitabStatusMsg: string | null
  fileInputRef: RefObject<HTMLInputElement | null>
  activeSemesterToast: string | null
  timetablePdfBusy: string | null
  onKitabTitleChange: (val: string) => void
  onKitabArabicTitleChange: (val: string) => void
  onKitabAuthorChange: (val: string) => void
  onKitabCategoryChange: (val: KitabCategory) => void
  onKitabBatchLabelChange: (val: string) => void
  onKitabPagesChange: (val: string) => void
  onKitabSummaryChange: (val: string) => void
  onSelectedPdfFileChange: (file: File | null) => void
  onUploadKitabPdf: (e: FormEvent) => void
  onDeleteUploadedKitab: (id: string) => void
  onSwitchActiveSemester: (sem: 1 | 2) => void
  onOpenTimetableEditor: () => void
  onTimetableExport: (scope: 'all' | 'class', mode: 'download' | 'print') => void
}

export function PrincipalLibraryHub({
  principal,
  librarySubTab,
  onSelectLibrarySubTab,
  selectedClassName,
  onSelectClassName,
  selectedClassRepresentativeStudent,
  localKitabUploads,
  kitabTitle,
  kitabArabicTitle,
  kitabAuthor,
  kitabCategory,
  kitabBatchLabel,
  kitabPages,
  kitabSummary,
  uploadingKitab,
  kitabStatusMsg,
  fileInputRef,
  activeSemesterToast,
  timetablePdfBusy,
  onKitabTitleChange,
  onKitabArabicTitleChange,
  onKitabAuthorChange,
  onKitabCategoryChange,
  onKitabBatchLabelChange,
  onKitabPagesChange,
  onKitabSummaryChange,
  onSelectedPdfFileChange,
  onUploadKitabPdf,
  onDeleteUploadedKitab,
  onSwitchActiveSemester,
  onOpenTimetableEditor,
  onTimetableExport,
}: PrincipalLibraryHubProps) {
  return (
    <div className="flex flex-col gap-5">
      {/* 4-Interface Switcher matching Student Library Layout */}
      <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-card p-1.5 sm:grid-cols-4">
        {(
          [
            { id: 'library', label: 'Library', icon: BookMarked },
            { id: 'digital-library', label: 'Digital Kitabs', icon: Library },
            { id: 'timetable', label: 'Time Table', icon: CalendarDays },
            { id: 'exam-results', label: 'Exam Results', icon: Globe },
          ] as const
        ).map((sub) => {
          const active = librarySubTab === sub.id
          return (
            <button
              key={sub.id}
              type="button"
              onClick={() => onSelectLibrarySubTab(sub.id)}
              className={cn(
                'flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2.5 text-xs font-semibold transition-all active:scale-[0.98]',
                active
                  ? 'bg-[#0095F6] text-white'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              <sub.icon className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{sub.label}</span>
            </button>
          )
        })}
      </div>

      {librarySubTab === 'library' && (
        <LibraryBooks
          canEdit
          actorId={`principal-${principal.usthadId || 'principal'}`}
          actorName={principal.name}
        />
      )}

      {librarySubTab === 'digital-library' && (
        <div className="flex flex-col gap-6">
          <Panel
            id="principal-kitab-uploader"
            eyebrow="Library"
            title="Upload Kitab"
            icon={FileUp}
          >
            <form onSubmit={onUploadKitabPdf} className="flex flex-col gap-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="pr-kitab-title" className="text-xs">
                    Kitab Title
                  </Label>
                  <Input
                    id="pr-kitab-title"
                    required
                    value={kitabTitle}
                    onChange={(e) => onKitabTitleChange(e.target.value)}
                    placeholder="e.g. Fathul Mueen Sharh Qurrathul Ain"
                    className="h-10 rounded-xl text-xs"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="pr-kitab-arabic" className="text-xs">
                    Arabic Title (Optional)
                  </Label>
                  <Input
                    id="pr-kitab-arabic"
                    value={kitabArabicTitle}
                    onChange={(e) => onKitabArabicTitleChange(e.target.value)}
                    placeholder="فتح المعين بشرح قرة العين"
                    className="h-10 rounded-xl text-xs"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="pr-kitab-author" className="text-xs">
                    Author / Scholar
                  </Label>
                  <Input
                    id="pr-kitab-author"
                    required
                    value={kitabAuthor}
                    onChange={(e) => onKitabAuthorChange(e.target.value)}
                    placeholder="e.g. Sheikh Zainudheen Makhdoom II"
                    className="h-10 rounded-xl text-xs"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-4">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="pr-kitab-cat" className="text-xs">
                    Subject Category
                  </Label>
                  <ThemeSelect
                    id="pr-kitab-cat"
                    value={kitabCategory}
                    onChange={(e) => onKitabCategoryChange(e.target.value as KitabCategory)}
                    className="h-10 rounded-xl border border-input bg-background px-3 text-xs font-semibold text-foreground"
                  >
                    <option value="fiqh">Fiqh &amp; Usul (الْفِقْهُ وَأُصُولُهُ)</option>
                    <option value="hadith">Hadith Studies (الْحَدِيثُ الشَّرِيفُ)</option>
                    <option value="tafsir">Tafsir &amp; Ulum (التَّفْسِيرُ وَعُلُومُ الْقُرْآنِ)</option>
                    <option value="aqeedah">Aqeedah &amp; Tasawwuf (الْعَقِيدَةُ وَالتَّصَوُّفُ)</option>
                    <option value="nahw">Nahw &amp; Sarf (النَّحْوُ وَالصَّرْفُ)</option>
                    <option value="history">History &amp; Da&apos;wa (التَّارِيخُ وَالدَّعْوَةُ)</option>
                  </ThemeSelect>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="pr-kitab-batch" className="text-xs">
                    Target Class
                  </Label>
                  <ThemeSelect
                    id="pr-kitab-batch"
                    value={kitabBatchLabel}
                    onChange={(e) => onKitabBatchLabelChange(e.target.value)}
                    className="h-10 rounded-xl border border-input bg-background px-3 text-xs font-semibold text-foreground"
                  >
                    <option value="All Classes">All Classes</option>
                    {CLASS_USTHADS.map((u) => (
                      <option key={u.className} value={u.fullClassLabel}>
                        {u.fullClassLabel}
                      </option>
                    ))}
                  </ThemeSelect>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="pr-kitab-pages" className="text-xs">
                    Pages
                  </Label>
                  <Input
                    id="pr-kitab-pages"
                    type="number"
                    value={kitabPages}
                    onChange={(e) => onKitabPagesChange(e.target.value)}
                    className="h-10 rounded-xl font-mono text-xs tabular-nums"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="pr-kitab-file" className="text-xs">
                    Attach PDF File (Optional)
                  </Label>
                  <Input
                    ref={fileInputRef}
                    id="pr-kitab-file"
                    type="file"
                    accept="application/pdf,.pdf"
                    onChange={(e) => {
                      const file = e.target.files?.[0] ?? null
                      onSelectedPdfFileChange(file)
                      if (file) {
                        void getPdfBlobPageCount(file).then((count) => {
                          if (count) onKitabPagesChange(String(count))
                        })
                      }
                    }}
                    className="h-10 rounded-xl text-xs"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="pr-kitab-summary" className="text-xs">
                  Kitab Description &amp; Study Notes
                </Label>
                <Input
                  id="pr-kitab-summary"
                  required
                  value={kitabSummary}
                  onChange={(e) => onKitabSummaryChange(e.target.value)}
                  placeholder="Brief syllabus overview and chapters covered..."
                  className="h-10 rounded-xl text-xs"
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                {kitabStatusMsg ? (
                  <span className="text-xs font-semibold text-emerald-600 dark:text-lime">
                    {kitabStatusMsg}
                  </span>
                ) : (
                  <span className="text-xs text-muted-foreground">
                    Instantly available in Student, Class Leader &amp; Usthad Digital Libraries
                  </span>
                )}
                <Button
                  type="submit"
                  disabled={
                    uploadingKitab ||
                    !kitabTitle.trim() ||
                    !kitabAuthor.trim() ||
                    !kitabSummary.trim()
                  }
                  className="rounded-full px-6 text-xs font-semibold disabled:opacity-50"
                >
                  <Upload className="mr-1.5 size-3.5" aria-hidden="true" />
                  {uploadingKitab ? 'Uploading Kitab...' : 'Add Kitab to Digital Library'}
                </Button>
              </div>
            </form>

            {localKitabUploads.length > 0 && (
              <div className="mt-5 border-t border-border/40 pt-4">
                <h4 className="mb-2 text-xs font-bold tracking-wider text-muted-foreground uppercase">
                  Uploaded Custom Kitabs ({localKitabUploads.length})
                </h4>
                <div className="grid gap-2 sm:grid-cols-2">
                  {localKitabUploads.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 rounded-2xl bg-muted/45 p-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-foreground">{item.title}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {item.author} • {item.classBatch}
                        </p>
                      </div>
                      <DeleteActionMenu
                        ariaLabel={`Options for ${item.title}`}
                        onConfirmDelete={() => onDeleteUploadedKitab(item.id)}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Panel>

          <DigitalLibrary student={selectedClassRepresentativeStudent} />
        </div>
      )}

      {librarySubTab === 'timetable' && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-3 rounded-2xl bg-card p-3">
            {/* Live Campus-Wide Active Semester Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/40 pb-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-foreground">Active Semester:</span>
                <div className="inline-flex rounded-full bg-muted/70 p-0.5 dark:bg-[#141A1F]">
                  {([1, 2] as const).map((sem) => {
                    const isCurrent = getActiveSemester() === sem
                    return (
                      <button
                        key={sem}
                        type="button"
                        onClick={() => {
                          if (!isCurrent) onSwitchActiveSemester(sem)
                        }}
                        className={cn(
                          'rounded-full px-3.5 py-1 text-xs font-bold transition-all active:scale-95',
                          isCurrent
                            ? 'bg-[#0095F6] text-white'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        Sem {sem}
                      </button>
                    )
                  })}
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenTimetableEditor}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#0095F6]/15 px-3.5 py-1.5 text-xs font-semibold text-[#0077CC] transition-colors hover:bg-[#0095F6]/25 dark:text-[#0095F6]"
              >
                <CalendarClock className="size-3.5" aria-hidden="true" />
                <span>Edit Timetable</span>
              </button>
            </div>

            {activeSemesterToast && (
              <p className="rounded-xl bg-emerald-500/12 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                {activeSemesterToast}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-1.5">
              {CLASS_USTHADS.map((u) => {
                const active = selectedClassName === u.className
                return (
                  <button
                    key={u.className}
                    type="button"
                    onClick={() => onSelectClassName(u.className)}
                    className={cn(
                      'rounded-full px-3 py-1.5 text-xs font-semibold transition-all active:scale-95',
                      active
                        ? 'bg-[#0095F6] text-white'
                        : 'bg-muted text-muted-foreground hover:text-foreground dark:bg-[#141A1F]',
                    )}
                  >
                    {u.className}
                  </button>
                )
              })}
            </div>

            {/* A4 Landscape 100% Vector PDF & Print Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/40 pt-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  disabled={timetablePdfBusy !== null}
                  onClick={() => onTimetableExport('all', 'download')}
                  className="h-8 rounded-full bg-[#0095F6] px-3.5 text-xs font-semibold text-white hover:bg-[#0077CC]"
                >
                  <Download className="mr-1.5 size-3.5" aria-hidden="true" />
                  {timetablePdfBusy === 'all_download' ? 'Generating...' : 'All Classes PDF'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={timetablePdfBusy !== null}
                  onClick={() => onTimetableExport('all', 'print')}
                  className="h-8 rounded-full px-3 text-xs font-semibold"
                >
                  <Printer className="mr-1.5 size-3.5" aria-hidden="true" />
                  {timetablePdfBusy === 'all_print' ? 'Preparing...' : 'Print All'}
                </Button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={timetablePdfBusy !== null}
                  onClick={() => onTimetableExport('class', 'download')}
                  className="h-8 rounded-full px-3 text-xs font-semibold"
                >
                  <Download className="mr-1.5 size-3.5" aria-hidden="true" />
                  {timetablePdfBusy === 'class_download' ? '...' : `${selectedClassName} PDF`}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={timetablePdfBusy !== null}
                  onClick={() => onTimetableExport('class', 'print')}
                  className="h-8 rounded-full px-2.5 text-xs font-semibold"
                  title={`Print Class ${selectedClassName} Timetable`}
                >
                  <Printer className="mr-1 size-3.5" aria-hidden="true" />
                  Print
                </Button>
              </div>
            </div>
          </div>

          <Timetable student={selectedClassRepresentativeStudent} />
        </div>
      )}

      {librarySubTab === 'exam-results' && <ExamResultCard />}
    </div>
  )
}
