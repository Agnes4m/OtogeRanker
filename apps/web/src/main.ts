import type {
  GameAdapter,
  PlayerCandidate,
  StoredAccount,
} from '@or/core';
import { renderCardSvg, type CardData } from '@or/renderer';
import { maimaiAdapter } from '@or/adapter-maimai';
import { parseStoredQrPayload, qrLocalProvider, QR_LOCAL_PAYLOAD_KEY } from './qr-local.js';
import { enrichPayloadWithCatalog, loadSongCatalog, type SongCatalog } from './song-catalog.js';
import { findDfUploadAccount, toDfUploadRecords, uploadRecordsToDivingFish } from './df-upload.js';
import { decodeQrFromImageFile } from './qr-image.js';
import { nativeFetch } from './native-http.js';
import { LocalAccountStore } from './account-store.js';
import {
  GAMES,
  gameName,
  getEntry,
  makeLoader,
  type CatalogEntry,
} from './catalog.js';

// ---------------------------------------------------------------------------
// DOM
// ---------------------------------------------------------------------------
const $ = <T extends HTMLElement>(sel: string): T => document.querySelector<T>(sel)!;

const homeList = $('#home-list');
const homeStatus = $('#status');
const syncBtn = $<HTMLButtonElement>('#sync-btn');
const homeGames = $('#home-games');

const viewHome = $('#view-home');
const viewDetail = $('#view-detail');
const viewSearch = $('#view-search');
const viewSettings = $('#view-settings');
const tabs: Record<ViewName, HTMLButtonElement> = {
  home: $<HTMLButtonElement>('#tab-home'),
  detail: $<HTMLButtonElement>('#tab-detail'),
  search: $<HTMLButtonElement>('#tab-search'),
  settings: $<HTMLButtonElement>('#tab-settings'),
};

const detailInfo = $('#detail-info');
const detailSource = $('#detail-source');
const cardEl = $('#card');
const detailList = $('#detail-list');

const searchInput = $<HTMLInputElement>('#search-input');
const searchResults = $('#search-results');

const accountListEl = $('#account-list');
const addAccountBtn = $<HTMLButtonElement>('#add-account');
const bindPanel = $('#bind-panel');
const bindBack = $<HTMLButtonElement>('#bind-back');
const bindGameSel = $<HTMLSelectElement>('#bind-game');
const bindSourceSel = $<HTMLSelectElement>('#bind-source');
const bindFields = $('#bind-fields');
const bindCandidates = $('#bind-candidates');
const bindSubmit = $<HTMLButtonElement>('#bind-submit');
const bindStatus = $('#bind-status');

const settingsMenuPanel = $('#settings-menu-panel');
const settingsBind = $('#settings-bind');
const settingsPersonalize = $('#settings-personalize');
const settingsAbout = $('#settings-about');
const openBindBtn = $<HTMLButtonElement>('#open-bind');
const openPersonalizeBtn = $<HTMLButtonElement>('#open-personalize');
const openAboutBtn = $<HTMLButtonElement>('#open-about');
const settingsBindBack = $<HTMLButtonElement>('#settings-bind-back');
const settingsPersonalizeBack = $<HTMLButtonElement>('#settings-personalize-back');
const settingsAboutBack = $<HTMLButtonElement>('#settings-about-back');
const accentList = $('#accent-list');
const aboutVersion = $('#about-version');

const qrModal = $('#qr-modal');
const qrGalleryBtn = $<HTMLButtonElement>('#qr-gallery');
const qrCameraBtn = $<HTMLButtonElement>('#qr-camera');
const qrGalleryInput = $<HTMLInputElement>('#qr-gallery-input');
const qrCameraInput = $<HTMLInputElement>('#qr-camera-input');
const qrPasteInput = $<HTMLInputElement>('#qr-paste');
const qrPasteBtn = $<HTMLButtonElement>('#qr-paste-btn');
const qrStatus = $('#qr-status');
const qrClose = $<HTMLButtonElement>('#qr-close');

type ViewName = 'home' | 'detail' | 'search' | 'settings';

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
const store = new LocalAccountStore();
let storedAccounts: StoredAccount[] = [];
let selectedEntry: CatalogEntry | null = null;
let selectedCandidateId: string | null = null;
let candidateSearchTimer: number | undefined;
let activeAccountId: string | null = null;
let activeGameId: string | null = null;
let syncing = false;
let importingQr = false;

