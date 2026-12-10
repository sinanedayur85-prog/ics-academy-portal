'use client'

import type { FormEvent, RefObject } from 'react'
import {
  BookMarked,
  CalendarDays,
  CloudUpload,
  Download,
  FileText,
  Globe,
  Library,
  Loader2,
  Printer,
} from 'lucide-react'
import {
  ALL_ACADEMY_CLASS_NAMES,
  doesUsthadMatchTeacherName,
  isHsMergedSchoolClass,
  isNonTeachingTimetableSlot,
  normalizeArabicTimetableText,
  sanitizeTimetableTeacher,
  students,
  type ClassSemesterTimetable,
  type ClassUsthad,
  type Student,
  type UsthadScheduledPeriodSlot,
} from '@/components/dashboard/data'
import {
  CURATED_KITABS,
  DigitalLibrary,
  type DigitalKitabItem,
  type KitabCategory,
} from '@/components/dashboard/digital-library'
import { ExamResultCard } from '@/components/dashboard/exam-result-card'
import { LibraryBooks } from '@/components/dashboard/library-books'
import { Panel, fieldClassName } from '@/components/dashboard/panel'
import { KITAB_CATEGORY_LABELS } from '@/components/dashboard/shared-dashboard-helpers'
import { Button } from '@/components/ui/button'
import { DeleteActionMenu } from '@/components/ui/delete-action-menu'
import { Label } from '@/components/ui/label'
import { ThemeSelect } from '@/components/ui/theme-select'
import { cn } from '@/lib/utils'

export type UsthadLibrarySubTab = 'library' | 'digital-library' | 'timetable' | 'exam-results'

export interface UsthadLibraryHubProps {
  visibleOnMobile: boolean
  librarySubTab: UsthadLibrarySubTab
  onSelectLibrarySubTab: (tab: UsthadLibrarySubTab) => void
  baseUsthad: ClassUsthad
  activeSemester: 1 | 2
  activeClassName: string
  selectedAttendancePeriodIndex: number
  allScheduledPeriods: UsthadScheduledPeriodSlot[]
  activeClassTimetable: ClassSemesterTimetable
  classStudents: Student[]
  localKitabUploads: DigitalKitabItem[]
  kitabTitle: string
  kitabArabicTitle: string
  kitabAuthor: string
  kitabCategory: KitabCategory
  kitabPages: string
  kitabLanguage: string
  kitabSummary: string
  uploadingKitab: boolean
  kitabStatusMsg: string | null
  fileInputRef: RefObject<HTMLInputElement | null>
  timetablePdfBusy: string | null
  onKitabTitleChange: (val: string) => void
  onKitabArabicTitleChange: (val: string) => void
  onKitabAuthorChange: (val: string) => void
  onKitabCategoryChange: (val: KitabCategory) => void
  onKitabPagesChange: (val: string) => void
  onKitabLanguageChange: (val: string) => void
  onKitabSummaryChange: (val: string) => void
  onSelectedPdfFileChange: (file: File | null) => void
  onUploadKitabPdf: (e: FormEvent) => void
  onDeleteUploadedKitab: (id: string) => void
  onTimetableExport: (scope: 'personal' | 'class', mode: 'download' | 'print') => void
  onMarkPeriodAttendance: (slot: UsthadScheduledPeriodSlot) => void
  onSelectClass: (className: string) => void
}

