/**
 * JBILMO BHARAT TENDER – Gemini AI Extraction Engine
 * File: js/gemini.js
 *
 * This module handles:
 *  1. Fetching PSU portal HTML via free CORS proxies
 *  2. Converting HTML → clean readable text
 *  3. Sending text to Google Gemini 1.5 Flash API
 *  4. Parsing and returning structured tender JSON
 *
 * Called directly from the browser — no server needed.
 */

'use strict';

// ─── GEMINI CONFIG ────────────────────────────────────────────────────────────
const GEMINI_MODEL   = 'gemini-1.5-flash';
const GEMINI_API_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;
const MAX_TEXT_CHARS = 10000;  // Max page text sent to Gemini per source
const MAX_TENDERS    = 15;     // Max tenders to extract per source

// ─── CORS PROXIES (tried in order until one works) ───────────────────────────
// These are free public proxies that allow browser → any website requests
const CORS_PROXIES = [
  url => `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
  url => `https://corsproxy.io/?${encodeURIComponent(url)}`,
  url => `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(url)}`,
];

// ─── PSU SOURCES ─────────────────────────────────────────────────────────────
const PSU_SOURCES = [
  {
    name:      'eTenders India (Central Govt.)',
    url:       'https://etenders.gov.in/eprocure/app?page=FrontEndLatestActiveTenders&service=page',
    color:     '#FF6B00',
    sourceUrl: 'https://etenders.gov.in',
  },
  {
    name:      'eProcure India (Defence & Railways)',
    url:       'https://eprocure.gov.in/eprocure/app?page=FrontEndLatestActiveTenders&service=page',
    color:     '#000080',
    sourceUrl: 'https://eprocure.gov.in',
  },
  {
    name:      'TenderWizard – PSU Aggregator',
    url:       'https://www.tenderwizard.com/INDIA',
    color:     '#138808',
    sourceUrl: 'https://www.tenderwizard.com',
  },
];

// ─── MAIN EXPORT: fetchAllTendersWithAI ──────────────────────────────────────
/**
 * Fetches all PSU sources and extracts tenders using Gemini AI.
 * Calls onProgress(message) during processing for UI feedback.
 * Returns { tenders: [], errors: [] }
 */
async function fetchAllTendersWithAI(apiKey, onProgress) {
  const allTenders = [];
  const errors     = [];

  for (const source of PSU_SOURCES) {
    try {
      onProgress(`Fetching ${source.name}...`);
      const html = await fetchViaCorsProxy(source.url);

      if (!html || html.length < 200) {
        throw new Error('Portal returned insufficient content');
      }

      onProgress(`Gemini AI reading ${source.name}...`);
      const plainText = htmlToReadableText(html, MAX_TEXT_CHARS);
      const tenders   = await extractWithGemini(plainText, source, apiKey);

      tenders.forEach(t => {
        t.source      = source.name;
        t.sourceUrl   = source.sourceUrl;
        t.sourceColor = source.color;
        allTenders.push(t);
      });

      onProgress(`✓ Got ${tenders.length} tenders from ${source.name}`);

      // Small pause between Gemini calls to respect rate limits (15 req/min)
      await sleep(1500);

    } catch (err) {
      console.error(`[${source.name}]`, err.message);
      errors.push({ source: source.name, error: err.message });

      // Add an unavailable entry so the source still shows in the dashboard
      allTenders.push({
        tenderId:     'UNAVAILABLE',
        title:        `⚠ ${source.name} – ${err.message}`,
        organization: source.name,
        value:        '—',
        openDate:     '—',
        closeDate:    '—',
        status:       'closed',
        winner:       null,
        link:         source.sourceUrl,
        source:       source.name,
        sourceUrl:    source.sourceUrl,
        sourceColor:  source.color,
      });
    }
  }

  return { tenders: allTenders, errors };
}

// ─── CORS PROXY FETCH ─────────────────────────────────────────────────────────
/**
 * Tries each CORS proxy in order until one successfully returns the page.
 * Falls back to the next proxy if one fails.
 */
