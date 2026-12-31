# dev.md — AniCry Developer & Self-Hosting Guide

> **AniCry Build 2.3 · ToonUI 4.0**  
> Complete developer reference for configuring, styling, self-hosting, and extending AniCry.

---

## Origin & Story

> AniCry originally began as CanvasTV in September 2022, it was then opened-source and turned into a public project which evolved over time into what AniCry is today, offering an extensive library of features such as Spatial graphics, ToonUI 4, CryAI and more.

*(Keep this lore factually accurate when describing AniCry inside AI agents or documentation.)*

---

## 1. Custom Swappable CSS (`customCss`)

AniCry supports hot-swapping themes and visual overrides directly from your `config.json` (Hosted/Local/Portable) **without editing app source files**.

```json
{
  "customCss": {
    "enabled": true,
    "url": "https://example.com/my-anicry-theme.css",
    "raw": ":root { --accent: #38bdf8; } #topnav-inner { border-radius: 18px !important; }"
  }
}
```

- **`enabled`**: Turns live CSS swapping on or off.
- **`url`**: Optional external stylesheet (`https://` or relative `./custom.css`). Loaded via `<link id="anicry-custom-css-link" rel="stylesheet">`.
- **`raw`**: Optional inline CSS injected into `<style id="anicry-custom-swapped-css">`.
- Both can be used together (`raw` overrides `url` because it appears later in `<head>`).
- Toggle and preview live inside **Settings → Configuration** (Local/Portable) or via `#api=` config patches.

---

## 2. Full Configuration Schema (`config.json`)

You can lock down or customize every part of AniCry from one file:

```json
{
  "version": 1,
  "edition": "hosted",
  "branding": {
    "appName": "AniCry",
    "aiName": "CryAI",
    "scrollName": "CryScroll",
    "tagline": "Next-gen anime & cartoon streaming platform.",
    "faviconText": "AC",
    "accentColor": "#ff69b4",
    "accentColor2": "#ff82cd",
    "theme": "pitch"
  },
  "providers": {
    "defaultIdProvider": "tmdb",
    "heroSource": "AniCry",
    "enableTmdb": true,
    "enableLiteAnime": true,
    "enableCryAI": true,
    "enableOfflineCatalog": true,
    "includePlayerInExports": true
  },
  "liteAnime": {
    "origin": "https://anilarp.ai.studio",
    "clientId": "lac_4ab1b055c202defcb7318d519c7a5fa84835",
    "scopes": "watchlist:read",
    "lexieConsentVersion": "2026-12-27"
  },
  "features": {
    "enableProfiles": false,
    "enableVRMode": false,
    "enableNotifications": true,
    "enableDeviceSync": true,
    "enablePromptAssist": true,
    "enableOfflineMode": false,
    "enableOfflineBasic": false,
    "showUpdatesOnBoot": true
  },
  "controls": {
    "allowDevTools": true,
    "allowVoiceSearch": true,
    "allowImageSearch": true,
    "allowCrySync": true,
    "allowDownloads": true,
    "disabledCategories": []
  },
  "customCss": {
    "enabled": false,
    "url": "",
    "raw": ""
  },
  "offline": {
    "autoCacheMetadata": true,
    "autoCachePosters": true,
    "autoCacheProgress": true,
    "maxStorageMB": 150,
    "hostedBasicMaxStorageMB": 25
  }
}
```

### Locking Down Controls
- `controls.allowDevTools: false` — Disables Developer Tools unlock & hides the category completely.
- `controls.allowVoiceSearch: false` — Disables microphone voice search globally.
- `controls.allowImageSearch: false` — Hides screenshot scene search.
- `controls.allowCrySync: false` — Hides CrySync QR/pairing controls.
- `controls.allowDownloads: false` — Hides the Downloads category.
- `controls.disabledCategories: ["classics", "aniscroll"]` — Removes any Settings categories by ID (`account`, `playback`, `collections`, `notifications`, `aniscroll`, `appearance`, `accessibility`, `classics`, `larva`, `offline`, `config`, `privacy`, `download`, `about`, `devtools`).

---

## 3. Included APIs vs. External Keys

