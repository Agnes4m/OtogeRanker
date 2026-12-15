import type {
  BoundAccount,
  Credential,
  PlayerCandidate,
  StoredAccount,
} from '@or/core';
import { renderCardSvg, type CardData } from '@or/renderer';
import { DivingFishSource, maimaiAdapter } from '@or/adapter-maimai';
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
const statusEl = $('#status');
const cardEl = $('#card');
const accountPicker = $<HTMLSelectElement>('#account-picker');
const loadBtn = $<HTMLButtonElement>('#load');
const demoBtn = $<HTMLButtonElement>('#use-demo');

const tabHome = $<HTMLButtonElement>('#tab-home');
const tabAccounts = $<HTMLButtonElement>('#tab-accounts');
const viewHome = $('#view-home');
const viewAccounts = $('#view-accounts');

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

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
const store = new LocalAccountStore();
let storedAccounts: StoredAccount[] = [];
let selectedEntry: CatalogEntry | null = null;
let selectedCandidateId: string | null = null;
let candidateSearchTimer: number | undefined;

// ---------------------------------------------------------------------------
// Demo data (keeps the real Zod validation + normalization path exercised)
// ---------------------------------------------------------------------------
const DEMO_RECORDS = {
  nickname: '示例玩家',
  username: 'demo',
  rating: 15342,
  records: [
    { achievements: 100.5, ds: 14.7, dxScore: 3900, fc: 'fc', fs: 'fs', level: '15', level_index: 4, level_label: 'Re:MASTER', ra: 315, rate: 'sss', song_id: 12345, title: 'Example Song', type: 'DX' },
    { achievements: 99.2, ds: 13.5, dxScore: null, fc: 'fc', fs: null, level: '14', level_index: 3, level_label: 'MASTER', ra: 291, rate: 'ss', song_id: 999, title: 'Another Track', type: 'SD' },
    { achievements: 97.8, ds: 12.0, dxScore: null, fc: null, fs: null, level: '12+', level_index: 2, level_label: 'EXPERT', ra: 245, rate: 's', song_id: 777, title: 'Third Tune', type: 'DX' },
  ],
};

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

function showCard(data: CardData, message: string): void {
  cardEl.innerHTML = renderCardSvg(data);
  statusEl.style.color = '#7ee0a8';
  statusEl.textContent = message;
}

function showDemo(): void {
  const stubFetch = async () => new Response(JSON.stringify(DEMO_RECORDS), {
    status: 200, headers: { 'Content-Type': 'application/json' },
  });
  const source = new DivingFishSource({ mode: 'import-token', value: 'demo' }, stubFetch);
  source.readFresh().then((payload) => {
    showCard(normalizePayload(payload, maimaiAdapter, maimaiAdapter.profile),
      `示例数据：${payload.scores.length} 条成绩（未使用真实 token）`);
  }).catch((err: unknown) => {
    statusEl.style.color = '#ff8787';
    statusEl.textContent = `示例渲染失败：${String(err)}`;
  });
}

// ---------------------------------------------------------------------------
// Home: load from a bound account
// ---------------------------------------------------------------------------
function refreshPicker(): void {
  accountPicker.innerHTML = '';
  if (storedAccounts.length === 0) {
    const opt = document.createElement('option');
    opt.textContent = '（尚未绑定账号）';
    opt.value = '';
    accountPicker.appendChild(opt);
    loadBtn.disabled = true;
    return;
  }
  loadBtn.disabled = false;
  for (const entry of storedAccounts) {
    const opt = document.createElement('option');
    opt.value = entry.account.id;
    opt.textContent = `${gameName(entry.account.gameId)} · ${entry.account.displayName}（${entry.account.providerTitle}）`;
    accountPicker.appendChild(opt);
  }
}

async function loadSelected(): Promise<void> {
  const id = accountPicker.value;
  const entry = storedAccounts.find((s) => s.account.id === id);
  if (!entry) {
    statusEl.style.color = '#ffd166';
    statusEl.textContent = '请先在「账号页」添加并绑定一个账号。';
    return;
  }
  const loader = makeLoader(entry.account, entry.credential, nativeFetch);
  if (!loader) {
    statusEl.style.color = '#ff8787';
    statusEl.textContent = `找不到该游戏的数据源：${entry.account.providerId}`;
    return;
  }
  loadBtn.disabled = true;
  statusEl.style.color = '#ffd166';
  statusEl.textContent = `正在从 ${loader.entry.descriptor.title} 加载 ${gameName(entry.account.gameId)} 成绩…`;
  try {
    const bundle = await loader.entry.adapter.loadBundle({
      source: loader.source,
      account: entry.account,
    });
    // Refresh credential if the source rotated its session (e.g. majdata cookies).
    const fresh = loader.source.currentCredential?.();
    if (fresh) {
      entry.credential = fresh;
      await store.upsert(entry);
    }
    showCard(normalizePayload(bundle.payload as never, loader.entry.adapter, loader.entry.adapter.profile),
      `已加载 ${(bundle.payload as any).scores?.length ?? 0} 条成绩 · 来源：${bundle.payload.source.label}`);
  } catch (err) {
    statusEl.style.color = '#ff8787';
    statusEl.textContent = `加载失败：${err instanceof Error ? err.message : String(err)}`;
  } finally {
    loadBtn.disabled = false;
  }
}

// ---------------------------------------------------------------------------
// Account page: list / add / remove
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
      renderAccountList();
      refreshPicker();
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
    refreshPicker();
    bindPanel.style.display = 'none';
    bindStatus.textContent = '';
    // Jump back to home with the new account selected.
    switchView('home');
    accountPicker.value = result.account.id;
    loadBtn.click();
  } catch (err) {
    bindStatus.style.color = '#ff8787';
    bindStatus.textContent = `绑定失败：${err instanceof Error ? err.message : String(err)}`;
  } finally {
    bindSubmit.disabled = false;
  }
}

// ---------------------------------------------------------------------------
// View switching
// ---------------------------------------------------------------------------
function switchView(view: 'home' | 'accounts'): void {
  const isHome = view === 'home';
  viewHome.classList.toggle('active', isHome);
  viewAccounts.classList.toggle('active', !isHome);
  tabHome.classList.toggle('active', isHome);
  tabAccounts.classList.toggle('active', !isHome);
  if (!isHome) {
    bindPanel.style.display = 'none';
    renderAccountList();
  }
}

// ---------------------------------------------------------------------------
// Wire up
// ---------------------------------------------------------------------------
tabHome.addEventListener('click', () => switchView('home'));
tabAccounts.addEventListener('click', () => switchView('accounts'));
loadBtn.addEventListener('click', loadSelected);
demoBtn.addEventListener('click', showDemo);
addAccountBtn.addEventListener('click', () => {
  bindPanel.style.display = 'block';
  bindBack.focus();
  renderBindFields();
});
bindBack.addEventListener('click', () => { bindPanel.style.display = 'none'; });
bindGameSel.addEventListener('change', populateSources);
bindSourceSel.addEventListener('change', renderBindFields);
bindSubmit.addEventListener('click', submitBind);

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------
(async () => {
  storedAccounts = await store.list();
  refreshPicker();
  renderAccountList();
  populateGames();
  // With a saved account, load it directly ("下次免输入"); otherwise show demo.
  if (storedAccounts.length > 0) {
    await loadSelected();
  } else {
    showDemo();
  }
})();
