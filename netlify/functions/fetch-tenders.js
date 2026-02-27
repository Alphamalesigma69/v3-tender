/**
 * JBILMO BHARAT TENDER – Netlify Serverless Function (v3 – Gemini AI Edition)
 * File: netlify/functions/fetch-tenders.js
 *
 * HOW IT WORKS (Genuinely AI-based):
 * ─────────────────────────────────────────────────────────────────────────────
 * Step 1: Fetch raw HTML from PSU portal via HTTP GET
 * Step 2: Strip HTML tags → extract readable plain text (~3000 chars)
 * Step 3: Send plain text to Google Gemini 1.5 Flash (free tier)
 * Step 4: Gemini reads and UNDERSTANDS the page like a human would
 * Step 5: Gemini returns clean structured JSON with all tender fields
 * Step 6: We parse and serve that JSON to the dashboard
 *
 * This means Gemini handles:
 *  - Inconsistent table layouts
 *  - Messy/nested HTML structures
 *  - Varied date formats
 *  - Context-aware status detection
 *  - Extracting winner info when available
 *
 * Gemini Free Tier: 15 requests/minute, 1500 requests/day — more than enough.
 *
 * Sources:
 *  1. eTenders.gov.in  – Central Government Tenders
 *  2. eProcure.gov.in  – Defence & Railways
 *  3. TenderWizard.com – PSU Aggregator
 *
 * SETUP: Add GEMINI_API_KEY to Netlify environment variables.
 */

const https = require('https');
const http  = require('http');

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

// ─── GEMINI API CONFIG ────────────────────────────────────────────────────────
const GEMINI_API_KEY   = process.env.GEMINI_API_KEY;
const GEMINI_MODEL     = 'gemini-1.5-flash';   // Free tier model
const GEMINI_API_URL   = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;
const MAX_TEXT_LENGTH  = 12000;  // Send up to 12k chars to Gemini per source
const MAX_TENDERS_EACH = 15;     // Ask Gemini to extract up to 15 tenders per source

// ─── MAIN HANDLER ─────────────────────────────────────────────────────────────
exports.handler = async function (event, context) {
  const headers = {
    'Content-Type':                'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods':'GET',
    'Cache-Control':               'no-cache',
  };

  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 200, headers, body: '' };
  }

  // Guard: API key must be set
  if (!GEMINI_API_KEY) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({
        error: 'GEMINI_API_KEY environment variable is not set. Please add it in Netlify → Site Settings → Environment Variables.',
        tenders: [],
      }),
    };
  }

  const allTenders = [];
  const errors     = [];

  // Process each PSU source sequentially to respect Gemini rate limits
  // (15 req/min free tier — sequential is safer than parallel here)
  for (const source of PSU_SOURCES) {
    try {
      console.log(`[${source.name}] Fetching HTML...`);

      // Step 1: Fetch raw HTML from PSU portal
      const html = await fetchWithTimeout(source.url, 9000);

      // Step 2: Convert HTML to clean readable text
      const plainText = htmlToReadableText(html, MAX_TEXT_LENGTH);

      if (plainText.length < 100) {
        throw new Error('Page returned insufficient content (possibly JS-rendered or blocked)');
      }

      console.log(`[${source.name}] Extracted ${plainText.length} chars, sending to Gemini...`);

      // Step 3 & 4: Ask Gemini AI to extract tenders
      const tenders = await extractTendersWithGemini(plainText, source);

      // Step 5: Tag each tender with source metadata
      tenders.forEach(t => {
        t.source      = source.name;
        t.sourceUrl   = source.sourceUrl;
        t.sourceColor = source.color;
        allTenders.push(t);
      });

      console.log(`[${source.name}] Gemini extracted ${tenders.length} tenders.`);

      // Small delay between sources to respect rate limits
      await sleep(1200);

    } catch (err) {
      console.error(`[${source.name}] Error: ${err.message}`);
      errors.push({ source: source.name, error: err.message });
      allTenders.push(...buildUnavailableEntry(source, err.message));
    }
  }

  return {
    statusCode: 200,
    headers,
    body: JSON.stringify({
      tenders:      allTenders,
      fetchedAt:    new Date().toISOString(),
      totalSources: PSU_SOURCES.length,
      aiModel:      GEMINI_MODEL,
      errors:       errors.length > 0 ? errors : undefined,
    }),
  };
};

