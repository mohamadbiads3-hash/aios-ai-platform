import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parseParamsB, estimateFootprint, assessModel, recommendModel,
  recommendedContext, budgetsFor, browserDeviceInfo,
} from '../src/lib/deviceProfile.js'

const BIG_PC = { ramGB: 32, freeRamGB: 24, vramGB: 8, freeVramGB: 7, cores: 20, gpuName: 'RTX 4060' }
const SMALL_PC = { ramGB: 16, freeRamGB: 8, vramGB: 4, freeVramGB: 3, cores: 8, gpuName: 'GTX 1650' }

const Q73 = { name: 'qwen2.5-coder:7b', size: 4.36e9, params: '7.6B', quant: 'Q4_K_M' }
const Q30 = { name: 'qwen3-coder:30b', size: 17.28e9, params: '30.5B', quant: 'Q4_K_M' }
const Q14 = { name: 'qwen2.5-coder:14b', size: 8.37e9, params: '14.8B', quant: 'Q4_K_M' }

test('parseParamsB reads Ollama fields and name tags', () => {
  assert.equal(parseParamsB(Q73), 7.6)
  assert.equal(parseParamsB({ name: 'llama3.2:3b' }), 3)
  assert.equal(parseParamsB({ name: 'qwen2.5-coder:1.5b' }), 1.5)
  assert.equal(parseParamsB({ name: 'gemma3:27b' }), 27)
  assert.equal(parseParamsB({ name: 'nomic-embed-text' }), null)
})

test('estimateFootprint combines weights, KV cache and overhead', () => {
  const fp8 = estimateFootprint(Q73, 8192)
  assert.equal(fp8.weightsGB, 4.36)
  assert.ok(fp8.kvGB > 0.3 && fp8.kvGB < 0.6, `kv=${fp8.kvGB}`)
  assert.ok(fp8.totalGB > 5 && fp8.totalGB < 6, `total=${fp8.totalGB}`)
  const fp32 = estimateFootprint(Q73, 32768)
  assert.ok(fp32.totalGB > fp8.totalGB, 'longer context must need more memory')
  const fromParams = estimateFootprint({ name: 'llama3.2:3b', params: '3B', quant: 'Q4_K_M' }, 8192)
  assert.ok(fromParams.weightsGB > 1.5 && fromParams.weightsGB < 2, `weights=${fromParams.weightsGB}`)
})

test('assessModel tiers on a big PC: 7B ideal, 14B and 30B ok via VRAM+RAM split', () => {
  assert.equal(assessModel(Q73, BIG_PC, { numCtx: 8192, mode: 'balanced' }).tier, 'ideal')
  assert.equal(assessModel(Q14, BIG_PC, { numCtx: 8192, mode: 'balanced' }).tier, 'ok')
  const a30 = assessModel(Q30, BIG_PC, { numCtx: 8192, mode: 'balanced' })
  assert.equal(a30.tier, 'ok')
  assert.ok(a30.ramNeedGB < a30.footprint.totalGB, 'RAM need must subtract the VRAM portion')
})

test('assessModel gives big models reduced-context and tight tiers instead of blocking', () => {
  // جهاز حقيقي تقريبًا: رام حر وفير لكن VRAM مشغول جزئيًا (ComfyUI يعمل)
  const roomy = { ramGB: 32, freeRamGB: 26, vramGB: 8, freeVramGB: 4.56, cores: 20 }
  const reduced = assessModel(Q30, roomy, { numCtx: 16384, mode: 'balanced' })
  assert.equal(reduced.tier, 'reduced')
  assert.equal(reduced.recommendedCtx, 4096)
  const tightDev = { ramGB: 16, freeRamGB: 6, vramGB: 4, freeVramGB: 1.5, cores: 8 }
  const tight = assessModel(Q73, tightDev, { numCtx: 8192, mode: 'balanced' })
  assert.equal(tight.tier, 'tight')
  assert.equal(tight.recommendedCtx, 4096)
})

test('assessModel without device data is unknown, never crashes', () => {
  assert.equal(assessModel(Q73, null).tier, 'unknown')
  assert.equal(assessModel(Q73, browserDeviceInfo()).tier, 'unknown')
  assert.equal(assessModel(null, BIG_PC).tier, 'unknown')
})

test('recommendedContext shrinks for huge models on small devices', () => {
  const small = recommendedContext(Q30, SMALL_PC, 'balanced')
  assert.equal(small, 4096)
  const big = recommendedContext(Q73, BIG_PC, 'balanced')
  assert.ok(big >= 16384, `7B on big PC should allow long context, got ${big}`)
})

test('recommendModel picks the largest safe model and skips embeddings', () => {
  const models = [Q30, { name: 'nomic-embed-text', size: 0.3e9 }, Q14, Q73]
  const rec = recommendModel(models, BIG_PC, { numCtx: 8192, mode: 'balanced' })
  // الدرجة المثالية (كامل على الـVRAM) 7B تتقدم على 14B المفرّق جزئيًا: أسرع وأأمن
  assert.equal(rec.model.name, 'qwen2.5-coder:7b')
  assert.equal(rec.assessment.tier, 'ideal')
  const recSmall = recommendModel(models, SMALL_PC, { numCtx: 8192, mode: 'balanced' })
  assert.equal(recSmall.model.name, 'qwen2.5-coder:7b')
})

test('recommendModel refuses when every model is a risk', () => {
  const tiny = { ramGB: 8, freeRamGB: 3, vramGB: 2, freeVramGB: 1, cores: 4 }
  const rec = recommendModel([Q30], tiny, { numCtx: 8192, mode: 'balanced' })
  assert.equal(rec.model, null)
  assert.match(rec.reason, /أكبر من ذاكرة/)
})

test('budgets honor memory modes (safe < balanced < max)', () => {
  const safe = budgetsFor(BIG_PC, 'safe')
  const bal = budgetsFor(BIG_PC, 'balanced')
  const max = budgetsFor(BIG_PC, 'max')
  assert.ok(safe.ramBudgetGB < bal.ramBudgetGB && bal.ramBudgetGB < max.ramBudgetGB)
  assert.ok(safe.vramBudgetGB < bal.vramBudgetGB && bal.vramBudgetGB < max.vramBudgetGB)
})

test('browserDeviceInfo is safe in non-browser environments', () => {
  const info = browserDeviceInfo()
  assert.equal(info.source, 'browser')
  assert.ok('cores' in info && 'ramGB' in info)
})
