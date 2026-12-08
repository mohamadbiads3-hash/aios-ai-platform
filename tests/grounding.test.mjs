import { test } from 'node:test'
import assert from 'node:assert/strict'
import { extractGroundingSources, geminiSupportsGrounding } from '../server/provider-llm.js'

test('extractGroundingSources returns chunks and queries from a Gemini response', () => {
  const data = {
    candidates: [{
      groundingMetadata: {
        groundingChunks: [
          { web: { uri: 'https://ar.wikipedia.org/wiki/القدس', title: 'القدس - ويكيبيديا' } },
          { web: { uri: 'https://www.pcbs.gov.ps/statistics', title: 'الجهاز المركزي للإحصاء' } },
          { web: {} },
        ],
        webSearchQueries: ['عدد سكان القدس 2024', 'عدد سكان غزة ونابلس إحصاء'],
      },
    }],
  }
  const { sources, queries } = extractGroundingSources(data)
  assert.equal(sources.length, 2)
  assert.equal(sources[0].host, 'ar.wikipedia.org')
  assert.match(sources[0].url, /wikipedia/)
  assert.equal(queries.length, 2)
  assert.match(queries[0], /القدس/)
})

test('extractGroundingSources is empty without grounding metadata', () => {
  assert.deepEqual(extractGroundingSources({ candidates: [{ content: {} }] }), { sources: [], queries: [] })
  assert.deepEqual(extractGroundingSources(null), { sources: [], queries: [] })
  assert.deepEqual(extractGroundingSources({}), { sources: [], queries: [] })
})

test('geminiSupportsGrounding accepts modern Gemini models only', () => {
  assert.equal(geminiSupportsGrounding('gemini-2.0-flash'), true)
  assert.equal(geminiSupportsGrounding('gemini-1.5-pro'), true)
  assert.equal(geminiSupportsGrounding('gemini-2.5-flash'), true)
  assert.equal(geminiSupportsGrounding('gemma-3-27b'), false)
  assert.equal(geminiSupportsGrounding(''), false)
})
