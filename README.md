# Speed Ramp Timeline Editor

A local web tool for reviewing a video, turning static visual ranges into editable speed-ramp blocks, previewing ramped playback, and exporting a full-resolution ramped video with `ffmpeg`.

## Features

- Video preview with play, pause, scrub, source time, and normalized ramped time.
- Timestamp side list that jumps to detected visual states.
- Editable ramp blocks with drag, resize, delete, per-ramp speed, easing, ease-in, and ease-out.
- Global default speed/easing controls for newly generated ramps.
- Save version snapshots to local JSON.
- Export original-resolution ramped video with a live `ffmpeg` progress bar.

## Requirements

- Node.js 18+
- `ffmpeg` and `ffprobe` available on your `PATH`
- A local source video named `playtest.mov` in the project root

## Quick Start

```bash
npm start
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173).

By default, the server looks for:

- `playtest.mov`
- `playtest_phone_visual_timestamps.md`

The timestamp markdown is included as an example of the expected format. Large media files, screenshots, exports, and local save snapshots are ignored by git.

## Saving And Exporting

- `Save version` writes incremented local snapshots to `speed-ramp-saves/`.
- `Export ramped video` writes rendered video files to `exports/`.

Both directories are intentionally ignored so public commits stay small and do not include private media.
