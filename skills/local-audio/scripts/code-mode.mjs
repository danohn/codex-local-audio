// Private bridge for a nested Code Mode shell call. Never echo the payload as text.
import { listen } from './listen.mjs'

const MAX_SECONDS = 3 // 48 kHz stereo PCM16 plus WAV header is < 770 kB after base64.
const [file, startArg = '0', secondsArg = String(MAX_SECONDS)] = process.argv.slice(2)
const seconds = Number(secondsArg)

try {
  if (process.stdout.isTTY) throw new Error('Use a nested Code Mode call with captured stdout')
  if (seconds > MAX_SECONDS) throw new RangeError('Code Mode windows are limited to 3 seconds')
  let block
  const clip = await listen({
    emitAudio(url) {
      block = { type: 'audio', mimeType: 'audio/wav', data: url.slice(url.indexOf(',') + 1) }
    }
  }, file, {start: Number(startArg), seconds})
  if (clip.duration < 0.025) throw new Error('Code Mode needs at least 25 ms of audio')
  process.stdout.write(JSON.stringify({clip, block, length: block.data.length}))
} catch (error) {
  process.stderr.write(error.message + '\n')
  process.exitCode = 1
}