// ─── GEMINI AI EXTRACTION ─────────────────────────────────────────────────────
async function extractTendersWithGemini(pageText, source) {

  // This prompt instructs Gemini exactly what to extract and how to return it
  const prompt = `
You are a procurement data extraction AI for Indian government PSU tender portals.

Below is the raw text content extracted from the webpage: ${source.sourceUrl}
Source name: ${source.name}

Your task:
1. Read the text carefully
2. Identify ALL tender/procurement notices listed
3. Extract up to ${MAX_TENDERS_EACH} tenders
4. Return ONLY a valid JSON array — no explanation, no markdown, no backticks

For each tender extract these fields:
- tenderId: the tender reference number or ID (string, use "N/A" if not found)
- title: the full tender title or description (string)
- organization: the organization or department publishing the tender (string)
- value: estimated contract value in INR if mentioned (string, use "—" if not found)
- openDate: tender published/opening date (string, use "—" if not found)
- closeDate: tender closing/last date for submission (string, use "—" if not found)
- status: one of exactly "open", "closed", or "awarded" based on context
- winner: null if not awarded, otherwise an object with fields:
    { name: string, email: string or null, phone: string or null, address: string or null }
- link: direct URL to the tender if found, otherwise use "${source.sourceUrl}"

Rules:
- If you cannot find any tenders, return an empty array: []
- Do NOT invent or guess data — only extract what is actually present in the text
- Return ONLY the raw JSON array, nothing else

PAGE TEXT:
${pageText}
`;

  const requestBody = JSON.stringify({
    contents: [
      {
        parts: [{ text: prompt }],
      },
    ],
    generationConfig: {
      temperature:     0.1,   // Low temperature = more accurate, less creative
      maxOutputTokens: 4096,
      topP:            0.8,
    },
    safetySettings: [
      { category: 'HARM_CATEGORY_HARASSMENT',        threshold: 'BLOCK_NONE' },
      { category: 'HARM_CATEGORY_HATE_SPEECH',       threshold: 'BLOCK_NONE' },
      { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' },
      { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' },
    ],
  });

  // Call Gemini API
  const responseText = await postJSON(GEMINI_API_URL, requestBody);
  const geminiResponse = JSON.parse(responseText);

  // Extract the text content from Gemini's response structure
  const candidate = geminiResponse?.candidates?.[0];
  if (!candidate) {
    throw new Error('Gemini returned no candidates');
  }

  if (candidate.finishReason === 'SAFETY') {
    throw new Error('Gemini blocked response due to safety filters');
  }

  const rawText = candidate?.content?.parts?.[0]?.text || '';

  if (!rawText) {
    throw new Error('Gemini returned empty content');
  }

  // Parse the JSON array from Gemini's response
  // Strip any accidental markdown code fences Gemini might add
  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  let tenders;
  try {
    tenders = JSON.parse(cleaned);
  } catch (parseErr) {
    // Try to extract JSON array from within the response if parsing fails
    const arrayMatch = cleaned.match(/\[[\s\S]*\]/);
    if (arrayMatch) {
      tenders = JSON.parse(arrayMatch[0]);
    } else {
      throw new Error(`Gemini response was not valid JSON: ${cleaned.substring(0, 200)}`);
    }
  }

  if (!Array.isArray(tenders)) {
    throw new Error('Gemini did not return a JSON array');
  }

  // Sanitize and validate each tender object
  return tenders.map(t => ({
    tenderId:     String(t.tenderId     || 'N/A').substring(0, 80),
    title:        String(t.title        || 'Untitled Tender').substring(0, 200),
    organization: String(t.organization || source.name).substring(0, 120),
    value:        String(t.value        || '—'),
    openDate:     String(t.openDate     || '—'),
    closeDate:    String(t.closeDate    || '—'),
    status:       ['open','closed','awarded'].includes(t.status) ? t.status : 'open',
    winner:       validateWinner(t.winner),
    link:         isValidUrl(t.link) ? t.link : source.sourceUrl,
  }));
}

// ─── HTML → READABLE TEXT ─────────────────────────────────────────────────────
/**
 * Converts raw HTML to clean readable text suitable for Gemini.
 * Preserves structural content (table data, headings, links, lists).
 * Removes scripts, styles, nav menus, footers.
 */
function htmlToReadableText(html, maxLength) {
  let text = html;

  // Remove non-content sections
  text = text.replace(/<script[\s\S]*?<\/script>/gi, '');
  text = text.replace(/<style[\s\S]*?<\/style>/gi, '');
  text = text.replace(/<nav[\s\S]*?<\/nav>/gi, '');
  text = text.replace(/<footer[\s\S]*?<\/footer>/gi, '');
  text = text.replace(/<header[\s\S]*?<\/header>/gi, '');
  text = text.replace(/<!--[\s\S]*?-->/g, '');

  // Preserve table structure by adding separators
  text = text.replace(/<\/tr>/gi, '\n');
  text = text.replace(/<\/td>/gi, ' | ');
  text = text.replace(/<\/th>/gi, ' | ');
  text = text.replace(/<br\s*\/?>/gi, '\n');
  text = text.replace(/<\/p>/gi, '\n');
  text = text.replace(/<\/div>/gi, '\n');
  text = text.replace(/<\/li>/gi, '\n');
  text = text.replace(/<\/h[1-6]>/gi, '\n');

  // Strip remaining HTML tags
  text = text.replace(/<[^>]+>/g, ' ');

  // Decode HTML entities
  text = text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&rsquo;/gi, "'")
    .replace(/&ldquo;/gi, '"')
    .replace(/&rdquo;/gi, '"')
    .replace(/&ndash;/gi, '-')
    .replace(/&mdash;/gi, '—');

  // Clean up whitespace
  text = text
    .replace(/\t/g, ' ')
    .replace(/ {2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  // Truncate to max length, breaking at a newline
  if (text.length > maxLength) {
    text = text.substring(0, maxLength);
    const lastNewline = text.lastIndexOf('\n');
    if (lastNewline > maxLength * 0.8) {
      text = text.substring(0, lastNewline);
    }
    text += '\n[... truncated for processing ...]';
  }

  return text;
}

// ─── HTTP FETCH ───────────────────────────────────────────────────────────────
function fetchWithTimeout(url, timeoutMs, redirectCount = 0) {
  return new Promise((resolve, reject) => {
    if (redirectCount > 5) {
      reject(new Error('Too many redirects'));
      return;
    }

    const timer = setTimeout(() => reject(new Error('Request timed out')), timeoutMs);
    const lib   = url.startsWith('https') ? https : http;

    const req = lib.get(url, {
      headers: {
        'User-Agent':      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36',
        'Accept':          'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-IN,en;q=0.9',
        'Connection':      'keep-alive',
      },
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        clearTimeout(timer);
        const redirectUrl = res.headers.location.startsWith('http')
          ? res.headers.location
          : new URL(res.headers.location, url).href;
        fetchWithTimeout(redirectUrl, timeoutMs, redirectCount + 1).then(resolve).catch(reject);
        return;
      }

      if (res.statusCode !== 200) {
        clearTimeout(timer);
        reject(new Error(`HTTP ${res.statusCode}`));
        return;
      }

      const chunks = [];
      res.on('data',  d   => chunks.push(d));
      res.on('end',   ()  => { clearTimeout(timer); resolve(Buffer.concat(chunks).toString('utf8')); });
      res.on('error', err => { clearTimeout(timer); reject(err); });
    });

    req.on('error', err => { clearTimeout(timer); reject(err); });
    req.end();
  });
}

// ─── HTTP POST JSON ───────────────────────────────────────────────────────────
function postJSON(url, body) {
  return new Promise((resolve, reject) => {
    const parsed  = new URL(url);
    const options = {
      hostname: parsed.hostname,
      path:     parsed.pathname + parsed.search,
      method:   'POST',
      headers:  {
        'Content-Type':   'application/json',
        'Content-Length': Buffer.byteLength(body),
      },
    };

    const timer = setTimeout(() => reject(new Error('Gemini API timed out')), 20000);
    const req   = https.request(options, (res) => {
      const chunks = [];
      res.on('data',  d   => chunks.push(d));
      res.on('end',   ()  => { clearTimeout(timer); resolve(Buffer.concat(chunks).toString('utf8')); });
      res.on('error', err => { clearTimeout(timer); reject(err); });
    });

    req.on('error', err => { clearTimeout(timer); reject(err); });
    req.write(body);
    req.end();
  });
}

// ─── UTILITIES ────────────────────────────────────────────────────────────────
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function isValidUrl(str) {
  try {
    new URL(str);
    return true;
  } catch {
    return false;
  }
}

function validateWinner(winner) {
  if (!winner || typeof winner !== 'object') return null;
  if (!winner.name || winner.name.trim() === '') return null;
  return {
    name:    String(winner.name    || '').substring(0, 120),
    email:   winner.email   ? String(winner.email).substring(0, 100)   : null,
    phone:   winner.phone   ? String(winner.phone).substring(0, 30)    : null,
    address: winner.address ? String(winner.address).substring(0, 200) : null,
  };
}

function buildUnavailableEntry(source, reason) {
  return [{
    tenderId:     'UNAVAILABLE',
    title:        `⚠ ${source.name} – ${reason || 'Portal temporarily unreachable'}`,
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
  }];
}
