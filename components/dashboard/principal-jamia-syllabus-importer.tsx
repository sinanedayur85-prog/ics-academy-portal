'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  BookOpenCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  FileUp,
  Loader2,
  Send,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react'
import {
  ALL_ACADEMY_CLASS_NAMES,
  OFFICIAL_CLASS_USTHADS,
  buildMonthMetaForId,
  getActiveSemester,
  isUsthadAssignedClassUsthadOfBatch,
  normalizeClassName,
  publishCampusNotification,
} from '@/components/dashboard/data'
import {
  loadCampusAcademicRecords,
  upsertCampusAcademicRecord,
} from '@/components/dashboard/academic-hub-data'
import { Panel } from '@/components/dashboard/panel'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { parseJamiaSyllabusFile } from '@/lib/ai-chat-client'
import {
  autoAssignJamiaSubjectsToClassTimetable,
  buildSyllabusRecordsFromJamiaAssignments,
  type EditableJamiaSubjectAssignment,
  type JamiaSyllabusExtractionResponse,
} from '@/lib/jamia-syllabus-utils'
import { cn } from '@/lib/utils'

interface PrincipalJamiaSyllabusImporterProps {
  actorId: string
  actorName: string
  defaultClassName?: string
  onPublished?: (info: {
    className: string
    firstMonthId: string
    publishedCount: number
  }) => void
}

function readFileAsBase64(file: File): Promise<{ base64: string; mimeType: string }> {
  const fallbackMime =
    file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg')

  const rawRead = () =>
    new Promise<{ base64: string; mimeType: string }>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => {
        const dataUrl = String(reader.result || '')
        const commaIdx = dataUrl.indexOf(',')
        const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl
        resolve({ base64, mimeType: fallbackMime })
      }
      reader.onerror = () => reject(new Error('Could not read the selected file.'))
      reader.readAsDataURL(file)
    })

  // Keep PDFs and small images untouched; optimize oversized photos (> 1.2 MB) so Vercel/mobile uploads stay fast & crisp
  if (!fallbackMime.startsWith('image/') || file.size <= 1.2 * 1024 * 1024) {
    return rawRead()
  }

  return new Promise<{ base64: string; mimeType: string }>((resolve) => {
    const objectUrl = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(objectUrl)
      try {
        const maxDim = 2000
        let { width, height } = img
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height)
          width = Math.max(1, Math.round(width * ratio))
          height = Math.max(1, Math.round(height * ratio))
        }
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          void rawRead().then(resolve)
          return
        }
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, width, height)
        ctx.drawImage(img, 0, 0, width, height)
        const dataUrl = canvas.toDataURL('image/jpeg', 0.88)
        const commaIdx = dataUrl.indexOf(',')
        resolve({
          base64: commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl,
          mimeType: 'image/jpeg',
        })
      } catch {
        void rawRead().then(resolve)
      }
    }
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      void rawRead().then(resolve)
    }
    img.src = objectUrl
  })
}

