---
name: course-shelf
description: The user's video courses and recorded lectures, where they stopped, the part (section) they are in, and each video's subtitles live in their self-hosted course shelf (課架); this skill reads them. Use it first whenever the user asks which course video or lecture they are watching or stopped at, asks about what was just said in the lesson they are on (explain, clarify), or wants a lesson or lecture summarised. Triggers include "what am I watching", "where did I stop in the course", "what was that part about", "summarise this lesson", "我課看到哪", "這堂課看到哪", "剛剛那段在講什麼", "這段在說什麼", "幫我整理這堂課重點", "整理剛看完的講座", "上一堂講了什麼", "影片書籤", "剛剛的書籤", "看我剛剛的書籤", "課上的備註", "學習卡答案". Books, ebooks and audiobooks belong to the tandem skill, not this one. Read-only.
---

# Course shelf

The course shelf keeps the user's course videos, their playback position, the parts (sections) of each video and its subtitles on their own server. The `course-shelf` command in this skill's `bin/` folder reads them. It only reads: it never changes progress, favourites or anything else.

## Setup check

Run `bin/course-shelf now` (path relative to this skill's folder). If it fails, show the user the error line it printed and stop; do not guess what they are watching. The command reads its settings from an environment variable or `~/.config/course-shelf/agent.env`:

```
COURSE_SHELF_URL=https://shelf.example.ts.net   # default http://127.0.0.1:8850
```

Exit codes: 2 cannot connect, 4 not found (also a malformed video id, a video without subtitles, or a part number out of range), 5 unexpected reply, 64 wrong usage. Lines in `agent.env` may end with a `# comment`.

## Commands

Part numbers are 0-based: part 0 is the first part. Each part also has `number`, the 1-based number to show the user. Times are `H:MM:SS`.

| Command | Returns |
|---|---|
| `course-shelf now [N]` | JSON: `current` (video, `position`, `clock`, `part`, `watched_at`, `ago_sec`), `context` (subtitles from 3 minutes before to 1 minute after the position), `context_note` (`no_sub` when the video has no subtitles), `recent` (last N videos, default 5, max 20) |
| `course-shelf text <id> [part]` | plain text subtitles of the whole video, or of one part; about one line per 30 seconds, each starting with `[H:MM:SS]`; with parts, each part starts with a `## <number>. <title>（<time>）` heading |
| `course-shelf video <id>` | JSON: the video, its `parts` (`n`, `number`, `title`, `start`, `end`), `stamps` (days it was watched), `prev` / `next` lessons |
| `course-shelf notes [N]` | JSON: latest notes and video bookmarks, default 10, N 1–200 |
| `course-shelf notes --video <id> [N]` | Notes for one video |
| `course-shelf notes --course <id or name> [N]` | Notes for one course |
| `course-shelf shot <note id> <output path>` | Downloads the existing JPEG screenshot to a local file; missing screenshot: exit 4 |
| `course-shelf card <video id>` | JSON: learning card, answers and grades; no card: exit 4 |
| `course-shelf search <words>` | JSON `results`: videos whose title, course name or chapter matches, at most 30, recently watched first |
| `course-shelf course <id or name>` | JSON: one whole course in order, chapters with their videos; each video has `number` (in the course) and `number_in_chapter`. Not found or more than one match: exit 4, and the message lists every course |

## Video bookmarks and notes

Triggers: 「影片書籤」「剛剛的書籤」「看我剛剛的書籤」「課上的備註」「學習卡答案」. If the user only says 「書籤」 and might mean a book in the tandem skill, first ask whether they mean a video or a book; do not assume.

For recent bookmarks, start with `course-shelf notes`, not the current playback position. Filter with `--video` or `--course` when specified. A bookmark is a note with empty `text`, not a separate record type. Show times as `H:MM:SS`. Each note includes subtitle context from 60 seconds before to 30 seconds after its position. `context_note: orphan` means the original video is no longer in the catalog; `context_note: no_sub` means subtitles are unavailable. Do not invent missing context.

To look at a screenshot, run `course-shelf shot <note id> <output path>`, then view the downloaded file with the available image viewer. Use `course-shelf card <video id>` to read learning-card answers and existing grades.

This skill remains read-only: it never creates notes, captures new screenshots, imports cards or writes grades. Only use the separate `course-shelf-cards` skill for imports or grading explicitly requested by the user.

## How to answer

1. Start with `course-shelf now`. If `current.ago_sec` is more than about an hour, ask the user whether they mean that video before going on. For another video, find it with `search`, or with `course` when the user names a lesson by its number ("the third lesson of …").
2. Stuck in the middle ("what was that about?"): use `context`, mostly the minute or two before the position. Name the video, the part and the time.
3. Summarising a lesson: fetch `text <id>`; for a long video, fetch it part by part with `text <id> <part>`. Follow the parts as the outline and give an approximate time for each point.
4. Quote the speaker exactly when you quote, and keep your own explanation separate.
5. Subtitles come from speech recognition and can contain wrong words. Flag words you are unsure of instead of guessing.
6. `position` reaches the server about every 5 seconds while playing, and on pause, so it can lag that much.
