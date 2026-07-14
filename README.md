# ReplayTube

Chrome extension that shows which YouTube videos **you** rewatched — with names and clickable links — filtered by the last X days / months / year.

All watch data is stored **only on your device**. Nothing is uploaded.

**Built by [Ahmad Tayyab](https://github.com/ahmedtayyab)**

## How it works

1. You install the extension and **opt in** to tracking.
2. From that moment on, ReplayTube privately logs videos you open on YouTube into local Chrome storage.
3. Open the popup to see videos watched **more than once** in your chosen time range.
4. If you ask for a longer range than has been tracked yet, it tells you how much local data is available.

## Load in Chrome (unpacked)

1. Open `chrome://extensions`
2. Turn on **Developer mode**
3. Click **Load unpacked**
4. Select the `extension` folder in this repo
5. Pin ReplayTube, open the popup, and turn on **Track my YouTube watches**
6. Watch YouTube as usual — rewatches will appear after you revisit videos

## Privacy

- Tracking is **off by default** (opt-in).
- Data never leaves your browser / machine.
- No account, no server, no analytics.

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
