import assert from 'node:assert/strict'
import { installIsolatedBrowserHarness, runTestSuite } from './test-env'

export async function runTurathIntegrationTests(): Promise<number> {
  const harness = installIsolatedBrowserHarness()
  const originalTurathKey = process.env.TURATH_API_KEY
  const originalAltTurathKey = process.env.THURATH_API_KEY

  try {
    const {
      clearTurathSearchCache,
      deriveTurathArabicQuery,
      deriveTurathSearchPlan,
      formatTurathSourcesForSystemPrompt,
      getTurathApiKey,
      searchTurathShamelaCorpus,
    } = await import('../../api/_turath-client.js')

    return await runTestSuite('Turath Classical Library & API Key Integration', [
      {
        name: 'getTurathApiKey supports both TURATH_API_KEY and THURATH_API_KEY env vars',
        fn() {
          delete process.env.TURATH_API_KEY
          delete process.env.THURATH_API_KEY
          assert.equal(getTurathApiKey(), '')

          process.env.THURATH_API_KEY = 'alt_key_test_123'
          assert.equal(getTurathApiKey(), 'alt_key_test_123')

          process.env.TURATH_API_KEY = 'primary_key_test_456'
          assert.equal(getTurathApiKey(), 'primary_key_test_456')

          delete process.env.TURATH_API_KEY
          delete process.env.THURATH_API_KEY
        },
      },
      {
        name: 'deriveTurathSearchPlan maps Malayalam & English Kitab queries to verified book IDs and clean Classical Arabic keywords',
        async fn() {
          assert.equal(await deriveTurathArabicQuery('ഹായ്', 'usthad'), null)
          assert.equal(await deriveTurathArabicQuery('السلام عليكم', 'usthad'), null)

          const mlPlan = await deriveTurathSearchPlan(
            'ഫത്ഹുൽ മുഈൻ പ്രകാരം വുളൂഅ് ശർത്വുകൾ എന്തൊക്കെയാണ്?',
            'usthad',
          )
          assert.ok(mlPlan, 'Expected search plan for Malayalam Fathul Mueen query')
          assert.ok(mlPlan.bookIds.includes(11327), `Expected Fathul Mueen bookId 11327 in [${mlPlan.bookIds}]`)
          assert.equal(mlPlan.catId, 16)
          assert.ok(mlPlan.query.includes('الوضوء'), `Expected الوضوء in "${mlPlan.query}"`)
          assert.ok(mlPlan.query.includes('شروط'), `Expected شروط in "${mlPlan.query}"`)
          assert.equal(
            mlPlan.query.includes('فتح المعين'),
            false,
            'Book title must not pollute full-text q= query',
          )

          const enPlan = await deriveTurathSearchPlan(
            'What does Tuhfatul Muhtaj say about Tayammum?',
            'usthad',
          )
          assert.ok(enPlan, 'Expected search plan for English Tuhfatul Muhtaj query')
          assert.ok(enPlan.bookIds.includes(9059), `Expected Tuhfatul Muhtaj bookId 9059 in [${enPlan.bookIds}]`)
          assert.equal(enPlan.catId, 16)
          assert.ok(enPlan.query.includes('التيمم'), `Expected التيمم in "${enPlan.query}"`)

          const mlQuery = await deriveTurathArabicQuery(
            'ഫത്ഹുൽ മുഈൻ പ്രകാരം വുളൂഅ് ശർത്വുകൾ എന്തൊക്കെയാണ്?',
            'usthad',
          )
          assert.equal(mlQuery, mlPlan.query)
        },
      },
      {
        name: 'searchTurathShamelaCorpus sends Authorization: Bearer <key> and formats verified citations',
        async fn() {
          harness.reset()
          clearTurathSearchCache()
          process.env.TURATH_API_KEY = 'turath_live_secret_xyz'

          let seenAuthHeader = ''
          harness.setFetchResponder((_url, init) => {
            const headers = (init?.headers ?? {}) as Record<string, string>
            seenAuthHeader = headers.Authorization || headers.authorization || ''
            return new Response(
              JSON.stringify({
                count: 1,
                data: [
                  {
                    book_id: 147927,
                    meta: JSON.stringify({
                      book_name: 'فتح المعين بشرح قرة العين',
                      author_name: 'زين الدين المليباري',
                      vol: '1',
                      page: 42,
                      page_id: 88,
                      headings: ['كتاب الطهارة', 'باب الوضوء'],
                    }),
                    text: '<span data-type="title">فروض <em>الوضوء</em></span><br>ستة أحدها النية',
                  },
                ],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            )
          })

          const sources = await searchTurathShamelaCorpus('فتح المعين الوضوء', 4)
          assert.equal(seenAuthHeader, 'Bearer turath_live_secret_xyz')
          assert.equal(sources.length, 1)
          assert.equal(sources[0].bookId, 147927)
          assert.equal(sources[0].bookName, 'فتح المعين بشرح قرة العين')
          assert.equal(sources[0].volume, '1')
          assert.equal(sources[0].page, 42)
          assert.equal(sources[0].turathUrl, 'https://app.turath.io/book/147927?page=88')
          assert.equal(sources[0].excerpt.includes('<em>'), false, 'HTML tags must be stripped')
          assert.ok(sources[0].excerpt.includes('فروض الوضوء'))

          const promptBlock = formatTurathSourcesForSystemPrompt('فتح المعين الوضوء', sources)
          assert.ok(promptBlock.includes('فتح المعين بشرح قرة العين'))
          assert.ok(promptBlock.includes('ج 1 / ص 42'))
        },
      },
      {
        name: 'searchTurathShamelaCorpus gracefully falls back to public search if API key returns 401',
        async fn() {
          harness.reset()
          clearTurathSearchCache()
          process.env.TURATH_API_KEY = 'revoked_key_999'

          let calls = 0
          harness.setFetchResponder((_url, init) => {
            calls += 1
            const headers = (init?.headers ?? {}) as Record<string, string>
            if (headers.Authorization) {
              return new Response(JSON.stringify({ error: 'invalid_api_key' }), {
                status: 401,
                headers: { 'Content-Type': 'application/json' },
              })
            }
            return new Response(
              JSON.stringify({
                count: 1,
                data: [
                  {
                    book_id: 500,
                    meta: JSON.stringify({
                      book_name: 'تحفة المحتاج في شرح المنهاج',
                      author_name: 'ابن حجر الهيتمي',
                      vol: '1',
                      page: 120,
                      page_id: 125,
                      headings: ['باب الطهارة'],
                    }),
                    text: 'شروط الوضوء خمسة',
                  },
                ],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            )
          })

          const sources = await searchTurathShamelaCorpus('تحفة المحتاج الوضوء', 4)
          assert.equal(calls, 2, 'Should retry once without Authorization header after 401')
          assert.equal(sources.length, 1)
          assert.equal(sources[0].bookName, 'تحفة المحتاج في شرح المنهاج')
        },
      },
    ])
  } finally {
    if (originalTurathKey === undefined) delete process.env.TURATH_API_KEY
    else process.env.TURATH_API_KEY = originalTurathKey
    if (originalAltTurathKey === undefined) delete process.env.THURATH_API_KEY
    else process.env.THURATH_API_KEY = originalAltTurathKey
    harness.restore()
  }
}
