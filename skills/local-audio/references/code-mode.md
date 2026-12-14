# Local files when the Node REPL is unavailable

Use this path only when Codex Code Mode exposes both `audio()` and a nested `tools.exec_command` with a POSIX shell and Node.js. Code Mode has no Node imports of its own. The nested process reuses the same decoder as the REPL.

Run the example **inside Code Mode**. Substitute the absolute helper and file paths as JavaScript strings, preserving the shell quoting. Set the start time and requested duration in seconds. Keep each window at most 3 seconds. For multiple windows, advance to the returned end.

```js
const helper = '/absolute/skill/directory/scripts/code-mode.mjs'
const file = '/absolute/path/to/recording.wav'
const start = 0, seconds = 3
const quote = value => "'" + String(value).replaceAll("'", "'\\''") + "'"
if (typeof audio !== 'function') throw new Error('Code Mode audio is unavailable')
const result = await tools.exec_command({
  cmd: 'node ' + [helper, file, start, seconds].map(quote).join(' '),
  max_output_tokens: 800000, yield_time_ms: 30000
})
if (result.exit_code !== 0) throw new Error('Check the path, Node.js, ffmpeg and ffprobe')
let payload
try { payload = JSON.parse(result.output) }
catch { throw new Error('Incomplete audio result. Retry a shorter window.') }
const {clip, block, length} = payload
if (block?.type !== 'audio' || block.mimeType !== 'audio/wav' ||
    !length || block.data?.length !== length || !/^[A-Za-z0-9+/]+={0,2}$/.test(block.data)) {
  throw new Error('Invalid audio payload')
}
audio(block)
text(clip)
```

The shell's captured stdout contains a base64 recording. Never run the bridge as a standalone terminal command, display its stdout, log its result, or send it to a text tool. Only forward the selected audio block and timing metadata. If a result is omitted, retry a smaller window once. Keep at least 25 ms per clip. If necessary, overlap a short final window within the requested range. Report any gap that remains.
