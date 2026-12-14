export interface TurathSourceReference {
  bookId: number
  bookName: string
  authorName: string
  volume?: string
  page?: number
  pageId?: number
  headings: string[]
  excerpt: string
  turathUrl: string
  shamelaUrl: string
}

export interface TurathSearchPlan {
  query: string
  bookIds: number[]
  catId: number | null
}

export interface TurathSearchOptions {
  bookIds?: number[]
  catId?: number | null
}

export interface TurathExactBaytInfo {
  number: number
  text: string
  chapter: string
  previousBayt?: string
  nextBayt?: string
}

export interface TurathDirectReference {
  type: 'alfiyyah_bayt' | 'alfiyyah_bayt_range' | 'book_page'
  bookId: number
  baytNumber?: number
  sharhBookId?: number
  startBayt?: number
  endBayt?: number
  requestedEnd?: number
  directAnswerOnly?: boolean
  pageNumber?: number
  volume?: string
}

export interface TurathDirectLookupResult {
  queryLabel: string
  sources: TurathSourceReference[]
  exactBayt?: TurathExactBaytInfo
  directReply?: string
  modelTag?: string
}

export function getTurathApiKey(): string
export function clearTurathSearchCache(): void
export function stripTurathHtml(raw: string): string
export function detectDirectTurathReference(
  userMessage: string,
  history?: Array<{ role?: string; text?: string }>,
): TurathDirectReference | null
export function lookupAlfiyyahBaytFromTurath(baytNumber: number): Promise<TurathDirectLookupResult | null>
export function lookupAlfiyyahBaytRangeFromTurath(
  startBayt: number,
  endBayt: number,
  options?: { language?: string; directAnswerOnly?: boolean; requestedEnd?: number },
): Promise<TurathDirectLookupResult | null>
export function lookupTurathBookPage(
  bookId: number,
  pageNumber: number,
  volume?: string,
): Promise<TurathDirectLookupResult | null>
export function resolveTurathDirectLookup(
  userMessage: string,
  history?: Array<{ role?: string; text?: string }>,
  language?: string,
): Promise<TurathDirectLookupResult | null>
export function deriveTurathSearchPlan(
  userMessage: string,
  role?: string,
): Promise<TurathSearchPlan | null>
export function deriveTurathArabicQuery(
  userMessage: string,
  role?: string,
): Promise<string | null>
export function searchTurathShamelaCorpus(
  arabicQuery: string,
  maxResults?: number,
  options?: TurathSearchOptions,
): Promise<TurathSourceReference[]>
export function formatTurathSourcesForSystemPrompt(
  query: string,
  sources: TurathSourceReference[],
  options?: { exactBayt?: TurathExactBaytInfo },
): string
