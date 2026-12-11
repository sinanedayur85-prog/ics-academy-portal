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

export function getTurathApiKey(): string
export function clearTurathSearchCache(): void
export function stripTurathHtml(raw: string): string
export function deriveTurathArabicQuery(
  userMessage: string,
  role?: string,
): Promise<string | null>
export function searchTurathShamelaCorpus(
  arabicQuery: string,
  maxResults?: number,
): Promise<TurathSourceReference[]>
export function formatTurathSourcesForSystemPrompt(
  query: string,
  sources: TurathSourceReference[],
): string
