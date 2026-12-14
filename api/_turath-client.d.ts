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

export function getTurathApiKey(): string
export function clearTurathSearchCache(): void
export function stripTurathHtml(raw: string): string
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
): string
