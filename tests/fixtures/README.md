# Media fixture provenance

`tiny-video.mp4` is a one-second, 16×16 black MP4 containing a 25 fps H.264
High-profile video stream and an AAC-LC 8 kHz mono audio stream.

It was generated on 2026-08-09 with FFmpeg 6.0 for arm64 from the temporary
[`ffmpeg-static@5.3.0`](https://github.com/eugeneware/ffmpeg-static) package.
That package is licensed
[`GPL-3.0-or-later`](https://github.com/eugeneware/ffmpeg-static/blob/master/LICENSE).
It was used only to generate this fixture and is not an application dependency.

```bash
ffmpeg -f lavfi -i color=c=black:s=16x16:d=1 -f lavfi -i anullsrc=r=8000:cl=mono -shortest -c:v libx264 -pix_fmt yuv420p -c:a aac -y tests/fixtures/tiny-video.mp4
```

The fixture is 2,929 bytes and has SHA-256
`409a6cb456c09e927fe63d78cb88e078ae8e75b3a1fec9f2551ca9a58298705f`.

Verification with `ffmpeg -hide_banner -i tests/fixtures/tiny-video.mp4 -f null -`
reported:

```text
Duration: 00:00:01.00
Video: h264 (High), yuv420p, 16x16, 25 fps
Audio: aac (LC), 8000 Hz, mono
```