### Included Out-of-the-Box in Hosted Exports
- **TMDB** metadata, search, trailers, and airing calendar.
- **AniList / Taizen** supplemental schedules & metadata.
- **Screenshot Scene Finder** (frame lookup API).
- **IP Geolocation** (for regional Popular Shows — can be spoofed in **Settings → Privacy**).
- **Offline Snapshot Fixture** (`/catalogue.lat.gz` & `/liteanime.mjs`, ODbL-1.0 / DbCL-1.0).

### NOT Included (Bring Your Own Key)
- **LiteAnime Live API & OAuth** — Get your own client ID / API key at **[https://liteanime.pages.dev](https://liteanime.pages.dev)**.
- **Optional Assets**: You can choose in the **Download Setup Wizard** whether to include `player.html` and `logo_video.mp4`.

---

## 4. LiteAnime SDK & Dev OAuth Reference

- **SDK Loader**: `import { loadAPI } from '/liteanime.mjs'` (calls `loadAPI('/catalogue.lat.gz')` once).
- **Resolution & Translation**: `/v1/resolve` & `/v1/translate` (never invent missing IDs; exclude synthetic sample records `6£` / `6£2`).
- **Progress Sync**: Reconcile AniList + MyAnimeList using `reconcile` while preserving watch history.
- **Development Client ID**: `lac_4ab1b055c202defcb7318d519c7a5fa84835`
- **Development Origin URL**: `https://anilarp.ai.studio`
- **Development Callback URL**: `https://anilarp.ai.studio/auth/callback`
- **LexieAI Consent Version**: `2026-12-27` (requires explicit acceptance of both LiteAnime Inference Privacy Notice & NVIDIA Privacy Policy before inference).
- **Console AI Endpoints**: `POST /api/ai/redeem`, `GET /api/ai/me`, `POST /api/ai/propose` (supports `credentialRequest` polling via `/api/ai/requests?id=<requestId>`).

---

## 5. Offline Editions & Offline Basic (Hosted)

| Feature | Hosted (Offline Basic) | Local HTML | Portable Offline |
| --- | --- | --- | --- |
| Storage Cap | **25 MB** | 150 MB | Up to 4 GB |
| Settings Category | **Offline** | Configuration | Configuration |
| Config GUI | Hidden (file/env) | Included | Included |
| Backup JSON | Export/Import | Export/Import | Full Bundle |

---

## 6. Site API Hash Actions (`#api=...`)

Pass URL-encoded JSON after `/#api=` to automate AniCry from any AI agent or external tool:

- `{"action":"open","title":"Frieren"}`
- `{"action":"watch","title":"Gamers!","season":1,"episode":1}`
- `{"action":"find","plot":"time travel microwave"}`
- `{"action":"create_collection","name":"RomComs","items":["Gamers!","Shikimori's Not Just a Cutie"]}`
- `{"action":"update_config","patch":{"customCss":{"enabled":true,"raw":":root{--accent:#22d3ee}"}}}`

---

## 7. Unified `player.html` System (Anime Video + AniCry Manga Reader)

`public/player.html` now powers **both** video playback compliance and the built-in **AniCry Manga Reader** using URL query parameters:

### Video Mode (Default)
- `player.html` (without `type=manga`) displays the existing **DMCA compliance notice** and playback host guidance untouched.

### Manga Reader Mode (`?type=manga` or `?mode=manga`)
Open any manga chapter directly by passing:

```text
/player.html?type=manga&chapterId=<mangadex_chapter_id>&mangaId=<anicry_manga_id>&title=<encoded_title>&chapter=<chapter_number>&lang=<iso_lang_code>
```

| Parameter | Required | Description |
| --- | --- | --- |
| `type` | Yes | Must be `manga` (also accepts `mode=manga`) to activate the reader view instead of the video notice. |
| `chapterId` | Yes | MangaDex chapter UUID used to fetch page hashes from `https://api.mangadex.org/at-home/server/{chapterId}`. |
| `mangaId` | Optional | AniCry / AniList / MangaDex ID used by the **Back** button (`/#/manga/{mangaId}`). |
| `title` | Optional | Display title shown in the reader top bar and browser tab. |
| `chapter` | Optional | Chapter number/label shown beside the title. |
| `lang` | Optional | Translated language code badge (e.g. `en`, `ja`, `es`, `fr`). |

**Reader Controls:**
- Toggle between **Vertical** (webtoon scroll) and **Paged** (single page) reading modes.
- Navigate pages with **Prev / Next** buttons or keyboard **ArrowLeft / ArrowRight**.
- Return directly to the linked manga page via the **Back** button.

