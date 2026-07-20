# ReplayTube — How It Works (Design Document)

**Audience:** anyone who wants to understand the project theoretically  
**Version covered:** 0.3.8  
**Author / builder credit:** Ahmad Tayyab ([github.com/ahmedtayyab](https://github.com/ahmedtayyab))

---

## 1. What problem does this solve?

YouTube does not give apps a reliable way to answer:

> “Which videos did *I* rewatch in the last X days?”

People can open YouTube’s own History page, but:

- There is **no public API** for personal watch history.
- History can be paused, incomplete, or hard to filter for *rewatches* (same video, multiple times).
- Looped listening (e.g. a cover on repeat for hours) is not presented as “played N times.”

**ReplayTube** is a Chrome extension that answers that for **the person using the browser**, by:

1. Logging watches **from the moment they opt in**
2. Storing everything **only on their device**
3. Showing videos played **more than once**, with filters, thumbnails, links, and play counts

It is **not** a tool to view anyone else’s history.

---

## 2. The big constraint: YouTube does not expose watch history to developers

### What users can do
A logged-in person can view their own history at YouTube / Google My Activity.

### What developers cannot do
The YouTube Data API **does not** provide an authenticated “give me this user’s watch history” endpoint. Older playlist-style access to watch history was deprecated / made inaccessible years ago.

So ReplayTube **cannot** call Google and download past rewatches on install.

### Design consequence
| Approach | Chosen? | Why |
|---|---|---|
| Official history API | No | Does not exist for this use case |
| Scrape YouTube History page | Not primary | Fragile (UI changes), incomplete, hard to own |
| Google Takeout import | Future option | Good for backfill, not required for MVP |
| **Log watches going forward (local)** | **Yes** | Reliable, private, free, under our control |

That is why the product starts “from now,” and the UI honestly says when less history is available than the filter requested.

---

## 3. High-level architecture (Manifest V3)

Chrome extensions are split into small roles. ReplayTube uses four main pieces:

```
┌─────────────────────┐
│  YouTube tab (page) │
│  content script     │  detects open / loop
└──────────┬──────────┘
           │ chrome.runtime.sendMessage
           ▼
┌─────────────────────┐
│  service worker     │  records watches, fetches titles
│  background/        │
└──────────┬──────────┘
           │ chrome.storage.local
           ▼
┌─────────────────────┐
│  Local storage      │  watches + trusted titles + settings
└──────────┬──────────┘
           │
     ┌─────┴──────┐
     ▼            ▼
  Popup UI    Dashboard UI
  (top 5)     (full list)
```

### Roles

| Piece | File(s) | Job |
|---|---|---|
| **Manifest** | `extension/manifest.json` | Declares permissions, icons, which scripts run where |
| **Content script** | `content/watch-tracker.js` | Runs *inside* YouTube pages; notices navigations and loops |
| **Service worker** | `background/service-worker.js` | Receives events, writes storage, resolves titles |
| **Storage helpers** | `lib/storage.js` | Rules for saving watches, sessions, trusted titles, aggregating rewatches |
| **Popup** | `popup/*` | Quick opt-in + top 5 rewatches |
| **Dashboard** | `dashboard/*` | Full searchable local history (still no server) |

Nothing is uploaded to a ReplayTube backend — there is none.

---

## 4. End-to-end data flow

### 4.1 Opt-in
1. Tracking defaults to **off**.
2. User enables **Track my YouTube watches** (or first-run “Got it — turn on tracking”).
3. `trackingStartedAt` is stored the first time tracking is enabled.
4. From then on, watches may be recorded.

**Why opt-in?** Privacy and trust. The extension can see YouTube page activity; the user must explicitly agree.

### 4.2 Detecting a watch (content script)
On `youtube.com` watch / Shorts pages the content script:

1. Reads the current `videoId` from the URL (`/watch?v=…` or `/shorts/…`).
2. Debounces ~800ms (YouTube is a single-page app; URL/player can flicker).
3. Sends `{ type: "RECORD_WATCH", payload: { videoId, url, source } }` to the background.
4. Does **not** send page titles from the DOM (see §6).

It also listens for:

- YouTube navigation events (`yt-navigate-finish`, history `pushState` / `replaceState`, etc.)
- Video `timeupdate` / `ended` to detect **full playthrough loops**

### 4.3 Recording (service worker + storage)
Background calls `recordWatch()`:

1. Ignore if tracking is off.
2. Apply **session / loop gaps** (see §5).
3. Append `{ videoId, title, url, watchedAt, source }` to the `watches` array.
4. Cap list length (`MAX_WATCHES = 20000`) by dropping oldest events.
5. Kick off **title enrichment** for that `videoId` (oEmbed / watch-page parse).

### 4.4 Showing rewatches (popup / dashboard)
UI asks `GET_REWATCHES` with a time range:

1. Filter watch events to the effective window (max of “user filter start” and `trackingStartedAt`).
2. Group by `videoId`, count playthroughs.
3. **Rewatch** = count ≥ 2.
4. Prefer **trusted titles** from the `videoTitles` map.
5. Popup shows **top 5**; dashboard shows the full filtered list with search/sort/pagination.

Thumbnails use public CDN URLs:

`https://i.ytimg.com/vi/{videoId}/mqdefault.jpg`

No extra video metadata API key is required for that.

---

## 5. Restrictions and rules (and why they exist)

### 5.1 Tracking starts at opt-in only
**Rule:** No history before enable time.  
**Why:** We cannot legally/technically pull full past history via API; claiming otherwise would be dishonest. Coverage messages explain partial ranges.

### 5.2 Open-dedupe window (~5 seconds)
**Rule:** Re-opening the same `videoId` within ~5 seconds does **not** add another watch.  
**Why:** YouTube SPA remounts, refreshes, and double navigation events would inflate counts.  
**Tradeoff:** Extremely rapid intentional re-opens within 5s look like one open. Loops still count via playthrough detection.

### 5.3 Loop detection (separate from open-dedupe)
**Rule:** When a video reaches near the end and restarts near the beginning (Loop / replay), count another playthrough — even inside the 5s open window.  
**Why:** Listening to a cover on loop for hours is a real “rewatch” use case.  
**How:** `timeupdate` / `ended` on the HTML5 video element; small debounce (~1.5–2s) to avoid double-firing.

### 5.4 Loop gap (~2 seconds)
**Rule:** Ignore duplicate loop signals closer than ~2s.  
**Why:** `ended` + seek-to-start can fire overlapping signals for one restart.

### 5.5 Never trust YouTube DOM / player titles for storage
**Rule:** Content script sends empty title; canonical titles come from network lookup keyed by `videoId`.  
**Why:** YouTube SPA often keeps the **previous** video’s title in `document.title`, meta tags, or briefly mismatched player state while the URL/`videoId` is already new. That caused bugs where several different thumbnails shared one wrong title (e.g. all labeled “Tom Odell…”).

### 5.6 Trusted title map (`videoTitles`)
**Rule:** Titles resolved via oEmbed (and HTML fallback) are stored in `videoTitles[videoId]` and win over raw watch-event titles.  
**Why:** One canonical name per ID; repair tools can refresh without rewriting every event by hand.

### 5.7 Serialized storage writes
**Rule:** Title/watch writes go through a lock queue.  
**Why:** Parallel async oEmbed completions were racing: two `get` → modify → `set` operations could overwrite each other and leave polluted or missing titles.

### 5.8 Duplicate-title repair
**Rule:** If the same display title is attached to **two different** `videoId`s, treat as pollution and re-fetch.  
**Why:** That pattern is the fingerprint of SPA title lag. Dashboard **Fix titles** can force a full refresh.

### 5.9 Popup shows top 5 only
**Rule:** Popup lists at most five rewatches for the active filter.  
**Why:** Popup is a glance UI; thousands of rows belong on the local dashboard.

### 5.10 Extension context invalidation
**Rule:** Content script checks `chrome.runtime.id` and tears down quietly if the extension was reloaded.  
**Why:** Reloading the extension while a YouTube tab stays open leaves an old content script that throws `Extension context invalidated` when messaging. Harmless but noisy; users should refresh YouTube tabs after reload.

### 5.11 Incognito
**Rule:** By default, extension does not run in Incognito unless the user allows it.  
**Why:** Chrome privacy model; private sessions stay private unless explicitly opted in.

### 5.12 Permissions (minimal)
| Permission | Why |
|---|---|
| `storage` | Save watches/settings locally |
| `https://www.youtube.com/*` (and `youtube.com`) | Content script + title fetch |
| `https://i.ytimg.com/*` | Load thumbnails in popup/dashboard |

No broad “read all websites,” no identity API, no remote ReplayTube server.

---

## 6. How titles are resolved (important)

```
Record watch with videoId
        │
        ▼
Try YouTube oEmbed (?url=watch?v=ID)
        │
   success? ──yes──► setTrustedTitle(videoId, title)
        │
        no
        ▼
Fetch watch page HTML, parse videoDetails / <title>
        │
   success? ──yes──► setTrustedTitle(...)
        │
        no
        ▼
Show placeholder "Video {id}" until repair succeeds
```

**Why not DOM?** Stale SPA titles.  
**Why oEmbed first?** Lightweight JSON, keyed by URL/`videoId`.  
**Why HTML fallback?** Some environments block or fail oEmbed from the service worker; watch-page parse still uses existing YouTube host permission.

Display always prefers `videoTitles[videoId]` when present.

---

## 7. What “rewatch” means in this product

A **rewatch (listed item)** is a `videoId` with **count ≥ 2** inside the selected time window (clipped to available tracking start).

Count increases when:

- User opens the video again after the open-dedupe window, or
- A full loop/playthrough completes

Count does **not** mean “YouTube History entries.” It means **ReplayTube local playthrough events**.

---

## 8. Where data lives

| What | Where |
|---|---|
| Extension source code | Project folder `ReplayTube/extension/` |
| User watch data | Chrome `chrome.storage.local` for that profile + extension ID |

On Windows, Chrome keeps extension local storage under something like:

`%LOCALAPPDATA%\Google\Chrome\User Data\Default\Local Extension Settings\<extension-id>\`

That is **not** a human-edited JSON file in the repo. Clearing extension data / uninstalling removes it.

**Cost:** $0 hosting. Storage is on the user’s machine.

---

## 9. UI layers and why both exist

### Popup
- Opt-in toggle
- Privacy reminder
- Time filter
- Top 5 rewatches + “Played N times”
- Link to dashboard / how-it-works

**Why:** Fast check without leaving the current tab.

### Dashboard (extension page tab)
- Search, sort, range, rewatches vs all tracked
- Pagination
- Fix titles
- Creator credit + GitHub follow

**Why:** Scales when history grows; still 100% local (`chrome-extension://…/dashboard/…`).

---

## 10. What YouTube settings do *not* block ReplayTube

| YouTube setting | Effect on ReplayTube |
|---|---|
| Pause watch history ON | YouTube stops *its* history; ReplayTube still logs if opted in |
| Pause watch history OFF | Irrelevant to ReplayTube |
| Signed out | Still works if watch pages load (ID from URL) |
| Incognito | Not tracked unless extension allowed there |

ReplayTube does not read YouTube’s history database; it observes the user’s browsing in the tab.

---

## 11. Known limitations (by design or by platform)

1. **No past history before install/opt-in** (unless a future Takeout import is added).
2. **Same Chrome profile** can see the list (local, not encrypted against other users of that profile).
3. **Content script depends on YouTube’s page structure** for loop detection; YouTube UI changes can break loops until updated.
4. **Title fetch needs network** to YouTube; offline, titles may stay placeholders until repair.
5. **Unpacked reloads** require refreshing open YouTube tabs to replace old content scripts.
6. **Not multi-device sync** (would need cloud and would cost / change privacy story).

---

## 12. Why these decisions were made (summary)

| Decision | Motivation |
|---|---|
| Local-only logging | Free for developer, private for user, no API |
| Opt-in default off | Consent and trust |
| Honest coverage messages | Partial data should not look like full-year history |
| Ignore DOM titles | Prevented repeated wrong-title bugs |
| oEmbed + HTML title repair | Correct names keyed by video ID |
| Storage write lock | Stop parallel title writes from clobbering each other |
| Session vs loop rules | Refresh spam ≠ rewatch; intentional loops do count |
| Popup top 5 + dashboard | Glance vs power-user browsing |
| Minimal permissions | Chrome Web Store / user trust |

---

## 13. Mental model in one paragraph

ReplayTube is a **personal, opt-in recorder** that runs in your Chrome profile: whenever you open or fully loop a YouTube video after enabling tracking, it stores the video ID and time locally, later attaches the correct title by ID, and aggregates “played more than once” into filterable lists. It exists because Google does not offer developers your watch history API, and because a cloud service would be unnecessary cost and privacy risk for this problem.

---

## 14. Related files to read in the repo

- `extension/manifest.json` — permissions and wiring  
- `extension/content/watch-tracker.js` — detection on YouTube  
- `extension/lib/storage.js` — session rules, trusted titles, aggregation  
- `extension/background/service-worker.js` — messaging, title fetch, repair  
- `extension/popup/` — quick UI  
- `extension/dashboard/` — full local UI  
- `README.md` — user-facing install / privacy notes  

---

*This document explains the theory and design of ReplayTube as implemented in this repository. Product behavior should always be verified against the current code if the two diverge.*