const ACCENT_KEY = 'or.ui.accent';
const ACCENT_CHOICES = ['#4c6ef5', '#a78bfa', '#38bdf8', '#7ee0a8', '#ffd166', '#ff8787'];
const APP_VERSION = '0.1.0';

function applyAccent(color: string): void {
  document.body.style.setProperty('--accent', color);
}

function loadAccent(): string {
  try { return localStorage.getItem(ACCENT_KEY) || ACCENT_CHOICES[0]!; } catch { return ACCENT_CHOICES[0]!; }
}

function renderAccentOptions(): void {
  const current = loadAccent();
  accentList.innerHTML = '';
  for (const color of ACCENT_CHOICES) {
    const swatch = document.createElement('button');
    swatch.type = 'button';
    swatch.className = `accent-swatch${color === current ? ' active' : ''}`;
    swatch.style.background = color;
    swatch.setAttribute('aria-label', color);
    swatch.addEventListener('click', () => {
      applyAccent(color);
      try { localStorage.setItem(ACCENT_KEY, color); } catch { /* ignore */ }
      renderAccentOptions();
    });
    accentList.appendChild(swatch);
  }
}

interface LoadedData {
  entry: StoredAccount;
  payload: any;
  adapter: GameAdapter;
  card: CardData;
}

/** Normalized data per account, kept in memory for detail / search views. */
const loaded = new Map<string, LoadedData>();

/** Song-title catalog for QR imports (lazy-loaded once, then cached). */
let songCatalog: SongCatalog | null | undefined;

async function getSongCatalog(): Promise<SongCatalog | null> {
  if (songCatalog === undefined) songCatalog = await loadSongCatalog(nativeFetch);
  return songCatalog;
}

/**
 * Post-parse pipeline for a freshly imported QR payload:
 * ① enrich titles from the LXNS catalog; ② auto-push to a bound DF account.
 */
async function postProcessQrPayload(payload: Awaited<ReturnType<typeof import('./maimai-save.js').readMaimaiSaveFromQr>>): Promise<{ titleNote: string; uploadNote: string }> {
  let titleNote = '';
  try {
    const catalog = await getSongCatalog();
    if (catalog) {
      enrichPayloadWithCatalog(payload, catalog);
      titleNote = '；曲名已补全';
    }
  } catch { /* catalog unavailable — titles stay as song ids */ }
  let uploadNote = '';
  try {
    const df = findDfUploadAccount(storedAccounts);
    if (df) {
      const records = toDfUploadRecords(payload);
      if (records.length) {
        const outcome = await uploadRecordsToDivingFish(df, records, nativeFetch);
        if (outcome.status === 'success') uploadNote = `；已自动上传水鱼（${outcome.uploaded} 条 → ${df.displayName}）`;
        else if (outcome.status === 'unconfirmed') uploadNote = '；水鱼上传结果未确认';
        else uploadNote = `；水鱼上传跳过（${outcome.reason}）`;
      }
    }
  } catch (err) {
    uploadNote = `；水鱼自动上传失败（${err instanceof Error ? err.message : String(err)}）`;
  }
  return { titleNote, uploadNote };
}

const canonicalGameId = (id: string): string => (id === 'majdata' ? 'maimai' : id);

// ---------------------------------------------------------------------------
// Normalization
// ---------------------------------------------------------------------------
function normalizePayload(payload: {
  displayName: string;
  playerScore: CardData['playerScore'];
  source: CardData['source'];
  scores: unknown[];
}, adapter: { normalize(p: unknown): { charts: unknown[]; scores: any[] } }, profile: CardData['game']): CardData {
  const { charts, scores } = adapter.normalize(payload as never);
  const rows = (scores as any[]).map((score, i) => ({
    title: String((charts[i] as any)?.title ?? ''),
    difficulty: typeof (charts[i] as any)?.difficulty === 'string' ? (charts[i] as any).difficulty : undefined,
    level: (charts[i] as any)?.level,
    rank: score.rank,
    accuracy: score.accuracy,
    rating: typeof score.extra?.['rating'] === 'number' ? score.extra['rating'] : undefined,
  }));
  return {
    game: profile,
    playerName: payload.displayName,
    playerScore: payload.playerScore,
    source: payload.source,
    scores: rows,
  };
}

