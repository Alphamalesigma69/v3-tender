/**
 * JBILMO BHARAT TENDER – Dashboard Controller
 * File: js/dashboard.js
 *
 * Depends on:
 *  - js/config.js   (Gemini API key)
 *  - js/gemini.js   (AI extraction engine)
 */

'use strict';

// ─── AUTH GUARD ───────────────────────────────────────────────────────────────
if (sessionStorage.getItem('jbt_auth') !== 'true') {
  window.location.href = 'login.html';
}

document.getElementById('userName').textContent =
  sessionStorage.getItem('jbt_user') || 'User';

// ─── STATE ────────────────────────────────────────────────────────────────────
let allTenders     = [];
let currentFilter  = 'all';
let searchTerm     = '';
let countdownTimer = null;
let nextRefreshAt  = null;

const REFRESH_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours

// ─── LOGOUT ───────────────────────────────────────────────────────────────────
function logout() {
  sessionStorage.clear();
  window.location.href = 'login.html';
}

// ─── FILTER & SEARCH ─────────────────────────────────────────────────────────
function setFilter(status, btn) {
  currentFilter = status;
  document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  renderDashboard();
}

function applySearch() {
  searchTerm = document.getElementById('searchBox').value.toLowerCase().trim();
  renderDashboard();
}

// ─── MAIN FETCH ───────────────────────────────────────────────────────────────
async function fetchAllTenders() {
  // Validate API key before starting
  const apiKey = (typeof JBILMO_CONFIG !== 'undefined') ? JBILMO_CONFIG.GEMINI_API_KEY : '';

  if (!apiKey || apiKey === 'PASTE_YOUR_GEMINI_API_KEY_HERE' || apiKey.trim() === '') {
    document.getElementById('dashboardContent').innerHTML = `
      <div class="error-box">
        <strong>⚠ Gemini API Key Not Set</strong><br><br>
        Please open <code>js/config.js</code> and paste your Gemini API key.<br><br>
        Get your free key at:
        <a href="https://aistudio.google.com/app/apikey" target="_blank" style="color:var(--saffron)">
          https://aistudio.google.com/app/apikey
        </a>
      </div>`;
    updateStats([], 0);
    return;
  }

  const btn = document.getElementById('refreshBtn');
  btn.classList.add('loading');
  btn.disabled = true;

  setLoadingUI('Initialising AI extraction engine...');

  try {
    const result = await fetchAllTendersWithAI(
      apiKey,
      (msg) => setLoadingUI(msg) // live progress updates
    );

    allTenders = result.tenders;

    const now = new Date();
    document.getElementById('lastSync').textContent =
      `Last sync: ${now.toLocaleTimeString('en-IN')}`;

    nextRefreshAt = Date.now() + REFRESH_INTERVAL_MS;
    startCountdown();
    renderDashboard();

  } catch (err) {
    console.error('Fatal fetch error:', err);
    document.getElementById('dashboardContent').innerHTML = `
      <div class="error-box">
        ⚠ Unexpected error: ${esc(err.message)}<br><br>
        Please check your internet connection and try again.
      </div>`;
  } finally {
    btn.classList.remove('loading');
    btn.disabled = false;
  }
}

// ─── LOADING UI ───────────────────────────────────────────────────────────────
function setLoadingUI(message) {
  document.getElementById('dashboardContent').innerHTML = `
    <div class="loading-overlay">
      <div class="spinner"></div>
      <div class="loading-text" id="loadingMsg">${esc(message)}</div>
      <div style="margin-top:12px;font-family:'IBM Plex Mono',monospace;font-size:10px;color:#bbb;letter-spacing:1px;">
        Gemini AI is reading PSU portals — this may take 20–40 seconds
      </div>
    </div>`;
}

// ─── COUNTDOWN TIMER ─────────────────────────────────────────────────────────
function startCountdown() {
  if (countdownTimer) clearInterval(countdownTimer);
  countdownTimer = setInterval(() => {
    const remaining = nextRefreshAt - Date.now();
    if (remaining <= 0) {
      clearInterval(countdownTimer);
      fetchAllTenders();
      return;
    }
    const h = Math.floor(remaining / 3600000);
    const m = Math.floor((remaining % 3600000) / 60000);
    const s = Math.floor((remaining % 60000) / 1000);
    document.getElementById('countdownBadge').textContent =
      `Next sync: ${pad(h)}:${pad(m)}:${pad(s)}`;
  }, 1000);
}

function pad(n) { return String(n).padStart(2, '0'); }