async function fetchViaCorsProxy(targetUrl) {
  let lastError;

  for (const buildProxyUrl of CORS_PROXIES) {
    const proxyUrl = buildProxyUrl(targetUrl);

    try {
      const res = await Promise.race([
        fetch(proxyUrl, {
          headers: {
            'Accept':          'text/html,*/*',
            'Accept-Language': 'en-IN,en;q=0.9',
          },
        }),
        rejectAfter(12000, 'Proxy request timed out'),
      ]);

      if (!res.ok) {
        throw new Error(`Proxy returned HTTP ${res.status}`);
      }

      const text = await res.text();

      if (!text || text.length < 100) {
        throw new Error('Proxy returned empty response');
      }

      return text;

    } catch (err) {
      console.warn(`CORS proxy failed (${proxyUrl}):`, err.message);
      lastError = err;
      // Try next proxy
    }
  }

  throw new Error(`All CORS proxies failed: ${lastError?.message}`);
}

// ─── GEMINI AI EXTRACTION ─────────────────────────────────────────────────────
async function extractWithGemini(pageText, source, apiKey) {
  const prompt = `
You are a procurement data extraction AI for Indian government PSU tender portals.

You have been given the raw text content from this webpage: ${source.sourceUrl}
Source name: ${source.name}

YOUR TASK:
1. Carefully read the text below
2. Find ALL tender/procurement notices listed
3. Extract up to ${MAX_TENDERS} tenders
4. Return ONLY a valid JSON array — no explanation, no markdown, no code blocks, no backticks

For each tender extract these fields:
- tenderId: tender reference number or ID (string, "N/A" if not found)
- title: full tender title or description (string)
- organization: organization or department publishing the tender (string)
- value: estimated contract value in INR if mentioned (string, "—" if not found)
- openDate: tender published or opening date (string, "—" if not found)
- closeDate: tender closing or last submission date (string, "—" if not found)
- status: EXACTLY one of "open", "closed", or "awarded" based on context
- winner: null if not awarded. If awarded, an object: { name, email, phone, address } — use null for missing fields
- link: direct URL to the tender detail page if found, otherwise "${source.sourceUrl}"

RULES:
- Return ONLY the raw JSON array starting with [ and ending with ]
- Do NOT invent data — only extract what is actually in the text
- If no tenders found, return exactly: []
- Status "open" = active, accepting bids
- Status "closed" = submission deadline passed
- Status "awarded" = contract given to a winner

PAGE TEXT:
${pageText}
`;

  const body = JSON.stringify({
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      temperature:     0.1,
      maxOutputTokens: 4096,
      topP:            0.8,
    },
  });

  const res = await Promise.race([
    fetch(`${GEMINI_API_URL}?key=${apiKey}`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    }),
    rejectAfter(30000, 'Gemini API timed out'),
  ]);

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    // Surface helpful error messages
    if (res.status === 400) throw new Error('Invalid Gemini API key or request');
    if (res.status === 403) throw new Error('Gemini API key is invalid or expired');
    if (res.status === 429) throw new Error('Gemini rate limit reached — please wait a minute');
    throw new Error(`Gemini API error ${res.status}: ${errText.substring(0, 100)}`);
  }

  const data       = await res.json();
  const candidate  = data?.candidates?.[0];

  if (!candidate) throw new Error('Gemini returned no response');
  if (candidate.finishReason === 'SAFETY') throw new Error('Gemini blocked response (safety filter)');

  const rawText = candidate?.content?.parts?.[0]?.text || '';
  if (!rawText) throw new Error('Gemini returned empty text');

  // Clean and parse JSON — strip accidental markdown code fences
  const cleaned = rawText
    .replace(/^```json\s*/im, '')
    .replace(/^```\s*/im, '')
    .replace(/\s*```$/im, '')
    .trim();

  let tenders;
  try {
    tenders = JSON.parse(cleaned);
  } catch {
    // Try to extract a JSON array from within the text
    const match = cleaned.match(/\[[\s\S]*\]/);
    if (!match) throw new Error('Gemini response was not valid JSON');
    tenders = JSON.parse(match[0]);
  }

  if (!Array.isArray(tenders)) throw new Error('Gemini did not return a JSON array');

  // Sanitize each tender
  return tenders.map(t => ({
    tenderId:     String(t.tenderId     || 'N/A').substring(0, 80),
    title:        String(t.title        || 'Untitled Tender').substring(0, 200),
    organization: String(t.organization || source.name).substring(0, 120),
    value:        String(t.value        || '—'),
    openDate:     String(t.openDate     || '—'),
    closeDate:    String(t.closeDate    || '—'),
    status:       ['open','closed','awarded'].includes(t.status) ? t.status : 'open',
    winner:       sanitizeWinner(t.winner),
    link:         isValidUrl(t.link) ? t.link : source.sourceUrl,
  }));
}

// ─── HTML → READABLE TEXT ─────────────────────────────────────────────────────
function htmlToReadableText(html, maxLength) {
  let text = html;

  // Remove non-content blocks entirely
  text = text.replace(/<script[\s\S]*?<\/script>/gi, '');
  text = text.replace(/<style[\s\S]*?<\/style>/gi, '');
  text = text.replace(/<nav[\s\S]*?<\/nav>/gi, '');
  text = text.replace(/<footer[\s\S]*?<\/footer>/gi, '');
  text = text.replace(/<header[\s\S]*?<\/header>/gi, '');
  text = text.replace(/<!--[\s\S]*?-->/g, '');

  // Preserve structure
  text = text.replace(/<\/tr>/gi,     '\n');
  text = text.replace(/<\/td>/gi,     ' | ');
  text = text.replace(/<\/th>/gi,     ' | ');
  text = text.replace(/<br\s*\/?>/gi, '\n');
  text = text.replace(/<\/p>/gi,      '\n');
  text = text.replace(/<\/div>/gi,    '\n');
  text = text.replace(/<\/li>/gi,     '\n');
  text = text.replace(/<\/h[1-6]>/gi, '\n');

  // Strip remaining tags
  text = text.replace(/<[^>]+>/g, ' ');

  // Decode entities
  text = text
    .replace(/&nbsp;/gi,  ' ')
    .replace(/&amp;/gi,   '&')
    .replace(/&lt;/gi,    '<')
    .replace(/&gt;/gi,    '>')
    .replace(/&quot;/gi,  '"')
    .replace(/&#39;/gi,   "'")
    .replace(/&rsquo;/gi, "'")
    .replace(/&ndash;/gi, '-')
    .replace(/&mdash;/gi, '—');

  // Clean whitespace
  text = text
    .replace(/\t/g,    ' ')
    .replace(/ {2,}/g, ' ')
    .replace(/\n{3,}/g,'\n\n')
    .trim();

  // Truncate
  if (text.length > maxLength) {
    text = text.substring(0, maxLength);
    const lastNl = text.lastIndexOf('\n');
    if (lastNl > maxLength * 0.85) text = text.substring(0, lastNl);
    text += '\n[truncated]';
  }

  return text;
}

// ─── UTILITIES ────────────────────────────────────────────────────────────────
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function rejectAfter(ms, message) {
  return new Promise((_, reject) => setTimeout(() => reject(new Error(message)), ms));
}

function isValidUrl(str) {
  try { new URL(str); return true; } catch { return false; }
}

function sanitizeWinner(w) {
  if (!w || typeof w !== 'object' || !w.name?.trim()) return null;
  return {
    name:    String(w.name    || '').substring(0, 120),
    email:   w.email   ? String(w.email).substring(0, 100)   : null,
    phone:   w.phone   ? String(w.phone).substring(0, 30)    : null,
    address: w.address ? String(w.address).substring(0, 200) : null,
  };
}