// ---------------------------------------------------------------------------
// Data loading
// ---------------------------------------------------------------------------
/**
 * Load one account. `fresh` forces a network refresh; otherwise the adapter's
 * cache-first behavior is used (readCached → readFresh → persist).
 */
async function loadAccount(entry: StoredAccount, fresh: boolean): Promise<LoadedData> {
  const providerId = entry.account.providerId;
  if (providerId === 'local-qr') {
    const payload = parseStoredQrPayload(entry.extras?.[QR_LOCAL_PAYLOAD_KEY]);
    if (!payload) throw new Error('本地数据损坏或缺失，请重新导入二维码。');
    const card = normalizePayload(payload, maimaiAdapter, maimaiAdapter.profile);
    return { entry, payload, adapter: maimaiAdapter, card };
  }
  const loader = makeLoader(entry.account, entry.credential, nativeFetch);
  if (!loader) throw new Error(`找不到该游戏的数据源：${providerId}`);
  let payload: any;
  if (fresh) {
    payload = await loader.source.readFresh();
    await loader.source.persist?.(payload);
  } else {
    const bundle = await loader.entry.adapter.loadBundle({
      source: loader.source,
      account: entry.account,
    });
    payload = bundle.payload;
  }
  const freshCred = loader.source.currentCredential?.();
  if (freshCred) entry.credential = freshCred;
  const card = normalizePayload(payload, loader.entry.adapter, loader.entry.adapter.profile);
  // Refresh the displayed score/rating label when the source provides one.
  const display = card.playerScore?.display;
  if (display && display !== '—') {
    entry.account.scoreDisplay = display;
    entry.account.scoreLabel = card.playerScore.label || entry.account.scoreLabel;
  }
  await store.upsert(entry);
  return { entry, payload, adapter: loader.entry.adapter, card };
}

function renderHome(): void {
  renderHomeGames();
  homeList.innerHTML = '';
  const current = activeGame();
  const accounts = storedAccounts.filter((e) => canonicalGameId(e.account.gameId) === current.gameId);
  if (accounts.length === 0) {
    const hint = document.createElement('div');
    hint.className = 'muted';
    hint.style.marginBottom = '10px';
    hint.textContent = `还没有绑定「${current.name}」账号。到「设置 → 账号绑定」里添加绑定。`;
    homeList.appendChild(hint);
  }

  for (const entry of accounts) {
    const item = document.createElement('div');
    item.className = 'account-item';

    const info = document.createElement('div');
    info.className = 'info';
    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = entry.account.displayName;
    info.appendChild(name);

    const meta = document.createElement('div');
    meta.className = 'meta';
    const active = loaded.get(entry.account.id);
    meta.textContent = `${entry.account.scoreLabel || '分数'} ${active?.card.playerScore?.display && active.card.playerScore.display !== '—' ? active.card.playerScore.display : entry.account.scoreDisplay}（${entry.account.providerTitle}）`;
    info.appendChild(meta);
    item.appendChild(info);

    if (current.gameId === 'maimai') {
      const importBtn = document.createElement('button');
      importBtn.className = 'ghost';
      importBtn.type = 'button';
      importBtn.textContent = '从第三方导入';
      importBtn.addEventListener('click', openQrModal);
      item.appendChild(importBtn);
    }
    const viewBtn = document.createElement('button');
    viewBtn.className = 'view-btn';
    viewBtn.type = 'button';
    viewBtn.textContent = '查看';
    viewBtn.addEventListener('click', () => { void selectAccount(entry.account.id); });
    item.appendChild(viewBtn);
    homeList.appendChild(item);
  }
  renderAccountList();
}

function activeGame(): (typeof GAMES)[number]['game'] {
  const found = GAMES.find((g) => g.game.gameId === activeGameId);
  return (found ?? GAMES[0]!).game;
}

