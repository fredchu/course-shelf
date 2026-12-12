---
name: course-shelf-cards
description: Write learning cards or grades to the user's self-hosted course shelf (課架). Use only when the user explicitly asks to put or replace a learning card on the course shelf or to grade their learning-card answers (「把學習卡放進課架」「批改學習卡答案」), never otherwise. Reading lessons, video bookmarks, notes or answers alone belongs to the read-only course-shelf skill; books belong to the tandem skill.
---

# Course shelf cards

This skill **writes** to the course shelf. Do not use it merely because the user discusses a card, asks to see answers, or asks for a lesson summary. Importing replaces the shelf's card copy; the original card stays in its source location.

## Configuration and commands

Run `bin/course-shelf-cards` relative to this skill's folder. It uses the same configuration as `course-shelf`: `COURSE_SHELF_URL` in the environment takes precedence over `~/.config/course-shelf/agent.env` (or `$XDG_CONFIG_HOME/course-shelf/agent.env`), default `http://127.0.0.1:8850`. Configuration is data, never executed. Requires a POSIX shell, standard POSIX utilities and curl, not Python or jq.

| Command | Effect |
|---|---|
| `course-shelf-cards import <video id> <card.json>` | PUT the JSON file as the card; prints returned JSON with `version` |
| `course-shelf-cards grade <video id> <prompt id> <grade.md>` | PUT the file's exact text as one prompt's Markdown grade; prints returned JSON |

Exit codes: 2 connection/local I/O failure, 4 not found, invalid identifiers, unreadable input or rejected card/grade (including HTTP 422, with the server's message), 5 unexpected reply, 64 wrong usage. On failure, show the error and stop; do not claim a write succeeded.

## Card format

See [notes and cards](../../docs/notes-and-cards.md) and the [sample card](../../docs/examples/sample-card.json). Use `format: "course-shelf-card/1"`, a nonempty `title`, and nonempty `segments`. Each segment has a unique `id` (`[A-Za-z0-9_-]{1,32}`), `start >= 0`, `end > start`, a nonempty `title`, and a string-array `questions`. Optional segment fields: `beats` (`{at, text}`) and `hint`. Optional `exercises` contain unique `id`, nonempty `title`, Markdown `body`, and `questions`; optional `notes_md` holds other Markdown. IDs are unique across segments and exercises. Each segment or exercise is one answer prompt. The JSON must not exceed 1 MB.

## Grading workflow

1. Only proceed when the user asks for grading. Read the actual card, answers and previous grades with `course-shelf card <video id>` from the read-only skill.
2. Check every answer against the original subtitles using `course-shelf text <video id> [part]`. Fetch multiple parts as needed. Do not grade from memory or the card's hints alone. If subtitles are unavailable, explain the limitation and stop rather than fabricate evidence.
3. Write feedback for each prompt separately: what is correct, what is missing or mistaken, and the correction. Cite subtitle times as `H:MM:SS` for **every point**; distinguish subtitle evidence from your explanation. Flag uncertain speech-recognition words.
4. Save each prompt's feedback to a Markdown file, then run `course-shelf-cards grade <video id> <prompt id> <grade.md>` once per prompt. Do not overwrite answers. Prompts absent from the current card cannot receive a new grade; explain stale answers rather than silently reassigning them.
5. Check each command's exit status and returned JSON before reporting which grades were saved.