export function UsthadLibraryHub({
  visibleOnMobile,
  librarySubTab,
  onSelectLibrarySubTab,
  baseUsthad,
  activeSemester,
  activeClassName,
  selectedAttendancePeriodIndex,
  allScheduledPeriods,
  activeClassTimetable,
  classStudents,
  localKitabUploads,
  kitabTitle,
  kitabArabicTitle,
  kitabAuthor,
  kitabCategory,
  kitabPages,
  kitabLanguage,
  kitabSummary,
  uploadingKitab,
  kitabStatusMsg,
  fileInputRef,
  timetablePdfBusy,
  onKitabTitleChange,
  onKitabArabicTitleChange,
  onKitabAuthorChange,
  onKitabCategoryChange,
  onKitabPagesChange,
  onKitabLanguageChange,
  onKitabSummaryChange,
  onSelectedPdfFileChange,
  onUploadKitabPdf,
  onDeleteUploadedKitab,
  onTimetableExport,
  onMarkPeriodAttendance,
  onSelectClass,
}: UsthadLibraryHubProps) {
  return (
    <div
      id="usthad-library-hub"
      className={cn('flex flex-col gap-5', visibleOnMobile ? 'flex' : 'hidden lg:flex')}
    >
      {/* 4-Interface Switcher matching Principal & Student Library Layout */}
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
        <div id="usthad-library">
          <LibraryBooks />
        </div>
      )}

      {librarySubTab === 'digital-library' && (
        <div className="flex flex-col gap-5">
          <Panel
            id="usthad-kitabs"
            eyebrow="Library"
            title="Upload Kitab"
            icon={Library}
            action={
              <span className="text-xs font-medium tabular-nums text-muted-foreground">
                {CURATED_KITABS.length + localKitabUploads.length} Kitabs
              </span>
            }
          >
            <form onSubmit={onUploadKitabPdf} className="flex flex-col gap-4">
              <div className="grid gap-4 md:grid-cols-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="usthad-kitab-title" className="text-xs">
                    Kitab Title *
                  </Label>
                  <input
                    id="usthad-kitab-title"
                    type="text"
                    required
                    value={kitabTitle}
                    onChange={(e) => onKitabTitleChange(e.target.value)}
                    placeholder="e.g. Minhaj al-Talibin"
                    className={fieldClassName}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="usthad-kitab-arabic" className="text-xs">
                    Arabic Title
                  </Label>
                  <input
                    id="usthad-kitab-arabic"
                    type="text"
                    dir="rtl"
                    value={kitabArabicTitle}
                    onChange={(e) => onKitabArabicTitleChange(e.target.value)}
                    placeholder="منهاج الطالبين وعمدة المفتين"
                    className={cn(fieldClassName, 'font-arabic text-left')}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="usthad-kitab-author" className="text-xs">
                    Author *
                  </Label>
                  <input
                    id="usthad-kitab-author"
                    type="text"
                    required
                    value={kitabAuthor}
                    onChange={(e) => onKitabAuthorChange(e.target.value)}
                    placeholder="e.g. Imam Abu Zakariyya al-Nawawi"
                    className={fieldClassName}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="usthad-kitab-category" className="text-xs">
                    Subject Category
                  </Label>
                  <ThemeSelect
                    id="usthad-kitab-category"
                    value={kitabCategory}
                    onChange={(e) => onKitabCategoryChange(e.target.value as KitabCategory)}
                    className={fieldClassName}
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
                  <Label htmlFor="usthad-kitab-pages" className="text-xs">
                    Pages
                  </Label>
                  <input
                    id="usthad-kitab-pages"
                    type="number"
                    min={1}
                    max={5000}
                    value={kitabPages}
                    onChange={(e) => onKitabPagesChange(e.target.value)}
                    className={cn(fieldClassName, 'tabular-nums')}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="usthad-kitab-lang" className="text-xs">
                    Language
                  </Label>
                  <input
                    id="usthad-kitab-lang"
                    type="text"
                    value={kitabLanguage}
                    onChange={(e) => onKitabLanguageChange(e.target.value)}
                    className={fieldClassName}
                  />
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="usthad-kitab-summary" className="text-xs">
                    Syllabus Description &amp; Summary *
                  </Label>
                  <input
                    id="usthad-kitab-summary"
                    type="text"
                    required
                    value={kitabSummary}
                    onChange={(e) => onKitabSummaryChange(e.target.value)}
                    placeholder="Brief note on the chapters covered in this PDF edition..."
                    className={fieldClassName}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="usthad-kitab-file" className="text-xs">
                    PDF File (Optional — generates formatted PDF if omitted)
                  </Label>
                  <input
                    ref={fileInputRef}
                    id="usthad-kitab-file"
                    type="file"
                    accept="application/pdf,.pdf"
                    onChange={(e) => onSelectedPdfFileChange(e.target.files?.[0] ?? null)}
                    className="flex h-11 w-full items-center rounded-lg border border-input bg-input/30 px-3 py-2 text-xs text-muted-foreground file:mr-3 file:rounded-md file:border-0 file:bg-muted file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-foreground"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                {kitabStatusMsg ? (
                  <p className="text-xs font-medium text-lime">{kitabStatusMsg}</p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Uploaded Kitabs are immediately searchable and downloadable in the Student
                    Digital Library.
                  </p>
                )}
                <Button
                  type="submit"
                  disabled={
                    uploadingKitab ||
                    !kitabTitle.trim() ||
                    !kitabAuthor.trim() ||
                    !kitabSummary.trim()
                  }
                  className="h-9 w-full rounded-lg px-4 text-xs font-semibold sm:w-auto disabled:opacity-50"
                >
                  {uploadingKitab ? (
                    <>
                      <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />
                      Uploading PDF...
                    </>
                  ) : (
                    <>
                      <CloudUpload className="mr-1.5 size-3.5" aria-hidden="true" />
                      Upload &amp; Index Kitab
                    </>
                  )}
                </Button>
              </div>
            </form>

            {localKitabUploads.length > 0 ? (
              <div className="mt-5 border-t border-border/40 pt-4">
                <p className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Recently Uploaded Kitab PDFs ({localKitabUploads.length})
                </p>
                <ul className="grid gap-2.5 sm:grid-cols-2">
                  {localKitabUploads.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-3 rounded-2xl bg-muted/50 p-3 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <FileText
                            className="size-3.5 shrink-0 text-[#0095F6]"
                            aria-hidden="true"
                          />
                          <span className="truncate font-semibold text-foreground">
                            {item.title}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-muted-foreground">
                          {KITAB_CATEGORY_LABELS[item.category]} · {item.author}
                        </p>
                      </div>
                      <DeleteActionMenu
                        ariaLabel={`Options for ${item.title}`}
                        onConfirmDelete={() => onDeleteUploadedKitab(item.id)}
                      />
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </Panel>

          <DigitalLibrary student={classStudents[0] ?? students[0]} />
        </div>
      )}

      {librarySubTab === 'timetable' && (
        <Panel
          id="usthad-timetable"
          eyebrow={`Semester ${activeSemester}`}
          title="Time Table"
          icon={CalendarDays}
          action={
            <span className="inline-flex items-center rounded-full bg-[#0095F6]/15 px-3 py-1 text-xs font-semibold text-[#0077CC] dark:text-[#0095F6] tabular-nums">
              {allScheduledPeriods.length} Periods
            </span>
          }
        >
          <div className="flex flex-col gap-6">
            {/* Personal Chronological Schedule Across All Classes */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-sm font-bold text-foreground sm:text-base">
                  My Schedule
                </h3>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    disabled={timetablePdfBusy !== null}
                    onClick={() => onTimetableExport('personal', 'download')}
                    className="h-8 rounded-full bg-[#0095F6] px-3 text-xs font-semibold text-white hover:bg-[#0077CC]"
                  >
                    <Download className="mr-1.5 size-3.5" aria-hidden="true" />
                    {timetablePdfBusy === 'personal_download' ? 'Generating...' : 'Download PDF'}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={timetablePdfBusy !== null}
                    onClick={() => onTimetableExport('personal', 'print')}
                    className="h-8 rounded-full px-3 text-xs font-semibold"
                  >
                    <Printer className="mr-1.5 size-3.5" aria-hidden="true" />
                    {timetablePdfBusy === 'personal_print' ? 'Preparing...' : 'Print'}
                  </Button>
                </div>
              </div>

              {allScheduledPeriods.length > 0 ? (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {allScheduledPeriods.map((slot) => {
                    const isActive =
                      activeClassName === slot.className &&
                      selectedAttendancePeriodIndex === slot.periodIndex
                    return (
                      <div
                        key={`tt_${slot.className}_p${slot.periodIndex}`}
                        className={cn(
                          'flex flex-col justify-between gap-2.5 rounded-2xl p-3.5 transition-all',
                          isActive ? 'bg-[#0095F6]/15' : 'bg-muted/45 hover:bg-muted/65',
                        )}
                      >
                        <div className="flex items-center justify-between gap-2 border-b border-border/35 pb-2">
                          <span className="rounded-full bg-[#0095F6]/15 px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#0077CC] uppercase dark:text-[#0095F6]">
                            {slot.className} · {slot.periodLabel}
                          </span>
                          <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
                            {slot.time}
                          </span>
                        </div>
                        <div dir={/[\u0600-\u06FF]/.test(slot.subject) ? 'rtl' : 'ltr'}>
                          <p
                            className={cn(
                              'font-semibold text-foreground',
                              /[\u0600-\u06FF]/.test(slot.subject)
                                ? 'font-arabic text-base leading-snug'
                                : 'text-sm',
                            )}
                          >
                            {normalizeArabicTimetableText(slot.subject)}
                          </p>
                          {sanitizeTimetableTeacher(slot.teacher) && (
                            <p
                              className={cn(
                                'mt-0.5 text-muted-foreground',
                                /[\u0600-\u06FF]/.test(slot.teacher)
                                  ? 'font-arabic text-sm'
                                  : 'text-xs',
                              )}
                            >
                              {sanitizeTimetableTeacher(slot.teacher)}
                            </p>
                          )}
                        </div>
                        <a
                          href="#usthad-attendance-top"
                          onClick={() => onMarkPeriodAttendance(slot)}
                          className="inline-flex h-8 w-full items-center justify-center rounded-full bg-[#0095F6]/15 px-3 text-xs font-semibold text-[#0077CC] transition-all hover:bg-[#0095F6] hover:text-white active:scale-[0.98] dark:text-[#0095F6] dark:hover:text-white"
                        >
                          Mark Attendance
                        </a>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <p className="rounded-2xl bg-muted/40 p-4 text-xs text-muted-foreground">
                  No periods scheduled this semester.
                </p>
              )}
            </div>

            {/* Active Class Full Timetable */}
            <div className="space-y-3 border-t border-border/40 pt-5">
              <div className="flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-bold text-foreground sm:text-base">
                    Class {activeClassName} Schedule
                  </h3>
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
                      {timetablePdfBusy === 'class_download' ? '...' : `${activeClassName} PDF`}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={timetablePdfBusy !== null}
                      onClick={() => onTimetableExport('class', 'print')}
                      className="h-8 rounded-full px-3 text-xs font-semibold"
                    >
                      <Printer className="mr-1.5 size-3.5" aria-hidden="true" />
                      {timetablePdfBusy === 'class_print' ? '...' : 'Print'}
                    </Button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {ALL_ACADEMY_CLASS_NAMES.map((clsName) => (
                    <button
                      key={`tt_cls_${clsName}`}
                      type="button"
                      onClick={() => onSelectClass(clsName)}
                      className={cn(
                        'rounded-full px-2.5 py-1 text-[11px] font-semibold transition-all active:scale-[0.97]',
                        activeClassName === clsName
                          ? 'bg-[#0095F6] text-white'
                          : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground',
                      )}
                    >
                      {clsName}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
                {isHsMergedSchoolClass(activeClassName) && (
                  <div className="col-span-full flex flex-col justify-between gap-2 rounded-2xl border border-[#0095F6]/20 bg-[#0095F6]/[0.07] p-4 sm:flex-row sm:items-center">
                    <div>
                      <span className="text-[11px] font-bold tracking-wider text-[#0077CC] uppercase dark:text-[#0095F6]">
                        Period 1 – Period 5
                      </span>
                      <p className="mt-0.5 font-display text-base font-bold tracking-wide text-foreground">
                        SCHOOL CLASSES
                      </p>
                    </div>
                    <span className="text-xs font-medium tabular-nums text-muted-foreground">
                      {activeClassTimetable.periods[0]?.time?.split('–')[0]?.trim() || '6:30 am'} –{' '}
                      {activeClassTimetable.periods[4]?.time?.split('–')[1]?.trim() || '11:30 am'}
                    </span>
                  </div>
                )}
                {activeClassTimetable.periods.map((period, idx) => {
                  if (isHsMergedSchoolClass(activeClassName) && idx < 5) {
                    return null
                  }
                  const semSlots =
                    activeSemester === 1
                      ? activeClassTimetable.semester1
                      : activeClassTimetable.semester2
                  const slot = semSlots[idx]
                  if (!slot) return null
                  const normalizedSubject = normalizeArabicTimetableText(slot.subject)
                  const trimmedTeacher = sanitizeTimetableTeacher(slot.teacher)
                  if (!normalizedSubject && !trimmedTeacher) return null
                  const isNonTeaching = isNonTeachingTimetableSlot(slot)
                  const isMine =
                    !isNonTeaching && doesUsthadMatchTeacherName(baseUsthad, slot.teacher)
                  const hasArabicSubject = /[\u0600-\u06FF]/.test(normalizedSubject)
                  const hasArabicTeacher = /[\u0600-\u06FF]/.test(trimmedTeacher)
                  return (
                    <div
                      key={`full_${activeClassName}_p${idx + 1}`}
                      className={cn(
                        'flex flex-col justify-between rounded-2xl p-3.5 transition-colors',
                        isNonTeaching
                          ? 'bg-muted/25 text-muted-foreground'
                          : isMine
                            ? 'bg-[#0095F6]/12'
                            : 'bg-muted/45',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2 border-b border-border/35 pb-1.5">
                        <span
                          className={cn(
                            'text-xs font-bold uppercase',
                            isMine
                              ? 'text-[#0077CC] dark:text-[#0095F6]'
                              : isNonTeaching
                                ? 'text-muted-foreground'
                                : 'text-foreground',
                          )}
                        >
                          {period.label}
                        </span>
                        <span className="text-[11px] tabular-nums text-muted-foreground">
                          {period.time}
                        </span>
                      </div>
                      <div className="mt-2 space-y-1" dir={hasArabicSubject ? 'rtl' : 'ltr'}>
                        <p
                          className={cn(
                            'font-semibold text-foreground',
                            hasArabicSubject ? 'font-arabic text-base leading-snug' : 'text-sm',
                          )}
                        >
                          {normalizedSubject}
                        </p>
                        {trimmedTeacher && (
                          <p
                            className={cn(
                              'text-muted-foreground',
                              hasArabicTeacher ? 'font-arabic text-sm' : 'text-xs',
                            )}
                          >
                            {trimmedTeacher}
                          </p>
                        )}
                        {isMine && (
                          <span className="inline-flex items-center rounded-full bg-[#0095F6]/15 px-2 py-0.5 text-[10px] font-bold text-[#0077CC] dark:text-[#0095F6]">
                            • My Period
                          </span>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        </Panel>
      )}

      {librarySubTab === 'exam-results' && <ExamResultCard />}
    </div>
  )
}
