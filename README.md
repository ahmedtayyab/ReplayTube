# ReplayTube

Chrome extension that shows which YouTube videos **you** rewatched — with names and clickable links — filtered by the last X days / months / year.

All watch data is stored **only on your device**. Nothing is uploaded.

**Built by [Ahmad Tayyab](https://github.com/ahmedtayyab)**

## How it works

1. You install the extension and open the popup — a **first-run guide** explains privacy, when watches are saved, loops, and filters. You can reopen it anytime via **How it works**.
2. **Opt in** to tracking (off by default). Data stays on your device only.
3. From that moment on, ReplayTube privately logs videos you open on YouTube into local Chrome storage.
4. Open the popup to see videos watched **more than once** in your chosen time range.
5. If you ask for a longer range than has been tracked yet, it tells you how much local data is available.

ReplayTube does **not** read YouTube’s official watch history page or use the YouTube Data API. It only records when you open a video while tracking is enabled.

### When a watch is saved

| Action | When it counts |
| --- | --- |
| Open / click a video | Within about **1 second** of opening |
| Open the same video again | Counts again if more than **~5 seconds** since the last saved open |
| Refresh spam within ~5 seconds | Does **not** add extra watches |
| Loop / full replay | Counts when the video **finishes and starts again** |

**Looped videos count too.** If you put a video on Loop and let it play through again (for example a cover you listen to for hours), each completed playthrough is recorded as another watch — not just the first open.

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
- Permissions are limited to YouTube pages and local storage (needed to detect watches and save them).

### What you should know

- Anyone with access to the **same Chrome profile** on that device can open the popup and see your rewatch list.
- The extension can see which **YouTube** pages you open while it is installed and enabled — not Gmail, Drive, or other Google products beyond YouTube’s site.
- Data does **not** cover watches from before you opted in (or while tracking was off).
- Same video re-opened within ~5 seconds is treated as one open (SPA remounts / double signals won’t inflate counts).
- Opening the same video again after that, or finishing a looped playthrough, counts as another watch.
- **Loops / full replays:** when the player finishes and starts the same video again, that playthrough is counted.
- This is a personal tool for **your** watches only — it cannot and does not view anyone else’s history.

If you want maximum privacy: keep tracking off when not needed, use a dedicated Chrome profile, and don’t enable the extension in Incognito unless you intend to log those watches.

## Load in Chrome (unpacked)

1. Open `chrome://extensions`
2. Turn on **Developer mode**
3. Click **Load unpacked**
4. Select the `extension` folder in this repo
5. Pin ReplayTube, open the popup, and turn on **Track my YouTube watches**
6. Watch YouTube as usual — rewatches will appear after you revisit videos

## Project layout

```
extension/
  manifest.json
  background/service-worker.js
  content/watch-tracker.js
  lib/storage.js
  popup/
  icons/
```
