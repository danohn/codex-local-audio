import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { inspect, listen } from '../skills/local-audio/scripts/listen.mjs'

const dir = mkdtempSync(join(tmpdir(), 'local-audio-test-'))
after(() => rmSync(dir, {recursive: true, force: true}))

function render(name, ...args) {
  const path = join(dir, name)
  execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-f', 'lavfi', ...args, path])
  return path
}

function recorder() {
  return { calls: [], async emitAudio(url) {
    assert.ok(url.startsWith('data:audio/wav;base64,'))
    const data = Buffer.from(url.split(',')[1], 'base64')
    assert.equal(data.toString('ascii', 0, 4), 'RIFF')
    assert.equal(data.toString('ascii', 8, 12), 'WAVE')
    assert.equal(data.readUInt32LE(4), data.length - 8)
    assert.equal(data.readUInt32LE(40), data.length - 44)
    this.calls.push(data)
  } }
}

const stereo = render("two notes 'a' ; $x.wav", '-i',
  'aevalsrc=0.1*sin(2*PI*330*t)|0.1*sin(2*PI*770*t):s=48000:d=1.25')

test('stereo sample windows exactly match the source PCM and preserve the file', async () => {
  const original = readFileSync(stereo)
  const offset = original.indexOf('data') + 8
  const sink = recorder()
  const a = await listen(sink, stereo, {seconds: 0.75})
  const b = await listen(sink, stereo, {start: a.end, seconds: 1})
  assert.equal(b.duration, 0.5)
  assert.equal(b.end, 1.25)
  assert.equal(sink.calls[0].readUInt16LE(22), 2)
  assert.equal(sink.calls[0].readUInt32LE(24), 48000)
  assert.deepEqual(Buffer.concat(sink.calls.map(c => c.subarray(44))), original.subarray(offset))
  assert.deepEqual(readFileSync(stereo), original)
})

for (const extension of ['mp3', 'flac', 'm4a', 'aiff', 'ogg', 'webm']) {
  test('mono ' + extension + ' decodes and seeks', async () => {
    const path = render('sample.' + extension, '-i', 'sine=f=440:d=1:r=44100',
      ...(extension === 'ogg' ? ['-c:a', 'flac'] : extension === 'webm' ? ['-c:a','libopus'] : []))
    const sink = recorder()
    assert.equal(inspect(path).channels, 1)
    const clip = await listen(sink, path, {start: 0.25, seconds: 0.5})
    assert.ok(Math.abs(clip.duration - 0.5) < 0.002)
    assert.equal(sink.calls[0].readUInt16LE(22), 1)
    assert.ok(sink.calls[0].subarray(44).some(x => x !== 0))
  })
}

test('a long input emits only one bounded window, with rate capped at 48 kHz', async () => {
  const path = render('long.wav', '-i', 'anullsrc=r=96000:cl=stereo:d=21')
  const sink = recorder()
  const meta = await listen(sink, path)
  assert.equal(meta.duration, 20)
  assert.equal(sink.calls.length, 1)
  assert.equal(sink.calls[0].length, 20 * 48000 * 4 + 44)
})

test('invalid windows and past-end requests never emit', async () => {
  const sink = recorder()
  for (const opts of [{start:-1}, {seconds:0}, {seconds:21}, {start:Infinity}, {seconds:NaN}]) {
    await assert.rejects(listen(sink, stereo, opts), RangeError)
  }
  await assert.rejects(listen(sink, stereo, {start:10}), /Empty excerpt/)
  assert.equal(sink.calls.length, 0)
})

test('rejects URLs, folders, playlists, missing and invalid inputs', async () => {
  const bad = join(dir, 'bad.wav')
  const playlist = join(dir, 'playlist.m3u8')
  writeFileSync(bad, 'not a sound')
  writeFileSync(playlist, '#EXTM3U\n#EXT-X-TARGETDURATION:2\n#EXTINF:1,\n' + stereo + '\n#EXT-X-ENDLIST\n')
  const sink = recorder()
  for (const p of [bad, playlist, dir, join(dir, 'absent.wav'), 'https://example.org/a.mp3']) {
    await assert.rejects(listen(sink, p))
  }
  assert.equal(sink.calls.length, 0)
})

test('reports missing or failing audio output', async () => {
  await assert.rejects(listen({}, stereo), /unavailable/)
  await assert.rejects(listen({emitAudio(){throw new Error('transport failed')}}, stereo), /transport failed/)
})

const bridge = new URL('../skills/local-audio/scripts/code-mode.mjs', import.meta.url)
const runBridge = (...args) => execFileSync(process.execPath, [fileURLToPath(bridge), ...args],
  {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']})

test('Code Mode bridge emits one MCP block matching the REPL bytes for the same range', async () => {
  const sink = recorder()
  const expected = await listen(sink, stereo, {start: 0.25, seconds: 0.5})
  const {clip, block, length} = JSON.parse(runBridge(stereo, '0.25', '0.5'))
  assert.deepEqual(clip, expected)
  assert.equal(block.type, 'audio')
  assert.equal(block.mimeType, 'audio/wav')
  assert.equal(block.data.length, length)
  assert.deepEqual(Buffer.from(block.data, 'base64'), sink.calls[0])
})

test('Code Mode default bounds the largest stereo payload and returns precise EOF', () => {
  const file = render('window.wav', '-i', 'sine=f=660:r=48000:d=3.5', '-ac', '2')
  const output = runBridge(file)
  assert.ok(output.length < 770000)
  assert.equal(JSON.parse(output).clip.end, 3)
  assert.equal(JSON.parse(runBridge(file, '3')).clip.end, 3.5)
})

test('Code Mode rejects invalid durations, an excessively short tail and remote input', () => {
  for (const args of [[stereo, '0', '3.1'], [stereo, '0', 'NaN'], [stereo, '1.24'],
    [stereo, '-1'], ['https://example.org/sample.wav']]) {
    assert.throws(() => runBridge(...args), error => error.status === 1 && !error.stdout)
  }
  assert.equal(JSON.parse(runBridge(stereo, '0', '0.025')).clip.duration, 0.025)
})