// ─── RENDER DASHBOARD ─────────────────────────────────────────────────────────
function renderDashboard() {
  const filtered = allTenders.filter(t => {
    const matchStatus = currentFilter === 'all' || t.status === currentFilter;
    const matchSearch = !searchTerm ||
      (t.title        || '').toLowerCase().includes(searchTerm) ||
      (t.organization || '').toLowerCase().includes(searchTerm) ||
      (t.tenderId     || '').toLowerCase().includes(searchTerm);
    return matchStatus && matchSearch;
  });

  updateStats(allTenders, filtered.length);

  if (allTenders.length === 0) {
    document.getElementById('dashboardContent').innerHTML =
      `<div class="no-data">📭 No tender data loaded yet. Click SYNC TENDERS to begin.</div>`;
    return;
  }

  if (filtered.length === 0) {
    document.getElementById('dashboardContent').innerHTML =
      `<div class="no-data">📭 No tenders match your current filter or search.</div>`;
    return;
  }

  // Group by source
  const bySource = {};
  filtered.forEach(t => {
    if (!bySource[t.source]) {
      bySource[t.source] = { tenders: [], url: t.sourceUrl, color: t.sourceColor };
    }
    bySource[t.source].tenders.push(t);
  });

  let html = '';
  for (const [name, data] of Object.entries(bySource)) {
    html += `
      <div class="source-section" style="border-left-color:${esc(data.color)}">
        <div class="source-header">
          <div class="source-name">
            ${esc(name)}
            <a href="${esc(data.url)}" target="_blank" rel="noopener noreferrer">↗ Visit Portal</a>
          </div>
          <div class="source-count">${data.tenders.length} tender(s)</div>
        </div>
        <div style="overflow-x:auto;">
          <table class="tender-table">
            <thead>
              <tr>
                <th>Tender ID</th>
                <th>Title / Organization</th>
                <th>Value (INR)</th>
                <th>Open Date</th>
                <th>Close Date</th>
                <th>Status</th>
                <th>Winner Details</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              ${data.tenders.map(renderRow).join('')}
            </tbody>
          </table>
        </div>
      </div>`;
  }

  document.getElementById('dashboardContent').innerHTML = html;
}

// ─── UPDATE STATS BAR ─────────────────────────────────────────────────────────
function updateStats(tenders, filteredCount) {
  const total   = tenders.length;
  const open    = tenders.filter(t => t.status === 'open').length;
  const closed  = tenders.filter(t => t.status === 'closed').length;
  const awarded = tenders.filter(t => t.status === 'awarded').length;
  const sources = new Set(tenders.map(t => t.source)).size;

  document.getElementById('totalCount').textContent   = total   || '—';
  document.getElementById('openCount').textContent    = open    || '—';
  document.getElementById('closedCount').textContent  = closed  || '—';
  document.getElementById('awardedCount').textContent = awarded || '—';
  document.getElementById('sourceCount').textContent  = sources || '—';
}

// ─── RENDER TABLE ROW ─────────────────────────────────────────────────────────
function renderRow(t) {
  const statusClass = t.status || 'open';

  const winnerHtml = t.winner
    ? `<div class="winner-info">
        <div class="winner-name">${esc(t.winner.name)}</div>
        ${t.winner.email   ? `<div class="winner-contact">✉ ${esc(t.winner.email)}</div>`   : ''}
        ${t.winner.phone   ? `<div class="winner-contact">📞 ${esc(t.winner.phone)}</div>`  : ''}
        ${t.winner.address ? `<div class="winner-contact">📍 ${esc(t.winner.address)}</div>`: ''}
       </div>`
    : '<span style="color:#ccc;font-family:monospace;font-size:11px;">N/A</span>';

  return `
    <tr>
      <td><div class="tender-id">${esc(t.tenderId)}</div></td>
      <td>
        <div class="tender-title">${esc(t.title)}</div>
        <div class="tender-org">${esc(t.organization)}</div>
      </td>
      <td><div class="value-text">${esc(t.value)}</div></td>
      <td><div class="date-text">${esc(t.openDate)}</div></td>
      <td><div class="date-text">${esc(t.closeDate)}</div></td>
      <td><span class="status-badge ${statusClass}">● ${statusClass.toUpperCase()}</span></td>
      <td>${winnerHtml}</td>
      <td>
        ${t.link
          ? `<a class="source-link" href="${esc(t.link)}" target="_blank" rel="noopener">↗ View</a>`
          : '<span style="opacity:0.3;font-size:11px;">—</span>'}
      </td>
    </tr>`;
}

// ─── XSS ESCAPE ───────────────────────────────────────────────────────────────
function esc(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ─── INIT ─────────────────────────────────────────────────────────────────────
// Show empty state on load, wait for user to click sync
document.getElementById('dashboardContent').innerHTML = `
  <div class="loading-overlay">
    <div style="font-size:48px;margin-bottom:16px;">🤖</div>
    <div class="loading-text">Ready to fetch live PSU tenders using Gemini AI</div>
    <div style="margin-top:12px;font-family:'IBM Plex Mono',monospace;font-size:11px;color:#aaa;">
      Click SYNC TENDERS to begin
    </div>
  </div>`;

updateStats([], 0);
