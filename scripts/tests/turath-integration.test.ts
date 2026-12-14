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
      detectDirectTurathReference,
      formatTurathSourcesForSystemPrompt,
      getTurathApiKey,
      lookupAlfiyyahBaytFromTurath,
      lookupTurathBookPage,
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
        name: 'detectDirectTurathReference parses Alfiyyah numbered bayt requests (Malayalam, English, Arabic) and Kitab page references',
        fn() {
          const ml100 = detectDirectTurathReference('അൽഫിയ എന്ന കിതാബിലെ നൂറാമത്തെ ബൈത്ത് അയച്ചു തരൂ')
          assert.ok(ml100)
          assert.equal(ml100.type, 'alfiyyah_bayt')
          assert.equal(ml100.baytNumber, 100)
          assert.equal(ml100.bookId, 1091)

          const ml101 = detectDirectTurathReference('അൽഫിയ്യയിലെ നൂറ്റി ഒന്നാമത്തെ ബൈത്ത് എന്താണ്?')
          assert.ok(ml101)
          assert.equal(ml101.type, 'alfiyyah_bayt')
          assert.equal(ml101.baytNumber, 101)

          const en100 = detectDirectTurathReference('Send me the 100th bayt of Alfiyyah Ibn Malik')
          assert.ok(en100)
          assert.equal(en100.type, 'alfiyyah_bayt')
          assert.equal(en100.baytNumber, 100)

          const ar100 = detectDirectTurathReference('ما هو البيت ١٠٠ من ألفية ابن مالك؟')
          assert.ok(ar100)
          assert.equal(ar100.type, 'alfiyyah_bayt')
          assert.equal(ar100.baytNumber, 100)

          const arFirst = detectDirectTurathReference('اذكر البيت الأول من الألفية')
          assert.ok(arFirst)
          assert.equal(arFirst.baytNumber, 1)

          const pageRef = detectDirectTurathReference('Tuhfatul Muhtaj vol 2 page 120')
          assert.ok(pageRef)
          assert.equal(pageRef.type, 'book_page')
          assert.equal(pageRef.bookId, 9059)
          assert.equal(pageRef.volume, '2')
          assert.equal(pageRef.pageNumber, 120)

          const mlPageRef = detectDirectTurathReference('ഫത്ഹുൽ മുഈൻ പേജ് 45 വിശദീകരിക്കാമോ?')
          assert.ok(mlPageRef)
          assert.equal(mlPageRef.type, 'book_page')
          assert.equal(mlPageRef.bookId, 11327)
          assert.equal(mlPageRef.pageNumber, 45)

          // Essay length requests must NOT be mistaken for Kitab page lookups
          assert.equal(
            detectDirectTurathReference('ഫത്ഹുൽ മുഈൻ കുറിച്ച് 5 പേജ് നോട്ട് എഴുതുക'),
            null,
          )

          // History-aware Alfiyyah range requests (e.g. follow-up without repeating "അൽഫിയ")
          const alfiyyahHistory = [
            { role: 'user', text: 'അൽഫിയയിലെ 110 ആം ബൈത്ത്' },
            { role: 'model', text: 'ألفية ابن مالك — البيت 110' },
          ]
          const first100 = detectDirectTurathReference(
            'ആദ്യത്തെ 100 ബൈത്ത് order ആയി അയക്കുമോ',
            alfiyyahHistory,
          )
          assert.ok(first100, 'Expected history-aware Alfiyyah bayt range detection')
          assert.equal(first100.type, 'alfiyyah_bayt_range')
          assert.equal(first100.startBayt, 1)
          assert.equal(first100.endBayt, 100)
          assert.equal(first100.directAnswerOnly, true)

          const next50 = detectDirectTurathReference('അടുത്ത 50 ബൈത്ത്', [
            { role: 'model', text: 'അൽഫിയ്യുബ്നു മാലിക് — 1 മുതൽ 100 വരെയുള്ള ബൈത്തുകൾ' },
          ])
          assert.ok(next50)
          assert.equal(next50.type, 'alfiyyah_bayt_range')
          assert.equal(next50.startBayt, 101)
          assert.equal(next50.endBayt, 150)

          const explicitRange = detectDirectTurathReference(
            'അൽഫിയയിലെ 1 മുതൽ 20 വരെയുള്ള ബൈത്തുകൾ അയക്കൂ',
          )
          assert.ok(explicitRange)
          assert.equal(explicitRange.type, 'alfiyyah_bayt_range')
          assert.equal(explicitRange.startBayt, 1)
          assert.equal(explicitRange.endBayt, 20)
        },
      },
      {
        name: 'lookupAlfiyyahBaytFromTurath retrieves exact verbatim bayt #100 + Sharh Ibn Aqil commentary',
        async fn() {
          harness.reset()
          clearTurathSearchCache()

          harness.setFetchResponder((url) => {
            if (url.includes('/page?book_id=1091&')) {
              return new Response(
                JSON.stringify({
                  meta: '17',
                  text:
                    '<span data-type="title" id="toc-9" data-level="1">الْمَوْصُولُ</span>' +
                    '٩٩. «أَيٌّ» كَـ «مَا»، وَأُعْرِبَتْ مَا لَمْ تُضَفْ … وَصَدْرُ وَصْلِهَا ضَمِيرٌ انْحَذَفْ' +
                    '١٠٠. وَبَعْضُهُمْ أَعْرَبَ مُطْلَقًا، وَفِي … ذَا الْحَذْفِ «أَيًّا» غَيْرُ «أَيٍّ» يَقْتَفِي' +
                    '١٠١. إِنْ يُسْتَطَلْ وَصْلٌ، وَإِنْ لَمْ يُسْتَطَلْ … فَالْحَذْفُ نَزْرٌ، وَأَبَوْا أَنْ يُخْتَزَلْ',
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } },
              )
            }
            if (url.includes('/search?') && url.includes('book=9904')) {
              return new Response(
                JSON.stringify({
                  count: 1,
                  data: [
                    {
                      book_id: 9904,
                      cat_id: 31,
                      meta: JSON.stringify({
                        book_name: 'شرح ابن عقيل على ألفية ابن مالك',
                        author_name: 'ابن عقيل',
                        vol: '1',
                        page: 163,
                        page_id: 162,
                        headings: ['الموصول'],
                      }),
                      text: 'يعني أن بعض العرب أعرب أيا مطلقا وإن أضيفت وحذف صدر صلتها',
                    },
                  ],
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } },
              )
            }
            return new Response(JSON.stringify({ count: 0, data: [] }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            })
          })

          const result = await lookupAlfiyyahBaytFromTurath(100)
          assert.ok(result, 'Expected direct lookup result for Alfiyyah Bayt #100')
          assert.ok(result.exactBayt)
          assert.equal(result.exactBayt.number, 100)
          assert.equal(result.exactBayt.chapter, 'الْمَوْصُولُ')
          assert.equal(
            result.exactBayt.text,
            'وَبَعْضُهُمْ أَعْرَبَ مُطْلَقًا، وَفِي … ذَا الْحَذْفِ «أَيًّا» غَيْرُ «أَيٍّ» يَقْتَفِي',
          )
          assert.equal(result.sources.length, 2, 'Should attach both Alfiyyah matn and Sharh Ibn Aqil')
          assert.equal(result.sources[0].bookId, 1091)
          assert.equal(result.sources[1].bookId, 9904)

          const promptBlock = formatTurathSourcesForSystemPrompt(result.queryLabel, result.sources, {
            exactBayt: result.exactBayt,
          })
          assert.ok(promptBlock.includes('EXACT VERIFIED ALFIYYAH IBN MALIK BAYT #100'))
          assert.ok(promptBlock.includes('وَبَعْضُهُمْ أَعْرَبَ مُطْلَقًا'))
        },
      },
      {
        name: 'lookupTurathBookPage resolves printed volume/page via indexes.print_pg_to_pg',
        async fn() {
          harness.reset()
          clearTurathSearchCache()

          harness.setFetchResponder((url) => {
            if (url.includes('/book?id=9059')) {
              return new Response(
                JSON.stringify({
                  meta: {
                    name: 'تحفة المحتاج في شرح المنهاج',
                    author_name: 'ابن حجر الهيتمي',
                  },
                  indexes: {
                    volumes: ['1', '2'],
                    print_pg_to_pg: { '2,120': 512 },
                  },
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } },
              )
            }
            if (url.includes('/page?book_id=9059&pg=512')) {
              return new Response(
                JSON.stringify({
                  meta: '512',
                  text: '<p>باب شروط الصلاة وهي خمسة شروط معتبرة في المذهب الشافعي</p>',
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } },
              )
            }
            return new Response(JSON.stringify({}), { status: 404 })
          })

          const pageRes = await lookupTurathBookPage(9059, 120, '2')
          assert.ok(pageRes)
          assert.equal(pageRes.sources.length, 1)
          assert.equal(pageRes.sources[0].volume, '2')
          assert.equal(pageRes.sources[0].page, 120)
          assert.equal(pageRes.sources[0].pageId, 512)
          assert.equal(pageRes.sources[0].turathUrl, 'https://app.turath.io/book/9059?page=512')
          assert.ok(pageRes.sources[0].excerpt.includes('باب شروط الصلاة'))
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
