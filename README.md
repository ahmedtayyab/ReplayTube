# ReplayTube

**Version 0.3.11**

Chrome extension that shows which YouTube videos **you** rewatched — with thumbnails, titles, clickable links, and how many times you played them — filtered by the last X days / months / year.

All watch data is stored **only on your device**. Nothing is uploaded. No server. Free to run.

**Built by [Ahmad Tayyab](https://github.com/ahmedtayyab)** · [Follow on GitHub](https://github.com/ahmedtayyab)

For a full design walkthrough (architecture, restrictions, and why), see [docs/HOW_IT_WORKS.md](docs/HOW_IT_WORKS.md).

## Features

- Opt-in local tracking (off by default)
- First-run guide explaining how watches are saved (reopen via **How it works**)
- Popup rewatch list with **thumbnail**, **title**, **clickable link**, and **Played N times**
- **Full local dashboard** (new tab) for longer history: search, sort, filters, pagination, remove video with confirm
- Time filters: last 7 / 30 / 90 days, 6 months, 1 year, or all tracked time
- Loop / full-replay counting when a video finishes and starts again
- Honest coverage note when less history is available than the filter you picked

## How it works

1. Install the extension and open the popup — a **first-run guide** explains privacy, when watches are saved, loops, and filters.
2. Tap **Got it — turn on tracking** (or enable **Track my YouTube watches**). Data stays on your device only.
3. From that moment on, ReplayTube privately logs videos you open on YouTube into local Chrome storage.
4. Open the popup for a quick rewatch list, or click **Open full dashboard** for a searchable longer list (still 100% local).
5. If you ask for a longer range than has been tracked yet, it tells you how much local data is available.

### Local dashboard

Opens as a normal extension page in a new tab (no website hosting). It reads the same on-device data as the popup and supports:

- Search by title
- Rewatches only **or** all tracked videos
- Sort by most played, last watched, or title
- Time range filters
- Pagination (50 videos per page)
- Thumbnails, play counts, and clickable links
- Credit + **Follow on GitHub** for [Ahmad Tayyab](https://github.com/ahmedtayyab)

ReplayTube does **not** read YouTube’s official watch history page or use the YouTube Data API. It only records when you open a video while tracking is enabled.

### When a watch is saved

| Action | When it counts |
| --- | --- |
| Open / click a video | Within about **1 second** of opening |
| Open the same video again | Counts again if more than **~5 seconds** since the last saved open |
| Refresh spam within ~5 seconds | Does **not** add extra watches |
| Loop / full replay | Counts when the video **finishes and starts again** |

**Looped videos count too.** If you put a video on Loop and let it play through again (for example a cover you listen to for hours), each completed playthrough is recorded as another watch — not just the first open.

### Thumbnails

Thumbnails load from YouTube’s public image CDN (`i.ytimg.com`) using the video ID already saved locally. No YouTube API key and no image files stored by ReplayTube. Opening the popup may briefly request those images from Google’s CDN.

## Prerequisites

- A Chromium-based browser that supports Manifest V3 extensions (e.g. Chrome)
- This extension loaded (unpacked or installed)
- **Track my YouTube watches** turned **on** in the popup
- You open videos on `youtube.com` in a normal browser tab

You do **not** need:

- YouTube Premium
- A ReplayTube account
- An API key
- YouTube watch history to be enabled

## YouTube settings (pause history, etc.)

| Setting | Effect on ReplayTube |
| --- | --- |
| Pause watch history **on** | YouTube stops saving *its* history. **ReplayTube still works** — it logs separately on your device. |
| Pause watch history **off** | Unrelated to ReplayTube; YouTube keeps its own history as usual. |
| Signed out of Google | Still works on YouTube watch pages (video ID / title are read from the page). |
| Incognito / Private window | Watches are **not** logged unless you explicitly allow the extension in Incognito. |
| Cleared extension data / uninstalled | Local ReplayTube history is deleted. |

**Pause history can be on or off** — either is fine for ReplayTube.

## Privacy & concerns

### What ReplayTube does

- Tracking is **off by default** (opt-in).
- Stores watch events in `chrome.storage.local` on **this browser profile only**.
- No server, no upload, no sync to ReplayTube, no analytics built into the app.
- Permissions: YouTube pages, YouTube thumbnail CDN, and local storage.

### What you should know

- Anyone with access to the **same Chrome profile** on that device can open the popup and see your rewatch list.
- The extension can see which **YouTube** pages you open while it is installed and enabled — not Gmail, Drive, or other Google products beyond YouTube’s site.
- Data does **not** cover watches from before you opted in (or while tracking was off).
- Same video re-opened within ~5 seconds is treated as one open (SPA remounts / double signals won’t inflate counts).
- Opening the same video again after that, or finishing a looped playthrough, counts as another watch.
- **Loops / full replays:** when the player finishes and starts the same video again, that playthrough is counted.
- Thumbnails are fetched from YouTube’s CDN only when you view the list in the popup.
- This is a personal tool for **your** watches only — it cannot and does not view anyone else’s history.

If you want maximum privacy: keep tracking off when not needed, use a dedicated Chrome profile, and don’t enable the extension in Incognito unless you intend to log those watches.

## Load in Chrome (unpacked)

1. Open `chrome://extensions`
2. Turn on **Developer mode**
3. Click **Load unpacked** (or **Reload** if already loaded)
4. Select the `extension` folder in this repo
5. Pin ReplayTube, open the popup, and turn on tracking
6. Watch YouTube as usual — rewatches appear after you play the same video more than once

## Project layout

```
extension/
  manifest.json
  background/service-worker.js
  content/watch-tracker.js
  lib/storage.js
  popup/
  dashboard/
  icons/
```
