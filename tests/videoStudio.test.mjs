import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildWanWorkflow, findVideoOutput, wanViewUrl, composeWanPrompt,
  WAN_STYLES, WAN_TEMPLATES, WAN_RESOLUTIONS, WAN_NEGATIVE,
  planLongVideo, buildLongScenes,
} from '../src/lib/videoStudio.js'

test('t2v workflow wiring', () => {
  const wf = buildWanWorkflow({ prompt: 'a cat running', width: 832, height: 480, frames: 81, steps: 25, cfg: 6, seed: 7 })
  assert.equal(wf['1'].class_type, 'UNETLoader')
  assert.equal(wf['2'].inputs.type, 'wan')
  assert.equal(wf['5'].class_type, 'EmptyHunyuanLatentVideo')
  assert.equal(wf['10'].inputs.latent_image[0], '5')
  assert.equal(wf['10'].inputs.positive[0], '3')
  assert.equal(wf['10'].inputs.seed, 7)
  assert.equal(wf['12'].class_type, 'SaveWEBM')
  assert.equal(wf['12'].inputs.codec, 'vp9')
})

test('i2v workflow uses WanImageToVideo with start image', () => {
  const wf = buildWanWorkflow({ prompt: 'waves moving', startImageName: 'input.png', width: 480, height: 832, frames: 49 })
  assert.equal(wf['5'].class_type, 'LoadImage')
  assert.equal(wf['6'].class_type, 'WanImageToVideo')
  assert.equal(wf['6'].inputs.start_image[0], '5')
  assert.equal(wf['6'].inputs.width, 480)
  assert.equal(wf['10'].inputs.latent_image[0], '6')
  assert.equal(wf['10'].inputs.negative[1], 1)
})

test('styles and templates present', () => {
  assert.ok(WAN_STYLES.length >= 10)
  assert.ok(WAN_TEMPLATES.length >= 10)
  assert.ok(WAN_RESOLUTIONS['832x480'])
  assert.ok(composeWanPrompt('a girl runs', 'anime').includes('anime'))
  assert.ok(WAN_NEGATIVE.includes('subtitles'))
})

test('find output and view url', () => {
  const entry = { outputs: { '12': { images: [{ filename: 'x.png' }], gifs: [{ filename: 'aios/wan_00001_.webm', subfolder: 'aios', type: 'output' }] } } }
  const found = findVideoOutput(entry)
  assert.equal(found.filename, 'aios/wan_00001_.webm')
  assert.equal(wanViewUrl('http://127.0.0.1:8188', found), 'http://127.0.0.1:8188/view?filename=aios%2Fwan_00001_.webm&type=output&subfolder=aios')
  assert.equal(findVideoOutput({ outputs: {} }), null)
})

test('long video plan reaches one minute', () => {
  const plan = planLongVideo({ durationSec: 60, frames: 81, fps: 16 })
  assert.equal(plan.segSec, 5.1)
  assert.ok(plan.segCount >= 12)
  assert.ok(plan.totalSec >= 60)
  const p30 = planLongVideo({ durationSec: 30, frames: 81, fps: 16 })
  assert.ok(p30.totalSec >= 30 && p30.segCount < plan.segCount)
  const scenes = buildLongScenes('ocean waves evaporate and rain falls', plan.segCount, 'docu')
  assert.equal(scenes.length, plan.segCount)
  assert.ok(scenes[0].prompt.includes('part 1 of'))
  assert.ok(scenes[1].beat !== scenes[0].beat)
  assert.ok(scenes[0].prompt.includes('documentary'))
  const viaImages = findVideoOutput({ outputs: { '9': { images: [{ filename: 'wan-video_00001_.webm', subfolder: 'aios', type: 'output' }] } } })
  assert.equal(viaImages.filename, 'wan-video_00001_.webm')
})
