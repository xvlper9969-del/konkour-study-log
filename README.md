# Konkour Study Log Analytics
## آنالیز لاگ مطالعه کنکور

A fully offline-first Progressive Web App (PWA) for tracking, planning, and analyzing study sessions for Konkour (Iranian university entrance exam).

---

### Features

| Module | Description |
|--------|-------------|
| 📊 Dashboard | Live stats: today's study time, streak, pending tasks, mini timeline |
| 📅 Planner | Weekly task planner with done/pending tracking |
| ➕ Add Session | Log study sessions with subject, topic, time, activity type |
| 📜 History | Full session history with search, filter, edit, delete |
| 📈 Analysis | Charts: study trend, subject distribution, insights |
| 📄 Report | Daily report generator with PDF export |

---

### Tech Stack

- **HTML5** — semantic, RTL, mobile-first
- **CSS3** — dark-first, CSS custom properties, no framework
- **Vanilla JavaScript** — ES Modules, no framework
- **IndexedDB** — all data stored locally, fully offline
- **Chart.js** — trend line + subject pie charts
- **jsPDF** — client-side PDF generation
- **Service Worker** — full offline caching

---

### File Structure

```
konkour-study-log/
├── index.html          Main HTML (single page app)
├── main.css            All styles (dark theme, RTL, components)
├── main.js             App entry point, navigation, all UI logic
├── db.js               IndexedDB layer (sessionDB, taskDB, utils)
├── analysis.js         Analysis module (charts, calculations)
├── report.js           Report module (preview, PDF export)
├── manifest.json       PWA manifest
├── sw.js               Service Worker (offline caching)
└── icons/              PWA icons (72px to 512px)
    ├── icon-72.png
    ├── icon-96.png
    ├── icon-128.png
    ├── icon-144.png
    ├── icon-152.png
    ├── icon-192.png
    ├── icon-384.png
    └── icon-512.png
```

---

### Running Locally

Because the app uses ES Modules, it must be served over HTTP (not opened as a file directly).

**Option 1 — Python (no install needed):**
```bash
cd konkour-study-log
python3 -m http.server 8080
```
Then open: `http://localhost:8080`

**Option 2 — VS Code Live Server:**
1. Install the "Live Server" extension in VS Code
2. Open the project folder
3. Click "Go Live" in the bottom bar

**Option 3 — Node.js:**
```bash
npx serve .
```

---

### Deploying to GitHub Pages

1. Push this folder to a GitHub repository
2. Go to Settings → Pages
3. Set source: Branch `main`, folder `/ (root)`
4. Save — your app will be live at `https://username.github.io/repo-name/`

---

### Building an Android APK

1. Deploy to GitHub Pages (see above)
2. Go to [pwabuilder.com](https://pwabuilder.com)
3. Enter your GitHub Pages URL
4. Click **Android** → Configure → **Generate**
5. Download the `.apk` from the zip
6. Install on Android (enable "Unknown sources" first)

---

### Data Storage

All data is stored in **IndexedDB** on the user's device:
- `sessions` store — study session records
- `tasks` store — planner task records
- `localStorage` — subject list, user name, weekly notes

No server. No account. No data leaves the device.

---

### Browser Support

| Browser | Support |
|---------|---------|
| Chrome Android | ✅ Full |
| Firefox Android | ✅ Full |
| Samsung Internet | ✅ Full |
| Chrome Desktop | ✅ Full |
| Firefox Desktop | ✅ Full |
| Safari iOS | ⚠️ Partial (IndexedDB works, some PWA features limited) |

---

### License

MIT — free to use, modify, and distribute.