export function PrincipalJamiaSyllabusImporter({
  actorId,
  actorName,
  defaultClassName,
  onPublished,
}: PrincipalJamiaSyllabusImporterProps) {
  const [selectedClass, setSelectedClass] = useState<string>(() =>
    normalizeClassName(defaultClassName || ALL_ACADEMY_CLASS_NAMES[0] || 'BS 4'),
  )
  const [semester, setSemester] = useState<1 | 2>(() => getActiveSemester())
  const [startYear, setStartYear] = useState<number>(2026)

  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [extracting, setExtracting] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  const [extraction, setExtraction] = useState<JamiaSyllabusExtractionResponse | null>(null)
  const [assignments, setAssignments] = useState<EditableJamiaSubjectAssignment[]>([])
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({})

  const fileInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (defaultClassName) {
      setSelectedClass(normalizeClassName(defaultClassName))
    }
  }, [defaultClassName])

  const defaultUsthad = useMemo(
    () =>
      OFFICIAL_CLASS_USTHADS.find((u) =>
        isUsthadAssignedClassUsthadOfBatch(u, selectedClass),
      ) || OFFICIAL_CLASS_USTHADS[0],
    [selectedClass],
  )

  const totalSelectedRecordsCount = useMemo(() => {
    let count = 0
    for (const row of assignments) {
      if (!row.includeInPublish) continue
      for (const cell of row.monthlyPlans) {
        if (
          cell.fromChapter.trim() ||
          cell.toChapter.trim() ||
          Number(cell.totalPages) > 0 ||
          cell.isRevisionOrExam
        ) {
          count += 1
        }
      }
    }
    return count
  }, [assignments])

  function handleFileChange(file: File | null) {
    setErrorMsg(null)
    setSuccessMsg(null)
    setSelectedFile(file)
    if (!file) {
      setPreviewUrl(null)
      return
    }
    if (file.type.startsWith('image/')) {
      const url = URL.createObjectURL(file)
      setPreviewUrl(url)
    } else {
      setPreviewUrl(null)
    }
  }

  async function handleExtractSyllabus() {
    if (!selectedFile) {
      setErrorMsg('Please choose a Jamia Al-Hind syllabus PDF or photo first.')
      return
    }
    if (selectedFile.size > 10 * 1024 * 1024) {
      setErrorMsg('File exceeds 10 MB limit. Please upload a smaller PDF or photo.')
      return
    }

    setExtracting(true)
    setErrorMsg(null)
    setSuccessMsg(null)

    try {
      const { base64, mimeType } = await readFileAsBase64(selectedFile)

      const result = await parseJamiaSyllabusFile({
        fileBase64: base64,
        mimeType,
        className: selectedClass,
        semester,
        startYear,
      })

      if (!result.subjects || result.subjects.length === 0) {
        setErrorMsg(
          'No syllabus rows were detected in this file. Please upload a clearer photo or PDF of the الخطة الشهرية table.',
        )
        return
      }

      const effectiveSem: 1 | 2 =
        result.detectedSemester === 1 || result.detectedSemester === 2
          ? result.detectedSemester
          : semester

      setSemester(effectiveSem)
      setExtraction(result)

      const mapped = autoAssignJamiaSubjectsToClassTimetable({
        className: selectedClass,
        semester: effectiveSem,
        subjects: result.subjects,
        fallbackUsthad: {
          id: defaultUsthad.id,
          name: defaultUsthad.name,
        },
      })
      setAssignments(mapped)

      const initExpanded: Record<string, boolean> = {}
      mapped.slice(0, 3).forEach((m) => {
        initExpanded[m.localKey] = true
      })
      setExpandedKeys(initExpanded)
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to read the syllabus file. Please try again.',
      )
    } finally {
      setExtracting(false)
    }
  }

  function updateAssignment(
    localKey: string,
    patch: Partial<EditableJamiaSubjectAssignment>,
  ) {
    setAssignments((prev) =>
      prev.map((item) => (item.localKey === localKey ? { ...item, ...patch } : item)),
    )
  }

  function updateCell(
    localKey: string,
    monthId: string,
    patch: Partial<{ fromChapter: string; toChapter: string; totalPages: number }>,
  ) {
    setAssignments((prev) =>
      prev.map((item) => {
        if (item.localKey !== localKey) return item
        return {
          ...item,
          monthlyPlans: item.monthlyPlans.map((cell) =>
            cell.monthId === monthId ? { ...cell, ...patch } : cell,
          ),
        }
      }),
    )
  }

  async function handlePublishToClass() {
    if (assignments.length === 0) return
    setPublishing(true)
    setErrorMsg(null)
    setSuccessMsg(null)

    try {
      const existingRecords = loadCampusAcademicRecords()
      const recordsToPublish = buildSyllabusRecordsFromJamiaAssignments({
        className: selectedClass,
        semester,
        assignments,
        existingRecords,
        actorId,
        actorName,
        detectedHeader: extraction?.detectedHeader,
      })

      if (recordsToPublish.length === 0) {
        setErrorMsg('Please keep at least one subject checked to publish.')
        return
      }

      for (const rec of recordsToPublish) {
        await upsertCampusAcademicRecord(rec)
      }

      const distinctMonths = Array.from(
        new Set(recordsToPublish.map((r) => r.month).filter(Boolean)),
      ).sort()
      const firstMonthId = distinctMonths[0] || `${startYear}-12`
      const firstMeta = buildMonthMetaForId(firstMonthId)
      const lastMeta = buildMonthMetaForId(distinctMonths[distinctMonths.length - 1] || firstMonthId)
      const monthRangeLabel =
        distinctMonths.length > 1
          ? `${firstMeta.shortMonth} ${firstMeta.year} – ${lastMeta.shortMonth} ${lastMeta.year}`
          : `${firstMeta.shortMonth} ${firstMeta.year}`

      publishCampusNotification({
        type: 'notice',
        title: `Jamia Official Syllabus Published · Class ${selectedClass}`,
        message: `${actorName} (Principal) published the Jamia Al-Hind Semester ${semester} syllabus (${monthRangeLabel}, ${recordsToPublish.length} monthly subject plans) for Class ${selectedClass}. Class Leaders can now update remaining pages.`,
        targetClass: selectedClass,
        actorId,
        actorName: `${actorName} (Principal)`,
        href: '#academic-hub',
      })

      setSuccessMsg(
        `Published ${recordsToPublish.length} monthly syllabus plans (${monthRangeLabel}) to Class ${selectedClass} Leaders & Usthads!`,
      )
      onPublished?.({
        className: selectedClass,
        firstMonthId,
        publishedCount: recordsToPublish.length,
      })
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to publish syllabus records. Please try again.',
      )
    } finally {
      setPublishing(false)
    }
  }

  return (
    <Panel
      id="principal-jamia-syllabus-importer"
      eyebrow="Jamiathul Hind Official Monthly Plan (دليل الجامعة)"
      title="Import Jamia Syllabus (PDF / Photo → Auto-Fill)"
      icon={BookOpenCheck}
    >
      <div className="space-y-5">
        <p className="text-xs text-muted-foreground">
          Upload a Jamia Al-Hind Semester PDF or photo (الخطة الشهرية). AI extracts every Kitab,
          month-by-month chapters, and page targets so Class Leaders only need to update remaining
          pages.
        </p>
        {/* Step 1: Class / Semester / Year + File Picker */}
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-foreground">Target Class</Label>
            <select
              value={selectedClass}
              onChange={(e) => {
                const nextClass = normalizeClassName(e.target.value)
                setSelectedClass(nextClass)
                if (extraction?.subjects?.length) {
                  const classDefault =
                    OFFICIAL_CLASS_USTHADS.find((u) =>
                      isUsthadAssignedClassUsthadOfBatch(u, nextClass),
                    ) || OFFICIAL_CLASS_USTHADS[0]
                  setAssignments(
                    autoAssignJamiaSubjectsToClassTimetable({
                      className: nextClass,
                      semester,
                      subjects: extraction.subjects,
                      fallbackUsthad: { id: classDefault.id, name: classDefault.name },
                    }),
                  )
                }
              }}
              className="h-10 w-full rounded-xl border border-border/60 bg-background px-3 text-xs font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-[#0095F6]"
            >
              {ALL_ACADEMY_CLASS_NAMES.map((cls) => (
                <option key={cls} value={cls}>
                  Class {cls}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-foreground">Semester</Label>
            <select
              value={semester}
              onChange={(e) => setSemester(Number(e.target.value) === 1 ? 1 : 2)}
              className="h-10 w-full rounded-xl border border-border/60 bg-background px-3 text-xs font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-[#0095F6]"
            >
              <option value={1}>Semester 1 (Jun – Nov)</option>
              <option value={2}>Semester 2 (Dec – May)</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-foreground">Academic Start Year</Label>
            <select
              value={startYear}
              onChange={(e) => setStartYear(Number(e.target.value) || 2026)}
              className="h-10 w-full rounded-xl border border-border/60 bg-background px-3 text-xs font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-[#0095F6]"
            >
              <option value={2025}>2025 – 2026</option>
              <option value={2026}>2026 – 2027</option>
              <option value={2027}>2027 – 2028</option>
            </select>
          </div>
        </div>

        {/* Upload Dropzone */}
        <div className="rounded-2xl border border-dashed border-border/80 bg-muted/25 p-4">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3.5">
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Selected Jamia syllabus preview"
                  className="size-16 rounded-xl border border-border/60 object-cover"
                />
              ) : (
                <div className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-[#0095F6]/10 text-[#0077CC] dark:text-[#38BDF8]">
                  {selectedFile ? (
                    <FileText className="size-7" aria-hidden="true" />
                  ) : (
                    <FileUp className="size-7" aria-hidden="true" />
                  )}
                </div>
              )}

              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-foreground">
                  {selectedFile ? selectedFile.name : 'Upload Jamia Syllabus PDF or Photo'}
                </p>
                <p className="text-xs text-muted-foreground">
                  {selectedFile
                    ? `${(selectedFile.size / 1024).toFixed(0)} KB · Ready for AI table extraction`
                    : 'Supports PDF pages or clear phone screenshots/photos (JPG, PNG, WebP · up to 10 MB)'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => handleFileChange(e.target.files?.[0] || null)}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                className="h-9 rounded-full text-xs font-semibold"
              >
                <Upload className="mr-1.5 size-3.5" aria-hidden="true" />
                {selectedFile ? 'Change File' : 'Choose PDF / Photo'}
              </Button>

              {selectedFile && (
                <Button
                  type="button"
                  size="sm"
                  disabled={extracting}
                  onClick={handleExtractSyllabus}
                  className="h-9 rounded-full bg-[#0095F6] text-xs font-semibold text-white hover:bg-[#0077CC]"
                >
                  {extracting ? (
                    <>
                      <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />
                      Reading Arabic Table...
                    </>
                  ) : (
                    <>
                      <Sparkles className="mr-1.5 size-3.5" aria-hidden="true" />
                      Extract Syllabus
                    </>
                  )}
                </Button>
              )}
            </div>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-300">
            {errorMsg}
          </div>
        )}

        {successMsg && (
          <div className="flex items-center gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Step 2: Extracted Review & Assignment Table */}
        {extraction && assignments.length > 0 && (
          <div className="space-y-4 rounded-2xl border border-border/60 bg-background/80 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/50 pb-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <BookOpenCheck className="size-4 text-[#0095F6]" aria-hidden="true" />
                  <h4 className="font-display text-sm font-bold text-foreground">
                    Extracted Syllabus Preview · Class {selectedClass} (Semester {semester})
                  </h4>
                </div>
                {extraction.detectedHeader && (
                  <p
                    dir="rtl"
                    lang="ar"
                    className="mt-1 font-arabic text-right text-xs font-semibold text-muted-foreground"
                  >
                    {extraction.detectedHeader}
                  </p>
                )}
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {assignments.filter((a) => a.includeInPublish).length} subjects across{' '}
                  {extraction.months.length} months ({totalSelectedRecordsCount} monthly plans). Review
                  auto-matched Usthads and page targets below before publishing.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setExtraction(null)
                    setAssignments([])
                    setSuccessMsg(null)
                  }}
                  className="h-9 rounded-full text-xs text-muted-foreground hover:text-rose-600"
                >
                  <Trash2 className="mr-1.5 size-3.5" aria-hidden="true" />
                  Clear
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={publishing || totalSelectedRecordsCount === 0}
                  onClick={handlePublishToClass}
                  className="h-9 rounded-full bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  {publishing ? (
                    <>
                      <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />
                      Publishing...
                    </>
                  ) : (
                    <>
                      <Send className="mr-1.5 size-3.5" aria-hidden="true" />
                      Publish {totalSelectedRecordsCount} Monthly Plans to Class {selectedClass}
                    </>
                  )}
                </Button>
              </div>
            </div>

            {/* Subject Cards */}
            <div className="space-y-3">
              {assignments.map((row) => {
                const isExpanded = Boolean(expandedKeys[row.localKey])
                const rowPagesTotal = row.monthlyPlans.reduce(
                  (sum, p) => sum + Number(p.totalPages || 0),
                  0,
                )

                return (
                  <div
                    key={row.localKey}
                    className={cn(
                      'rounded-xl border border-border/60 bg-muted/20 p-3.5 transition-opacity',
                      !row.includeInPublish && 'opacity-50',
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={row.includeInPublish}
                          onChange={(e) =>
                            updateAssignment(row.localKey, {
                              includeInPublish: e.target.checked,
                            })
                          }
                          className="size-4 accent-[#0095F6]"
                          aria-label={`Include ${row.kitabName}`}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              dir="rtl"
                              lang="ar"
                              className="font-arabic text-sm font-bold text-foreground"
                            >
                              {row.kitabName}
                            </span>
                            {row.subjectName && row.subjectName !== row.kitabName && (
                              <span
                                dir="rtl"
                                lang="ar"
                                className="rounded-md bg-muted px-2 py-0.5 font-arabic text-[11px] font-medium text-muted-foreground"
                              >
                                {row.subjectName}
                              </span>
                            )}
                            <span className="rounded-md bg-[#0095F6]/10 px-2 py-0.5 font-mono text-[10px] font-bold text-[#0077CC] dark:text-[#38BDF8]">
                              {row.matchedPeriodLabel}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            {row.monthlyPlans.length} months · Total {rowPagesTotal} pages
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={row.assignedUsthadId}
                          onChange={(e) => {
                            const chosen = OFFICIAL_CLASS_USTHADS.find(
                              (u) => u.id === e.target.value,
                            )
                            if (chosen) {
                              updateAssignment(row.localKey, {
                                assignedUsthadId: chosen.id,
                                assignedUsthadName: chosen.name,
                              })
                            }
                          }}
                          className="h-8 max-w-[220px] rounded-lg border border-border/60 bg-background px-2 text-xs font-medium text-foreground"
                          aria-label={`Assigned Usthad for ${row.kitabName}`}
                        >
                          {OFFICIAL_CLASS_USTHADS.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name}
                            </option>
                          ))}
                        </select>

                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            setExpandedKeys((prev) => ({
                              ...prev,
                              [row.localKey]: !prev[row.localKey],
                            }))
                          }
                          className="h-8 rounded-lg px-2.5 text-xs"
                        >
                          {isExpanded ? (
                            <>
                              Hide Months
                              <ChevronUp className="ml-1 size-3.5" aria-hidden="true" />
                            </>
                          ) : (
                            <>
                              Edit Months
                              <ChevronDown className="ml-1 size-3.5" aria-hidden="true" />
                            </>
                          )}
                        </Button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="mt-3 grid gap-2.5 border-t border-border/40 pt-3 sm:grid-cols-2 lg:grid-cols-3">
                        {row.monthlyPlans.map((cell) => {
                          const meta = buildMonthMetaForId(cell.monthId)
                          return (
                            <div
                              key={cell.monthId}
                              className="space-y-2 rounded-xl border border-border/50 bg-background p-3"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-bold text-[#0077CC] dark:text-[#38BDF8]">
                                  {meta.shortMonth} {meta.year}
                                </span>
                                <span
                                  dir="rtl"
                                  lang="ar"
                                  className="font-arabic text-xs font-bold text-foreground"
                                >
                                  {cell.monthNameArabic}
                                </span>
                              </div>

                              <div className="space-y-1">
                                <Label className="block text-right font-arabic text-[10px] text-muted-foreground">
                                  من (From)
                                </Label>
                                <Input
                                  dir="rtl"
                                  lang="ar"
                                  value={cell.fromChapter}
                                  onChange={(e) =>
                                    updateCell(row.localKey, cell.monthId, {
                                      fromChapter: e.target.value,
                                    })
                                  }
                                  className="h-8 font-arabic text-right text-xs"
                                />
                              </div>

                              <div className="space-y-1">
                                <Label className="block text-right font-arabic text-[10px] text-muted-foreground">
                                  إلى (To)
                                </Label>
                                <Input
                                  dir="rtl"
                                  lang="ar"
                                  value={cell.toChapter}
                                  onChange={(e) =>
                                    updateCell(row.localKey, cell.monthId, {
                                      toChapter: e.target.value,
                                    })
                                  }
                                  className="h-8 font-arabic text-right text-xs"
                                />
                              </div>

                              <div className="flex items-center justify-between gap-2">
                                <Label className="text-[11px] text-muted-foreground">
                                  Target Pages
                                </Label>
                                <Input
                                  type="number"
                                  min={0}
                                  max={1000}
                                  value={cell.totalPages}
                                  onChange={(e) =>
                                    updateCell(row.localKey, cell.monthId, {
                                      totalPages: Math.max(0, Number(e.target.value) || 0),
                                    })
                                  }
                                  className="h-8 w-24 font-mono text-xs font-bold tabular-nums"
                                />
                              </div>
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
        )}
      </div>
    </Panel>
  )
}
