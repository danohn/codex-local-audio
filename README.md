# Local Audio for Codex

Ask Codex to listen to a file by path, even when you haven't attached it to the chat.

> Listen to `./renders/mix B.wav` from 0:42 to 0:55. Is the vocal still clear when the pads enter?

> Compare the first 16 bars of `mix-a.flac` and `mix-b.flac` at 150 BPM. Tell me how the kick and bass interact in each mix.

> Transcribe `./interview.m4a` from 02:15 through 03:00. Give timestamps and flag unclear words.

## Requirements

- A local Codex session with native audio understanding, such as GPT-6.3 Astra.
- Either the Codex Node REPL with `nodeRepl.emitAudio()`, local imports and child processes, or Code Mode with `audio()`, nested shell access, a POSIX shell and Node.js.
- FFmpeg and ffprobe on the decoder's PATH. On macOS with Homebrew, run `brew install ffmpeg` if needed.
- Read access to the recording. Use trusted files.

The helper has no npm dependencies. A plain Node.js terminal can run the tests but cannot send a listening result back to the model.

## Install

In Codex, ask the skill installer to install the following folder.

```text
Use $skill-installer to install https://github.com/danohn/codex-local-audio/tree/main/skills/local-audio
```

Alternatively, run these commands from a terminal on macOS or Linux. The symlink keeps the skill linked to your checkout. Keep the checkout in place and check for an existing installation first.

```sh
git clone https://github.com/danohn/codex-local-audio.git
mkdir -p "$HOME/.agents/skills"
test ! -e "$HOME/.agents/skills/local-audio" && ln -s "$PWD/codex-local-audio/skills/local-audio" "$HOME/.agents/skills/local-audio"
```

Start a new thread. Ask in natural language or name `$local-audio` explicitly. If the skill doesn't appear, restart Codex. See [Codex skills](https://learn.chatgpt.com/docs/build-skills).

## How listening works

1. Codex resolves the file you requested and checks its duration and stream details with ffprobe.
2. The helper asks FFmpeg to decode a bounded excerpt into an in-memory, 16-bit PCM WAV. It keeps mono or stereo, downmixes additional channels and caps the sample rate at 48 kHz.
3. Codex delivers each excerpt once using the available tools, tracks the time covered and reports observations in the original file's timeline.

| Available input or tool | How audio reaches the model |
|---|---|
| Local file with Node REPL | `nodeRepl.emitAudio()` delivers up to 20 seconds per call. |
| Local file with a missing or disconnected REPL | [Code Mode fallback](skills/local-audio/references/code-mode.md) uses a nested Node.js process and `audio(block)` for up to 3 seconds per call to fit shell output limits. |
| Audio block returned by a nested MCP tool | Code Mode forwards the selected block directly with `audio(block)`, without a second decode. |

These window sizes are choices made by the skill. The Code Mode bridge passes encoded audio through captured shell output. Treat that output as sensitive and never print it in chat. If neither route is available, attach a supported audio file in an audio-capable session.

**Privacy.** You can skip the manual attachment step. The audio excerpts still go to the active model as part of the conversation. The helper makes no independent network requests, records no microphone or system output and writes no audio files. Use only recordings you have permission to share.

**Limits.** The first audio stream is used. Listening copies can differ from the original, particularly for surround, high-resolution or floating-point audio. Use source measurements for exact peak levels and sample timing. A long file may require multiple turns. The helper accepts local files only. Web players and streaming previews are outside this skill's scope.

## Development

Run the tests with Node.js 22 or later, FFmpeg and ffprobe. The tests generate temporary synthetic fixtures and use a simulated audio receiver. The FFmpeg build needs MP3 and Opus encoders for the full suite.

```sh
node --test test/listen.test.mjs
```

For a live check, generate a short file outside the repository in a scratch directory.

```sh
ffmpeg -f lavfi -i "sine=frequency=440:duration=0.4" -f lavfi -i "sine=frequency=880:duration=0.4" -filter_complex "[0:a][1:a]concat=n=2:v=0:a=1" check.flac
```

Ask Codex to listen to the file and describe which tone is higher. Verify that an audio result arrives and the second tone is higher. A metadata-only result is insufficient.

[Skill instructions](skills/local-audio/SKILL.md) · [Audio helper](skills/local-audio/scripts/listen.mjs) · [MIT licence](LICENSE)
