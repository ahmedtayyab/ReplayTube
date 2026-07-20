# ReplayTube — Coding cheat sheet

What you need to know as a developer: **constants, shapes, messages, and where logic lives.**

---

## 1. Magic numbers (times & limits)

| Constant | Value | File | Meaning |
|---|---|---|---|
| `DEBOUNCE_MS` | **800** | `content/watch-tracker.js` | Wait after URL change before recording (SPA flicker) |
| `SESSION_GAP_MS` | **5_000** (5s) | `lib/storage.js` | Same `videoId` open again within 5s → **not** a new watch |
| `LOOP_GAP_MS` | **2_000** (2s) | `lib/storage.js` | Ignore duplicate loop signals within 2s |
| Loop UI debounce | **1_500** (1.5s) | `content/watch-tracker.js` | `lastLoopAt` guard in content script |
| `LOOP_NEAR_END` | **0.9** | `content/watch-tracker.js` | Must reach ≥ 90% of duration to count a loop |
| `LOOP_NEAR_START_S` | **2.5** | `content/watch-tracker.js` | After restart, `currentTime` ≤ min(2.5s, 12% of duration) |
| Ended→loop check delay | **400** | `content/watch-tracker.js` | Wait after `ended` to see if player restarted |
| Min duration for timeupdate loop | **3** seconds | `content/watch-tracker.js` | Skip loop math if `duration < 3` |
| `MAX_WATCHES` | **20_000** | `lib/storage.js` | Cap on raw watch events; oldest dropped |
| `DAY_MS` | `24*60*60*1000` | popup + dashboard | Convert filter days → ms |
| `POPUP_LIMIT` | **5** | `popup/popup.js` | Max rows in popup |
| `PAGE_SIZE` | **50** | `dashboard/dashboard.js` | Dashboard pagination |
| Rewatch threshold | **count ≥ 2** | `lib/storage.js` | Listed as rewatch |
| Filter options (days) | `7, 30, 90, 180, 365, all` | popup/dashboard HTML | `all` → `rangeMs = Infinity` |

### Time-range math

```text
rangeStart     = now - rangeMs   (or 0 if "all")
effectiveStart = max(rangeStart, trackingStartedAt)
```

Only events with `watchedAt` in `[effectiveStart, now]` count.

---

## 2. `chrome.storage.local` keys

| Key | Type | Purpose |
|---|---|---|
| `trackingEnabled` | `boolean` | Opt-in switch (default `false`) |
| `trackingStartedAt` | `number \| null` | `Date.now()` first time tracking turned on (never reset on toggle off/on again in current code) |
| `watches` | `WatchEvent[]` | Append-only log of playthroughs |
| `videoTitles` | `Record<videoId, string>` | Trusted titles from network (not DOM) |
| `onboardingDismissed` | `boolean` | Popup first-run dismissed (popup only) |

### `WatchEvent` shape

```js
{
  videoId: string,      // YouTube id from URL
  title: string,        // trusted title OR "Video {id}" placeholder
  url: string,          // https://www.youtube.com/watch?v=...
  watchedAt: number,    // Date.now() ms
  source: "navigate" | "loop"
}
```

### Aggregated video (UI)

```js
{
  videoId, title, url,
  count,                 // playthroughs in range
  firstWatchedAt,
  lastWatchedAt,
  needsTitle?: boolean   // missing from videoTitles
}
```

Sort default: `count` desc, then `lastWatchedAt` desc.

---

## 3. Message protocol (`chrome.runtime.sendMessage`)

All go through `background/service-worker.js`.

| `type` | From | Payload | Returns |
|---|---|---|---|
| `RECORD_WATCH` | content | `{ videoId, title, url, watchedAt, source }` | `{ ok, recorded, reason? }` — `title` is **ignored** for storage |
| `GET_REWATCHES` | popup/dashboard | `{ rangeMs: number \| null }` (`null` = Infinity) | `{ ok, data, repair? }` |
| `SET_TRACKING` | popup | `{ enabled: boolean }` | `{ ok, settings }` |
| `GET_SETTINGS` | (available) | — | `{ ok, settings }` |
| `REPAIR_TITLES` | dashboard | `{ forceAll?, rangeMs? }` | `{ ok, data, repair: { attempted, fixed, failed } }` |
| `DELETE_VIDEO` | dashboard | `{ videoId, rangeMs? }` | `{ ok, removed, deletedEvents, data }` |

### `recordWatch` return reasons

| `reason` | Meaning |
|---|---|
| `missing_video_id` | No id |
| `tracking_disabled` | Opt-in off |
| `title_update_ignored` | Old path; DOM title updates rejected |
| `same_session` | Navigate within `SESSION_GAP_MS` |
| `loop_debounce` | Loop within `LOOP_GAP_MS` |

`recorded: true` → new event appended.

---

## 4. Content script loop condition (coding)

A loop fires when **all** are true on `timeupdate`:

```text
lastTime     >= duration * 0.9
currentTime  <= min(2.5, duration * 0.12)
maxReached   >= duration * 0.9
```

Plus content-side: `now - lastLoopAt >= 1500`.

Then storage still applies `LOOP_GAP_MS` (2000).

**Navigate vs loop:** same `videoId` within 5s as navigate → dropped; loop source → allowed (subject to 2s gap).

---

## 5. Title pipeline (do not “fix” with DOM)

```text
content sends title: ""
storage writes title = videoTitles[id] || "Video {id}"
background: oEmbed → else parse watch HTML → setTrustedTitle(id, title)
```

- Never trust `document.title` / h1 / player text for storage.
- `setTrustedTitle` updates `videoTitles[id]` **and** all matching `watches[].title`.
- Writes go through `withStorageLock` (promise chain) to avoid lost updates.

Duplicate rule: same title string on **2+ different** `videoId`s → clear those trusted entries → refetch.

---

## 6. Call graph (where to edit what)

| Want to change… | Edit |
|---|---|
| Open debounce / loop thresholds | `content/watch-tracker.js` |
| 5s / 2s / max watches | `lib/storage.js` |
| How rewatches are counted | `getRewatches()` in `lib/storage.js` |
| Title fetch URLs / parsing | `background/service-worker.js` |
| Popup top-N | `POPUP_LIMIT` in `popup/popup.js` |
| Dashboard page size | `PAGE_SIZE` in `dashboard/dashboard.js` |
| Permissions / version | `manifest.json` |

---

## 7. MV3 gotchas in *this* project

1. **Service worker** can sleep; messages wake it. Don’t rely on long in-memory state except in-flight maps during one burst.
2. **Content script** dies after extension reload until YouTube tab is refreshed → `Extension context invalidated` if you message without checking `chrome.runtime.id`.
3. **`chrome.storage.local`** is async; concurrent read-modify-write without the lock corrupts `videoTitles`.
4. **Host permissions** required for oEmbed/HTML title fetch and `i.ytimg.com` thumbs.
5. Timestamps are **Unix ms** (`Date.now()`), not YouTube’s clock.

---

## 8. Mental model in code terms

```text
URL videoId  --(800ms)--> RECORD_WATCH
                              |
                    trackingEnabled?
                              |
              gap < 5s navigate? --> drop
              gap < 2s loop?     --> drop
                              |
                         push watches[]
                              |
                         enrich title by id
                              |
GET_REWATCHES(rangeMs) --> filter --> groupBy id
                              |
                         count>=2 --> rewatches
                              |
                    popup: slice(0,5)
                    dashboard: page 50
```

That’s the whole product as numbers + data structures.
