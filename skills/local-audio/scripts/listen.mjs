// In-memory listening excerpts for a Codex Node REPL with audio results.
import { execFileSync } from 'node:child_process'
import { statSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'

const MAX_SECONDS = 20
const formats = 'wav,mp3,flac,aiff,ogg,aac,mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,caf,w64,wv,asf'
const inputFlags = ['-protocol_whitelist', 'file', '-format_whitelist', formats]

function localFile(path) {
  if (typeof path !== 'string') throw new TypeError('Provide a local file path')
  const file = path.startsWith('~/') ? join(homedir(), path.slice(2)) : path
  if (!isAbsolute(file)) throw new Error('Use an absolute local path or ~/path')
  if (!statSync(file).isFile()) throw new Error('Expected a regular file')
  return file
}

function run(tool, args) {
  try {
    return execFileSync(tool, ['-v', 'error', ...args], {
      stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 5 * 1024 * 1024, timeout: 25000
    })
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('Missing executable on PATH: ' + tool)
    const detail = error.stderr?.toString().trim().slice(0, 300)
    throw new Error(tool + ' failed: ' + (detail || error.code || error.signal || 'unknown error'))
  }
}

export function inspect(path) {
  const json = run('ffprobe', [...inputFlags, '-select_streams', 'a:0',
    '-show_entries', 'stream=codec_name,sample_rate,channels,duration:format=duration',
    '-of', 'json', localFile(path)])
  const { streams, format } = JSON.parse(json)
  const stream = streams?.[0]
  if (!stream) throw new Error('No audio stream found')
  const duration = Number(stream.duration) || Number(format?.duration)
  return { codec: stream.codec_name, sampleRate: Number(stream.sample_rate),
    channels: stream.channels, duration: Number.isFinite(duration) ? duration : null }
}

// A sized PCM header lets audio clients read the duration without seeking.
function wave(pcm, rate, channels) {
  const h = Buffer.alloc(44)
  h.write('RIFF', 0)
  h.writeUInt32LE(36 + pcm.length, 4)
  h.write('WAVEfmt ', 8)
  h.writeUInt32LE(16, 16)
  h.writeUInt16LE(1, 20)
  h.writeUInt16LE(channels, 22)
  h.writeUInt32LE(rate, 24)
  h.writeUInt32LE(rate * channels * 2, 28)
  h.writeUInt16LE(channels * 2, 32)
  h.writeUInt16LE(16, 34)
  h.write('data', 36)
  h.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([h, pcm])
}

export async function listen(repl, path, {start = 0, seconds = MAX_SECONDS} = {}) {
  if (typeof repl?.emitAudio !== 'function') throw new Error('Audio tool results unavailable')
  if (!Number.isFinite(start) || start < 0 || !Number.isFinite(seconds) ||
      seconds <= 0 || seconds > MAX_SECONDS) {
    throw new RangeError('Use a nonnegative start and 0 < seconds <= ' + MAX_SECONDS)
  }
  const file = localFile(path)
  const info = inspect(file)
  const channels = info.channels === 1 ? 1 : 2
  const rate = Math.min(info.sampleRate, 48000)
  const pcm = run('ffmpeg', ['-nostdin', '-xerror', ...inputFlags,
    '-ss', String(start), '-i', file, '-t', String(seconds), '-map', '0:a:0',
    '-ac', String(channels), '-ar', String(rate), '-f', 's16le', 'pipe:1'])
  if (!pcm.length) throw new Error('Empty excerpt. Check the start time and input.')
  const duration = pcm.length / (rate * 2 * channels)
  const result = { start, end: start + duration, duration, sampleRate: rate, channels }
  await repl.emitAudio('data:audio/wav;base64,' + wave(pcm, rate, channels).toString('base64'))
  return result
}
