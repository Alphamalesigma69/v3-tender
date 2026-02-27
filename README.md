# JBILMO BHARAT TENDER 🇮🇳
### Indian PSU Procurement Intelligence Platform — Gemini AI Edition (v3)

A lightweight, production-ready web platform that fetches and displays **live tender data from official Indian PSU websites** using **Google Gemini 1.5 Flash AI** — directly from the browser. No server. No timeout. Completely free.

---

## 🧠 How The AI Works (v3 Architecture)

```
Your Browser
    │
    ▼
Free CORS Proxy ──── fetches ──── PSU Portal (eTenders, eProcure, TenderWizard)
    │
    ▼ (raw HTML → plain text)
Google Gemini 1.5 Flash API  ←── your free API key
    │
    ▼ (structured JSON)
Dashboard renders live tender cards
```

**Gemini reads the page like a human.** It understands context, varied layouts,
inconsistent date formats, and extracts all fields accurately — not regex guessing.

---

## 🗂 Project Structure

```
jbilmo-bharat-tender/
├── index.html                  → Redirects to login
├── login.html                  → Login page
├── dashboard.html              → Main dashboard UI
├── js/
│   ├── config.js               → YOUR API KEY goes here (gitignored)
│   ├── gemini.js               → AI extraction engine (CORS proxy + Gemini)
│   └── dashboard.js            → Dashboard logic, filters, rendering
├── assets/
│   └── logo.svg
├── netlify.toml                → Netlify deploy config (no functions needed)
├── .gitignore                  → Protects config.js from being pushed
├── package.json
└── README.md
```

---

## 🔐 Login Credentials

| Field    | Value       |
|----------|-------------|
| Username | `Anshuman`  |
| Password | `jbil@1234` |

---

## 🚀 Full Setup & Deployment Guide

### STEP 1 — Get Your Free Gemini API Key

1. Go to → **https://aistudio.google.com/app/apikey**
2. Sign in with your Google account
3. Click **"Create API Key"**
4. Select **"Create API key in new project"**
5. Your key appears — it looks like: `AIzaSyXXXXXXXXXXXXXXXXXXXXXX`
6. Copy it and keep it safe

> **Free Tier Limits:** 15 requests/minute · 1,500 requests/day
> More than enough for this platform.

---

### STEP 2 — Add Your API Key to the Project

Open the file `js/config.js` in any text editor (Notepad, VS Code, etc.)

You will see:
```javascript
const JBILMO_CONFIG = {
  GEMINI_API_KEY: 'PASTE_YOUR_GEMINI_API_KEY_HERE',
};
```

Replace `PASTE_YOUR_GEMINI_API_KEY_HERE` with your actual key:
```javascript
const JBILMO_CONFIG = {
  GEMINI_API_KEY: 'AIzaSyXXXXXXXXXXXXXXXXXXXXXX',
};
```

Save the file.

> ⚠️ **config.js is listed in .gitignore** — it will NEVER be pushed to GitHub.
> Your API key stays on your local machine only.

---

### STEP 3 — Test Locally First

Simply open `login.html` in your browser (double-click the file).
- Login with `Anshuman` / `jbil@1234`
- Click **SYNC TENDERS**
- Wait 20–40 seconds while Gemini AI fetches and reads the portals
- Tender data appears

If you see an error about the API key — go back to Step 2.

---

### STEP 4 — Push to GitHub

Open terminal inside your project folder:

```bash
# Full reset and fresh push (replaces everything in your repo)
rm -rf .git
git init
git branch -M main
git add .
git commit -m "JBILMO BHARAT TENDER v3 – Gemini AI Edition"
git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPO_NAME.git
git push -u origin main --force
```

> Notice: `.gitignore` ensures `js/config.js` is NOT included in this push.
> Your API key never goes to GitHub.

---

### STEP 5 — Deploy on Netlify

1. Go to **https://netlify.com** → sign in with GitHub
2. Click **"Add new site"** → **"Import an existing project"**
3. Choose **"Deploy with GitHub"** → select your repo
4. Configure:
   - **Branch:** `main`
   - **Build command:** *(leave blank)*
   - **Publish directory:** `.`
5. Click **"Deploy site"**
6. Your site goes live at: `https://random-name.netlify.app`

---

### STEP 6 — Add API Key to Your Deployed Site

Since `config.js` was not pushed to GitHub (it's gitignored), you need to
add your API key to the live Netlify site separately.

**Method: Upload config.js manually via Netlify**

1. Go to your Netlify site dashboard
2. Click **"Deploys"** tab
3. Scroll down to **"Deploy manually"** section
4. Drag and drop ONLY your `js/config.js` file
5. Netlify will inject it into your live site

**Alternative: Use Netlify's file editor**
1. Go to site dashboard → **"Functions"** → **"Site files"**
2. Navigate to `js/`
3. Create `config.js` and paste the content with your real API key

---

## ⚠️ Important Security Note

Your Gemini API key is stored in `config.js` which runs in the browser.
This means anyone who views your page source can technically see it.

**For a private internal tool (like this one with login), this is acceptable.**

To fully protect it:
- Set usage restrictions on your key at **https://aistudio.google.com/app/apikey**
- Click your key → **"Edit"** → restrict to your Netlify domain only

---

## 🕐 Expected Loading Times

| Step | Time |
|------|------|
| CORS proxy fetching 3 PSU portals | 5–15 seconds |
| Gemini reading + extracting each portal | 5–10 seconds |
| Total (3 sources, 1.5s delay between) | **20–45 seconds** |

The dashboard shows live progress messages during loading.

---

## ➕ Adding More PSU Sources

Open `js/gemini.js` and add to the `PSU_SOURCES` array:

```javascript
{
  name:      'Coal India Limited',
  url:       'https://www.coalindia.in/en-us/tenders.aspx',
  color:     '#8B4513',
  sourceUrl: 'https://www.coalindia.in',
},
```

No parser function needed — Gemini handles any page automatically.

---

## 🛠 Troubleshooting

### "Gemini API Key Not Set"
→ Open `js/config.js` and paste your key correctly.

### "Gemini API key is invalid or expired"
→ Go to https://aistudio.google.com/app/apikey and create a new key.

### "Gemini rate limit reached"
→ You hit 15 requests/minute. Wait 60 seconds and try again.

### "All CORS proxies failed"
→ The PSU portal is blocking all external requests today. Try again later.
→ Or the CORS proxy services are temporarily down.

### Portal shows ⚠ unavailable
→ That specific PSU website is unreachable right now. Others still load.

### Site works locally but not on Netlify
→ You forgot to add `config.js` to your deployed site (Step 6 above).

---

## 📋 Features

- ✅ True AI extraction using Google Gemini 1.5 Flash
- ✅ Runs entirely in the browser — no server timeout issues
- ✅ 3 reliable PSU sources (expandable to any number)
- ✅ CORS proxy with 3-layer fallback
- ✅ Live progress messages during AI fetch
- ✅ Status filtering (Open / Closed / Awarded)
- ✅ Search across all tenders
- ✅ Winner details when available
- ✅ Auto-refresh every 6 hours
- ✅ API key protected via .gitignore
- ✅ Works on Netlify Free Plan

---

*JBILMO BHARAT TENDER v3 · Gemini AI Edition · Not affiliated with Government of India*