function renderHomeGames(): void {
  if (!activeGameId) {
    const withAccounts = GAMES.find((g) => storedAccounts.some((e) => canonicalGameId(e.account.gameId) === g.game.gameId));
    activeGameId = (withAccounts ?? GAMES[0])?.game.gameId ?? null;
  }
  homeGames.innerHTML = '';
  for (const group of GAMES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = group.game.name;
    btn.classList.toggle('active', group.game.gameId === activeGameId);
    btn.addEventListener('click', () => {
      if (activeGameId === group.game.gameId) return;
      activeGameId = group.game.gameId;
      renderHome();
    });
    homeGames.appendChild(btn);
  }
}

async function syncAll(): Promise<void> {
  if (syncing) return;
  const current = activeGame();
  const scope = storedAccounts.filter((e) => canonicalGameId(e.account.gameId) === current.gameId);
  if (scope.length === 0) {
    homeStatus.style.color = '#ffd166';
    homeStatus.textContent = `尚未绑定「${current.name}」账号，请先到「设置 → 账号绑定」添加。`;
    return;
  }
  syncing = true;
  syncBtn.disabled = true;
  syncBtn.textContent = '同步中…';
  homeStatus.style.color = '#ffd166';
  homeStatus.textContent = `正在同步「${current.name}」的 ${scope.length} 个账号…`;
  let ok = 0;
  const failures: string[] = [];
  for (const entry of scope) {
    try {
      const data = await loadAccount(entry, true);
      loaded.set(entry.account.id, data);
      ok += 1;
    } catch (err) {
      failures.push(`${entry.account.displayName}：${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (activeAccountId === null) {
    const first = scope.find((e) => loaded.has(e.account.id));
    if (first) activeAccountId = first.account.id;
  }
  syncing = false;
  syncBtn.disabled = false;
  syncBtn.textContent = '同步数据';
  renderHome();
  renderDetail();
  renderSearch();
  homeStatus.style.color = failures.length ? '#ffd166' : '#7ee0a8';
  if (failures.length === 0) {
    homeStatus.textContent = `同步完成：${ok} 个账号已更新`;
  } else {
    homeStatus.textContent = `同步完成：成功 ${ok} 个，失败 ${failures.length} 个（${failures[0]}）`;
  }
}

async function selectAccount(accountId: string): Promise<void> {
  activeAccountId = accountId;
  const entry = storedAccounts.find((e) => e.account.id === accountId);
  if (!entry) return;
  if (!loaded.has(accountId)) {
    try {
      const data = await loadAccount(entry, false);
      loaded.set(accountId, data);
    } catch (err) {
      homeStatus.style.color = '#ff8787';
      homeStatus.textContent = `加载失败：${err instanceof Error ? err.message : String(err)}`;
      return;
    }
  }
  renderDetail();
  switchView('detail');
}

// ---------------------------------------------------------------------------
// Detail view
// ---------------------------------------------------------------------------
function detailRow(row: CardData['scores'][number]): HTMLElement {
  const el = document.createElement('div');
  el.className = 'score-row';
  const title = document.createElement('div');
  title.className = 's-title';
  title.textContent = row.title;
  const meta = document.createElement('div');
  meta.className = 's-meta';
  const parts: string[] = [];
  if (row.difficulty) parts.push(row.difficulty);
  if (row.level) parts.push(String(row.level));
  if (row.rank) parts.push(String(row.rank).toUpperCase());
  if (row.rating != null) parts.push(`+${row.rating}`);
  meta.textContent = parts.join(' · ');
  const acc = document.createElement('div');
  acc.className = 's-acc';
  acc.textContent = typeof row.accuracy === 'number' ? `${(row.accuracy * 100).toFixed(2)}%` : '';
  el.append(title, meta, acc);
  return el;
}

function renderDetail(): void {
  const data = activeAccountId ? loaded.get(activeAccountId) : undefined;
  if (!data) {
    detailInfo.textContent = '还没有可显示的成绩。请先在「首页」点击「同步数据」，或绑定账号后再来查看。';
    detailSource.textContent = '';
    cardEl.innerHTML = '';
    detailList.innerHTML = '';
    return;
  }
  const account = data.entry.account;
  detailInfo.textContent = `${gameName(account.gameId)} · ${account.displayName} · 来源：${data.card.source?.label ?? account.providerTitle}`;
  detailSource.textContent = data.card.playerScore?.display && data.card.playerScore.display !== '—'
    ? `${data.card.playerScore.label}：${data.card.playerScore.display}`
    : `${account.scoreLabel || '分数'}：${account.scoreDisplay}`;
  cardEl.innerHTML = renderCardSvg(data.card);
  detailList.innerHTML = '';
  if (data.card.scores.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'muted';
    empty.textContent = '没有成绩记录。';
    detailList.appendChild(empty);
    return;
  }
  for (const row of data.card.scores) detailList.appendChild(detailRow(row));
}

// ---------------------------------------------------------------------------
// Search view
// ---------------------------------------------------------------------------
function renderSearch(): void {
  searchResults.innerHTML = '';
  const q = searchInput.value.trim().toLowerCase();
  const items: Array<{ game: string; account: string; row: CardData['scores'][number] }> = [];
  for (const data of loaded.values()) {
    for (const row of data.card.scores) {
      if (!q || row.title.toLowerCase().includes(q) || (row.difficulty ?? '').toLowerCase().includes(q)) {
        items.push({
          game: gameName(data.entry.account.gameId),
          account: data.entry.account.displayName,
          row,
        });
      }
    }
  }
  if (loaded.size === 0) {
    const hint = document.createElement('div');
    hint.className = 'muted';
    hint.textContent = '还没有已同步的成绩。请先在「首页」点击「同步数据」。';
    searchResults.appendChild(hint);
    return;
  }
  if (items.length === 0) {
    const hint = document.createElement('div');
    hint.className = 'muted';
    hint.textContent = '没有匹配的成绩。';
    searchResults.appendChild(hint);
    return;
  }
  const limit = items.slice(0, 200);
  for (const item of limit) {
    const row = detailRow(item.row);
    const tag = document.createElement('div');
    tag.className = 'muted';
    tag.textContent = `${item.game} · ${item.account}`;
    tag.style.fontSize = '11px';
    const wrap = document.createElement('div');
    wrap.style.marginBottom = '4px';
    wrap.append(row, tag);
    searchResults.appendChild(wrap);
  }
  if (items.length > limit.length) {
    const more = document.createElement('div');
    more.className = 'muted';
    more.textContent = `仅显示前 ${limit.length} 条（共 ${items.length} 条），请输入更精确的关键词。`;
    searchResults.appendChild(more);
  }
}

// ---------------------------------------------------------------------------
// Settings: account list / binding form
// ---------------------------------------------------------------------------
function renderAccountList(): void {
  accountListEl.innerHTML = '';
  if (storedAccounts.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'muted';
    empty.textContent = '还没有绑定账号。点击下面的按钮添加。';
    accountListEl.appendChild(empty);
    return;
  }
  for (const entry of storedAccounts) {
    const item = document.createElement('div');
    item.className = 'account-item';
    const info = document.createElement('div');
    info.className = 'info';
    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = entry.account.displayName;
    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.textContent = `${entry.account.scoreLabel || '评分'} ${entry.account.scoreDisplay}`;
    info.append(name, meta);
    const chip = document.createElement('span');
    chip.className = 'game-chip';
    chip.textContent = gameName(entry.account.gameId);
    const remove = document.createElement('button');
    remove.className = 'remove';
    remove.textContent = '解绑';
    remove.addEventListener('click', async () => {
      await store.remove(entry.account.id);
      storedAccounts = await store.list();
      loaded.delete(entry.account.id);
      if (activeAccountId === entry.account.id) activeAccountId = null;
      renderHome();
      renderDetail();
      renderSearch();
    });
    item.append(chip, info, remove);
    accountListEl.appendChild(item);
  }
}

function populateGames(): void {
  bindGameSel.innerHTML = '';
  for (const group of GAMES) {
    const opt = document.createElement('option');
    opt.value = group.game.gameId;
    opt.textContent = group.game.name;
    bindGameSel.appendChild(opt);
  }
  populateSources();
}

function populateSources(): void {
  const group = GAMES.find((g) => g.game.gameId === bindGameSel.value);
  bindSourceSel.innerHTML = '';
  for (const entry of group?.entries ?? []) {
    if (entry.descriptor.hiddenInPicker) continue;
    const opt = document.createElement('option');
    opt.value = entry.provider.id;
    opt.textContent = entry.descriptor.title;
    bindSourceSel.appendChild(opt);
  }
  // QR import is done from the home page (从第三方导入), not from binding.
  renderBindFields();
}

function renderBindFields(): void {
  selectedEntry = getEntry(bindSourceSel.value) ?? null;
  selectedCandidateId = null;
  bindFields.innerHTML = '';
  bindCandidates.style.display = 'none';
  bindStatus.textContent = '';
  const desc = selectedEntry?.descriptor;
  if (!desc) return;

  const hint = document.createElement('div');
  hint.className = 'muted';
  hint.style.marginBottom = '10px';
  hint.textContent = desc.detail ?? '';
  bindFields.appendChild(hint);

  for (const field of desc.fields) {
    const label = document.createElement('label');
    label.textContent = field.label;
    label.htmlFor = `bind-field-${field.key}`;
    const input = document.createElement('input');
    input.id = `bind-field-${field.key}`;
    input.dataset.key = field.key;
    input.type = field.type;
    input.placeholder = field.placeholder ?? '';
    input.required = field.required;
    input.autocomplete = 'off';
    bindFields.append(label, input);

    if (field.publicValue && selectedEntry?.provider.resolveCandidates) {
      input.addEventListener('input', () => {
        window.clearTimeout(candidateSearchTimer);
        const q = input.value.trim();
        if (!q) { bindCandidates.style.display = 'none'; return; }
        candidateSearchTimer = window.setTimeout(() => searchCandidates(q), 350);
      });
    }
    if (field.hint) {
      const small = document.createElement('div');
      small.className = 'muted';
      small.textContent = field.hint;
      bindFields.appendChild(small);
    }
  }
}

async function searchCandidates(query: string): Promise<void> {
  const provider = selectedEntry?.provider;
  if (!provider?.resolveCandidates) return;
  try {
    const players: PlayerCandidate[] = await provider.resolveCandidates(query, { fetchImpl: nativeFetch });
    bindCandidates.innerHTML = '';
    if (players.length === 0) { bindCandidates.style.display = 'none'; return; }
    for (const p of players) {
      const row = document.createElement('div');
      row.textContent = `${p.name}${p.detail ? ` · ${p.detail}` : ''}`;
      row.addEventListener('click', () => {
        selectedCandidateId = p.id;
        const publicField = selectedEntry?.descriptor.fields.find((f) => f.publicValue);
        if (publicField) {
          const input = bindFields.querySelector<HTMLInputElement>(`[data-key="${publicField.key}"]`);
          if (input) input.value = p.name;
        }
        // Store the resolved id in a hidden field consumed by bind().
        let hidden = bindFields.querySelector<HTMLInputElement>('[data-key="playerId"]');
        if (!hidden) {
          hidden = document.createElement('input');
          hidden.type = 'hidden';
          hidden.dataset.key = 'playerId';
          bindFields.appendChild(hidden);
        }
        hidden.value = p.id;
        bindCandidates.style.display = 'none';
        bindStatus.textContent = `已选择：${p.name}`;
        bindStatus.style.color = '#8fb0ff';
      });
      bindCandidates.appendChild(row);
    }
    bindCandidates.style.display = 'block';
  } catch {
    bindCandidates.style.display = 'none';
  }
}

async function submitBind(): Promise<void> {
  const desc = selectedEntry?.descriptor;
  const provider = selectedEntry?.provider;
  if (!desc || !provider) return;
  const values: Record<string, string> = {};
  for (const field of desc.fields) {
    const input = bindFields.querySelector<HTMLInputElement>(`[data-key="${field.key}"]`);
    values[field.key] = input?.value.trim() ?? '';
  }
  const picked = bindFields.querySelector<HTMLInputElement>('[data-key="playerId"]')?.value;
  if (picked) values.playerId = picked;

  const missing = desc.fields.filter((f) => f.required && !values[f.key]);
  if (desc.requireOneOf && !desc.requireOneOf.some((k) => values[k])) {
    bindStatus.style.color = '#ffd166';
    bindStatus.textContent = `请至少填写：${desc.requireOneOf.join(' 或 ')}`;
    return;
  }
  if (missing.length && !desc.requireOneOf) {
    bindStatus.style.color = '#ffd166';
    bindStatus.textContent = `请填写：${missing.map((f) => f.label).join('、')}`;
    return;
  }

  bindSubmit.disabled = true;
  bindStatus.style.color = '#ffd166';
  bindStatus.textContent = '正在验证并绑定…';
  try {
    const result = await provider.bind({ gameId: bindGameSel.value, values, fetchImpl: nativeFetch });
    const entry: StoredAccount = {
      account: result.account,
      credential: result.credential,
      extras: result.extras,
    };
    await store.upsert(entry);
    storedAccounts = await store.list();
    renderAccountList();
    renderHome();
    bindPanel.style.display = 'none';
    bindStatus.textContent = '';
    // Load the new account and jump to its detail.
    await selectAccount(result.account.id);
  } catch (err) {
    bindStatus.style.color = '#ff8787';
    bindStatus.textContent = `绑定失败：${err instanceof Error ? err.message : String(err)}`;
  } finally {
    bindSubmit.disabled = false;
  }
}

// ---------------------------------------------------------------------------
// QR import modal (from the home page "从第三方导入" button)
// ---------------------------------------------------------------------------
function setQrStatus(message: string, color = '#ffd166'): void {
  qrStatus.style.color = color;
  qrStatus.textContent = message;
}

function openQrModal(): void {
  qrPasteInput.value = '';
  setQrStatus('');
  qrModal.style.display = 'flex';
}

function closeQrModal(): void {
  if (importingQr) return;
  qrModal.style.display = 'none';
}

async function importQrText(rawText: string): Promise<void> {
  const text = rawText.trim();
  if (!text) {
    setQrStatus('请先选择图片或粘贴二维码内容。');
    return;
  }
  if (importingQr) return;
  importingQr = true;
  qrGalleryBtn.disabled = true;
  qrCameraBtn.disabled = true;
  qrPasteBtn.disabled = true;
  setQrStatus('正在解析二维码并导入成绩…');
  try {
    let notes = { titleNote: '', uploadNote: '' };
    const result = await qrLocalProvider.bind(
      { gameId: 'maimai', values: { qrCode: text }, fetchImpl: nativeFetch },
      {
        onPayloadParsed: async (raw) => {
          notes = await postProcessQrPayload(raw as Awaited<ReturnType<typeof import('./maimai-save.js').readMaimaiSaveFromQr>>);
        },
      },
    );
    const payload = parseStoredQrPayload(result.extras?.[QR_LOCAL_PAYLOAD_KEY]);
    if (!payload) throw new Error('导入成绩数据解析失败');
    // Keep a single local QR account: replace the previous local-qr account.
    for (const entry of storedAccounts.filter((e) => e.account.providerId === 'local-qr')) {
      await store.remove(entry.account.id);
      loaded.delete(entry.account.id);
      if (activeAccountId === entry.account.id) activeAccountId = null;
    }
    const entry: StoredAccount = {
      account: result.account,
      credential: result.credential,
      extras: result.extras,
    };
    await store.upsert(entry);
    storedAccounts = await store.list();
    const card = normalizePayload(payload, maimaiAdapter, maimaiAdapter.profile);
    loaded.set(entry.account.id, { entry, payload, adapter: maimaiAdapter, card });
    activeAccountId = entry.account.id;
    activeGameId = 'maimai';
    renderHome();
    renderDetail();
    renderSearch();

    importingQr = false;
    qrGalleryBtn.disabled = false;
    qrCameraBtn.disabled = false;
    qrPasteBtn.disabled = false;
    qrModal.style.display = 'none';
    homeStatus.style.color = '#7ee0a8';
    homeStatus.textContent = `导入完成：${payload.scores.length} 条成绩${notes.titleNote}${notes.uploadNote}`;
    switchView('home');
  } catch (err) {
    importingQr = false;
    qrGalleryBtn.disabled = false;
    qrCameraBtn.disabled = false;
    qrPasteBtn.disabled = false;
    setQrStatus(`导入失败：${err instanceof Error ? err.message : String(err)}`, '#ff8787');
  }
}

async function handleQrImageFile(input: HTMLInputElement): Promise<void> {
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  setQrStatus('正在识别图片中的二维码…');
  try {
    const payloadText = await decodeQrFromImageFile(file);
    await importQrText(payloadText);
  } catch (err) {
    setQrStatus(err instanceof Error ? err.message : '二维码识别失败', '#ff8787');
  }
}

// ---------------------------------------------------------------------------
// View switching
// ---------------------------------------------------------------------------
function switchView(view: ViewName): void {
  viewHome.classList.toggle('active', view === 'home');
  viewDetail.classList.toggle('active', view === 'detail');
  viewSearch.classList.toggle('active', view === 'search');
  viewSettings.classList.toggle('active', view === 'settings');
  (Object.keys(tabs) as ViewName[]).forEach((name) => {
    tabs[name].classList.toggle('active', name === view);
  });
  if (view === 'settings') {
    showSettingsPage('menu');
  }
  if (view === 'detail') renderDetail();
  if (view === 'search') renderSearch();
  if (view === 'home') renderHome();
}

type SettingsPage = 'menu' | 'bind' | 'personalize' | 'about';

function showSettingsPage(page: SettingsPage): void {
  settingsMenuPanel.style.display = page === 'menu' ? 'block' : 'none';
  settingsBind.style.display = page === 'bind' ? 'block' : 'none';
  settingsPersonalize.style.display = page === 'personalize' ? 'block' : 'none';
  settingsAbout.style.display = page === 'about' ? 'block' : 'none';
  if (page === 'bind') {
    bindPanel.style.display = 'none';
    renderAccountList();
  }
  if (page === 'personalize') renderAccentOptions();
  if (page === 'about') aboutVersion.textContent = `v${APP_VERSION}`;
}

// ---------------------------------------------------------------------------
// Wire up
// ---------------------------------------------------------------------------
tabs.home.addEventListener('click', () => switchView('home'));
tabs.detail.addEventListener('click', () => switchView('detail'));
tabs.search.addEventListener('click', () => switchView('search'));
tabs.settings.addEventListener('click', () => switchView('settings'));
syncBtn.addEventListener('click', () => { void syncAll(); });
searchInput.addEventListener('input', renderSearch);
addAccountBtn.addEventListener('click', () => {
  bindPanel.style.display = 'block';
  bindBack.focus();
  renderBindFields();
});
bindBack.addEventListener('click', () => { bindPanel.style.display = 'none'; });
openBindBtn.addEventListener('click', () => showSettingsPage('bind'));
openPersonalizeBtn.addEventListener('click', () => showSettingsPage('personalize'));
openAboutBtn.addEventListener('click', () => showSettingsPage('about'));
settingsBindBack.addEventListener('click', () => showSettingsPage('menu'));
settingsPersonalizeBack.addEventListener('click', () => showSettingsPage('menu'));
settingsAboutBack.addEventListener('click', () => showSettingsPage('menu'));
bindGameSel.addEventListener('change', populateSources);
bindSourceSel.addEventListener('change', renderBindFields);
bindSubmit.addEventListener('click', () => { void submitBind(); });

qrGalleryBtn.addEventListener('click', () => qrGalleryInput.click());
qrCameraBtn.addEventListener('click', () => qrCameraInput.click());
qrGalleryInput.addEventListener('change', () => { void handleQrImageFile(qrGalleryInput); });
qrCameraInput.addEventListener('change', () => { void handleQrImageFile(qrCameraInput); });
qrPasteBtn.addEventListener('click', () => { void importQrText(qrPasteInput.value); });
qrClose.addEventListener('click', closeQrModal);
qrModal.addEventListener('click', (ev) => {
  if (ev.target === qrModal) closeQrModal();
});

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------
(async () => {
  applyAccent(loadAccent());
  storedAccounts = await store.list();
  populateGames();
  renderHome();
  renderDetail();
  renderSearch();
  // Warm up the first account so detail is available without a manual sync.
  const first = storedAccounts[0];
  if (first) {
    try {
      const data = await loadAccount(first, false);
      loaded.set(first.account.id, data);
      activeAccountId = first.account.id;
      renderHome();
      renderDetail();
      renderSearch();
    } catch {
      // Detail shows the "sync first" hint; the home status stays quiet.
    }
  }
})();
