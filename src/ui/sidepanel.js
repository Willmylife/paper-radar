import {
  STORAGE_KEYS,
  MSG,
  DEFAULT_SETTINGS,
  READING_MODES,
  READING_STATUS,
  ARXIV_CATEGORIES,
  DOMAIN_PACKS,
} from '../shared/constants.js';
import {
  normalizeUserReadingStatus,
  isSubscribedJournalPaper,
  getTimeBucket,
  extractPaperSignals,
  segmentAbstractSentences,
  classifyPaperBucket,
  extractPaperDigest,
  selectTopBriefingPapers,
  getEffectiveTopics,
} from '../shared/scoring.js';
import {
  loadAllData,
  saveSettings,
  updateUserState,
  updatePaperAiFields,
  formatPaperMarkdown,
  exportStarredMarkdown,
  applyDomainPack,
  buildShareableConfig,
  parseImportedConfig,
  rescoreAllCachedPapers,
  markPapersRead,
  formatPaperBibtex,
} from '../shared/storage.js';
import {
  normalizeBaseUrl,
  buildLlmErrorMessage,
  testLlmConnection,
  generateInterviewSummary,
  batchRerankPapers,
} from '../shared/ai.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const ICON_PATHS = {
  'vla-general': [
    ['path', { d: 'M12 3v6m0 0l-4 4m4-4l4 4' }],
    ['circle', { cx: '12', cy: '17', r: '3' }],
  ],
  'dexterous-contact': [
    ['path', { d: 'M18 11V6a2 2 0 0 0-4 0v4' }],
    ['path', { d: 'M14 10V4a2 2 0 0 0-4 0v6' }],
    ['path', { d: 'M10 10.5V6a2 2 0 0 0-4 0v8' }],
    ['path', { d: 'M6 14a4 4 0 0 0 4 4h4a4 4 0 0 0 4-4v-3' }],
  ],
  'loco-wbc': [
    ['circle', { cx: '12', cy: '5', r: '2' }],
    ['path', { d: 'M12 7v5l-3 5m3-5l3 5M8 10h8' }],
  ],
  'sim2real-rl': [
    ['polyline', { points: '17 1 21 5 17 9' }],
    ['path', { d: 'M3 11V9a4 4 0 0 1 4-4h14' }],
    ['polyline', { points: '7 23 3 19 7 15' }],
    ['path', { d: 'M21 13v2a4 4 0 0 1-4 4H3' }],
  ],
  'survey-bench': [
    ['path', { d: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20' }],
    ['path', { d: 'M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z' }],
  ],
  tag: [
    ['path', { d: 'M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z' }],
    ['line', { x1: '7', y1: '7', x2: '7.01', y2: '7' }],
  ],
  journal: [
    ['path', { d: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20' }],
    ['path', { d: 'M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z' }],
  ],
  bookmark: [
    ['path', { d: 'M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z' }],
  ],
  'bookmark-filled': [
    ['path', { d: 'M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z', fill: 'currentColor' }],
  ],
  star: [
    ['polygon', { points: '12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2' }],
  ],
  'star-filled': [
    ['polygon', { points: '12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2', fill: 'currentColor' }],
  ],
  'eye-off': [
    ['path', { d: 'M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94' }],
    ['path', { d: 'M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19' }],
    ['line', { x1: '1', y1: '1', x2: '23', y2: '23' }],
  ],
  restore: [
    ['polyline', { points: '1 4 1 10 7 10' }],
    ['path', { d: 'M3.51 15a9 9 0 1 0 2.13-9.36L1 10' }],
  ],
  'chevron-down': [['polyline', { points: '6 9 12 15 18 9' }]],
  'chevron-up': [['polyline', { points: '18 15 12 9 6 15' }]],
  pdf: [
    ['path', { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' }],
    ['polyline', { points: '14 2 14 8 20 8' }],
  ],
  code: [
    ['polyline', { points: '16 18 22 12 16 6' }],
    ['polyline', { points: '8 6 2 12 8 18' }],
  ],
  link: [
    ['path', { d: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6' }],
    ['polyline', { points: '15 3 21 3 21 9' }],
    ['line', { x1: '10', y1: '14', x2: '21', y2: '3' }],
  ],
  copy: [
    ['rect', { x: '9', y: '9', width: '13', height: '13', rx: '2', ry: '2' }],
    ['path', { d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' }],
  ],
  sparkles: [
    ['path', { d: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z' }],
  ],
  check: [['polyline', { points: '20 6 9 17 4 12' }]],
  close: [
    ['line', { x1: '18', y1: '6', x2: '6', y2: '18' }],
    ['line', { x1: '6', y1: '6', x2: '18', y2: '18' }],
  ],
  plus: [
    ['line', { x1: '12', y1: '5', x2: '12', y2: '19' }],
    ['line', { x1: '5', y1: '12', x2: '19', y2: '12' }],
  ],
};

function createSvgIcon(name, size = 14) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  const shapes = ICON_PATHS[name] || ICON_PATHS.tag;
  for (const [tag, attrs] of shapes) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, v);
    }
    svg.appendChild(el);
  }
  return svg;
}

const DEFAULT_MODE_LABELS = {
  'job-engineering': {
    cardTitle: 'AI 面试与工程速读',
    labels: ['1. 核心痛点与改进：', '2. 架构与输入输出：', '3. 实验平台与基准：', '4. 复现门槛与面试追问：'],
  },
  'academic-research': {
    cardTitle: 'AI 科研精读卡',
    labels: ['1. 研究问题与动机：', '2. 核心方法与创新：', '3. 实验设计与主要结论：', '4. 局限性与后续研究思路：'],
  },
  'industry-brief': {
    cardTitle: 'AI 行业速扫卡',
    labels: ['1. 一句话讲清在干嘛：', '2. 技术路线与关键突破：', '3. 落地场景与效果证据：', '4. 成熟度与投入建议：'],
  },
};

function getReadingModeSpec(modeId) {
  const key = DEFAULT_MODE_LABELS[modeId] ? modeId : 'job-engineering';
  const fromConst = READING_MODES?.[key];
  const fallback = DEFAULT_MODE_LABELS[key];
  let labels = fallback.labels;
  if (fromConst?.labels && Array.isArray(fromConst.labels) && fromConst.labels.length === 4) {
    labels = fromConst.labels.map((l, idx) => `${idx + 1}. ${String(l).replace(/^\d+\.\s*/, '').replace(/[:：]$/, '')}：`);
  } else if (fromConst?.fieldLabels && typeof fromConst.fieldLabels === 'object') {
    const f = fromConst.fieldLabels;
    labels = [
      `1. ${f.baselineGap || '核心痛点'}：`,
      `2. ${f.architectureIO || '核心方法'}：`,
      `3. ${f.hardwareBenchmarks || '实验结论'}：`,
      `4. ${f.codeCritique || '延伸思考'}：`,
    ];
  }
  return {
    cardTitle: fromConst?.cardTitle || fallback.cardTitle,
    labels,
  };
}

const state = {
  papersById: {},
  userStateById: {},
  settings: structuredClone(DEFAULT_SETTINGS),
  syncMeta: {},
  activeTab: 'inbox', // 'inbox' | 'to-read' | 'starred' | 'all' | 'search'
  activeJournalId: null,
  activeBucket: 'all', // 'all' | topic.id
  activeVenue: 'all',
  hasCodeOnly: false,
  includeLowScore: false,
  showReadInInbox: false,
  searchQuery: '',
  onlineSearchResults: [],
  showAllInbox: false,
  selectedPaperId: null,
  readerCollapsed: false,
  readerTab: 'overview', // 'overview' | 'outline' | 'pdf'
  expandedCardIds: new Set(),
  generatingAiIds: new Set(),
  fetchingDetailIds: new Set(),
  fetchingOutlineIds: new Set(),
  fetchingRefsIds: new Set(),
  htmlCacheById: {}, // { [arxivId]: outline | { unavailable: true, reason } }
  refsCacheById: {}, // { [paperId]: { references, citations } }
  batchAbortController: null,
  syncErrorsOpen: false,
  pendingRenderAfterNoteBlur: false,
  isTabMode: false,
  lastVisibleCount: 0,
  sortBy: 'score',
  visiblePaperIds: [],
  draftJournals: [],
  draftTopics: [],
};

const els = {};

function $(id) {
  return document.getElementById(id);
}

function isDesktopThreeCol() {
  return state.isTabMode && window.innerWidth >= 1024;
}

function isSettingsOpen() {
  return Boolean(els.settingsView && !els.settingsView.classList.contains('hidden'));
}

function isLlmConfigured(settings = state.settings) {
  const llm = settings?.llm;
  return Boolean(
    llm &&
    llm.enabled &&
    normalizeBaseUrl(llm.baseUrl || '') &&
    String(llm.model || '').trim()
  );
}

function syncDesktopLayout() {
  const settingsOpen = isSettingsOpen();
  const threeCol = isDesktopThreeCol();
  document.body.classList.toggle('reader-collapsed', threeCol && !settingsOpen && state.readerCollapsed);
  if (els.detailPane) {
    els.detailPane.classList.toggle('hidden', settingsOpen || !threeCol || state.readerCollapsed);
  }
  els.toggleSettingsBtn?.classList.toggle('is-active', settingsOpen);
}

function closeReaderPane() {
  if (!isDesktopThreeCol()) return;
  state.readerCollapsed = true;
  syncDesktopLayout();
  renderMainWorkspace();
}

function openPaperInReader(paperId) {
  state.selectedPaperId = paperId;
  if (isDesktopThreeCol()) {
    state.readerCollapsed = false;
    syncDesktopLayout();
  } else {
    if (state.expandedCardIds.has(paperId)) {
      state.expandedCardIds.delete(paperId);
    } else {
      state.expandedCardIds.add(paperId);
    }
  }
  renderMainWorkspace();
}

function safeHttpUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return '';
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

function sendSwMessage(message) {
  if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(message, (response) => {
        if (chrome.runtime.lastError) {
          resolve(null);
          return;
        }
        resolve(response || null);
      });
    } catch {
      resolve(null);
    }
  });
}

let toastTimer = null;
function showToast(message, isError = false) {
  const banner = els.toastBanner;
  if (!banner) return;
  banner.textContent = message;
  banner.classList.toggle('toast-error', isError);
  banner.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    banner.classList.add('hidden');
  }, isError ? 6000 : 3000);
}

function resolveEffectiveTheme(themeSetting) {
  if (themeSetting === 'dark' || themeSetting === 'light') {
    return themeSetting;
  }
  const prefersDark =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  return prefersDark ? 'dark' : 'light';
}

function applyTheme(themeSetting) {
  document.documentElement.setAttribute('data-theme', resolveEffectiveTheme(themeSetting));
}

function formatShortDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function formatSyncTime(iso) {
  if (!iso) return '尚未同步';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '尚未同步';
  return d.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatVenueWithIssue(paper) {
  const base =
    Array.isArray(paper.venueHistory) && paper.venueHistory.length > 1
      ? paper.venueHistory.join(' → ')
      : paper.venue || 'Unknown';
  const vol = paper.volume ? `Vol.${paper.volume}` : '';
  const iss = paper.issue ? `No.${paper.issue}` : '';
  const issuePart = [vol, iss].filter(Boolean).join(' ');
  return issuePart ? `${base} · ${issuePart}` : base;
}

function hasActiveDrawerFilters() {
  return Boolean(
    state.searchQuery.trim() ||
    state.activeVenue !== 'all' ||
    state.hasCodeOnly ||
    state.includeLowScore
  );
}

function paperMatchesCommonFilters(paper, userState) {
  if (state.activeVenue !== 'all' && (paper.venue || 'Unknown') !== state.activeVenue) {
    return false;
  }
  if (state.hasCodeOnly && !paper.hasCode && !paper.codeUrl) {
    return false;
  }
  const q = state.searchQuery.trim().toLowerCase();
  if (q) {
    const haystack = [
      paper.title,
      paper.aiTitleZh,
      paper.aiOneLiner,
      paper.tldr,
      paper.abstract,
      Array.isArray(paper.authors) ? paper.authors.join(' ') : paper.authors,
      Array.isArray(paper.affiliations) ? paper.affiliations.join(' ') : '',
      paper.venue,
      Array.isArray(paper.matchedKeywords) ? paper.matchedKeywords.join(' ') : '',
      userState?.note || '',
    ]
      .join(' ')
      .toLowerCase();
    if (!haystack.includes(q)) return false;
  }
  return true;
}

function sortPapersByPriority(papers) {
  return [...papers].sort((a, b) => {
    if (state.sortBy === 'date') {
      const tA = new Date(a.publishedAt || a.fetchedAt || 0).getTime();
      const tB = new Date(b.publishedAt || b.fetchedAt || 0).getTime();
      if (tB !== tA) return tB - tA;
    } else if (state.sortBy === 'stars') {
      const sA = Number(a.codeStars || 0);
      const sB = Number(b.codeStars || 0);
      if (sB !== sA) return sB - sA;
    }

    const pA =
      (a.aiScore != null ? Number(a.aiScore) * 3 : 0) +
      Number(a.score || 0) +
      (a.hasCode || a.codeUrl ? 4 : 0) +
      (a.hasRealRobotSignal ? 3 : 0);
    const pB =
      (b.aiScore != null ? Number(b.aiScore) * 3 : 0) +
      Number(b.score || 0) +
      (b.hasCode || b.codeUrl ? 4 : 0) +
      (b.hasRealRobotSignal ? 3 : 0);
    if (pB !== pA) return pB - pA;
    const tA = new Date(a.publishedAt || a.fetchedAt || 0).getTime();
    const tB = new Date(b.publishedAt || b.fetchedAt || 0).getTime();
    return tB - tA;
  });
}

function findActivePaperRecord(paperId) {
  if (!paperId) return null;
  if (state.papersById[paperId]) return state.papersById[paperId];
  return state.onlineSearchResults.find((p) => p.id === paperId) || null;
}

function renderSignalBadges(paper, container, maxCount = 3) {
  const signals = extractPaperSignals(paper, state.settings).slice(0, maxCount);
  for (const sig of signals) {
    const span = document.createElement('span');
    span.className = `signal-badge signal-${sig.kind || 'general'}`;
    span.textContent = sig.label;
    container.appendChild(span);
  }
}

function renderSyncStatus() {
  const meta = state.syncMeta || {};
  const isSyncing = meta.status === 'syncing' || Boolean(meta.isSyncing);

  els.syncNowBtn.disabled = isSyncing;
  els.syncNowBtn.classList.toggle('is-spinning', isSyncing);

  if (isSyncing) {
    const doneCount =
      meta.sourceStatus && typeof meta.sourceStatus === 'object'
        ? Object.keys(meta.sourceStatus).length
        : 0;
    els.syncStatusText.textContent = doneCount > 0 ? `同步中 (${doneCount})` : '同步中...';
  } else {
    const count = Object.keys(state.papersById || {}).length;
    els.syncStatusText.textContent = meta.lastSyncAt
      ? `${formatSyncTime(meta.lastSyncAt)} · ${count}篇`
      : `${count}篇`;
  }

  const errors =
    meta.sourceStatus && typeof meta.sourceStatus === 'object'
      ? Object.entries(meta.sourceStatus)
          .filter(([, info]) => info && info.ok === false && info.error)
          .map(([srcId, info]) => [srcId, info.error])
      : [];

  if (errors.length === 0 && meta.status === 'error' && meta.lastError) {
    errors.push(['sync', meta.lastError]);
  }

  if (errors.length > 0) {
    els.syncErrorsToggle.classList.remove('hidden');
    els.syncErrorsToggle.textContent = `! ${errors.length}`;
    els.syncErrorsPanel.innerHTML = '';
    const title = document.createElement('strong');
    title.textContent = '部分数据源拉取异常（其余源已正常保存）：';
    const ul = document.createElement('ul');
    for (const [srcId, msg] of errors) {
      const li = document.createElement('li');
      li.textContent = `${srcId}: ${msg}`;
      ul.appendChild(li);
    }
    els.syncErrorsPanel.appendChild(title);
    els.syncErrorsPanel.appendChild(ul);
    els.syncErrorsPanel.classList.toggle('hidden', !state.syncErrorsOpen);
  } else {
    els.syncErrorsToggle.classList.add('hidden');
    els.syncErrorsPanel.classList.add('hidden');
  }
}

function updateCountsAndVenues(briefing) {
  const all = Object.values(state.papersById || {});
  let toRead = 0;
  let starred = 0;
  let visibleAll = 0;
  const venues = new Set();

  for (const paper of all) {
    const u = state.userStateById[paper.id] || {};
    if (paper.venue) venues.add(paper.venue);
    if (!u.hidden) {
      visibleAll += 1;
      if (u.starred) starred += 1;
      if (normalizeUserReadingStatus(u) === READING_STATUS.TO_READ) toRead += 1;
    }
  }

  els.countInbox.textContent = String(briefing.topPapers.length);
  els.countToRead.textContent = String(toRead);
  els.countStarred.textContent = String(starred);
  els.countAll.textContent = String(visibleAll);

  const hasSearch = state.onlineSearchResults.length > 0;
  els.searchResultTabBtn.classList.toggle('hidden', !hasSearch);
  els.countSearch.textContent = String(state.onlineSearchResults.length);

  // Progressive AI visibility: hide batch button if LLM not configured
  els.batchAiBtn.classList.toggle('hidden', !isLlmConfigured());

  const currentVenue = state.activeVenue;
  const sorted = Array.from(venues).sort((a, b) => a.localeCompare(b));
  els.venueFilter.innerHTML = '';
  const allOpt = document.createElement('option');
  allOpt.value = 'all';
  allOpt.textContent = '全部来源';
  els.venueFilter.appendChild(allOpt);
  for (const v of sorted) {
    const opt = document.createElement('option');
    opt.value = v;
    opt.textContent = v;
    els.venueFilter.appendChild(opt);
  }
  els.venueFilter.value = venues.has(currentVenue) ? currentVenue : 'all';
  state.activeVenue = els.venueFilter.value;
}

function renderJournalNavList() {
  const journals = (state.settings?.journals || []).filter((j) => j.enabled !== false);
  els.journalNavList.innerHTML = '';

  if (journals.length === 0) {
    const hint = document.createElement('span');
    hint.className = 'field-hint';
    hint.textContent = '暂无订阅期刊';
    els.journalNavList.appendChild(hint);
    return;
  }

  const allPapers = Object.values(state.papersById || {});
  for (const j of journals) {
    let unreadCount = 0;
    for (const p of allPapers) {
      const u = state.userStateById[p.id] || {};
      if (u.hidden) continue;
      if (
        normalizeUserReadingStatus(u) === READING_STATUS.UNREAD &&
        isSubscribedJournalPaper(p, { journals: [j] })
      ) {
        unreadCount += 1;
      }
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `pill-btn ${state.activeJournalId === j.id ? 'active' : ''}`.trim();
    btn.appendChild(createSvgIcon('journal', 13));
    const labelSpan = document.createElement('span');
    labelSpan.textContent = j.name;
    btn.appendChild(labelSpan);
    const countSpan = document.createElement('span');
    countSpan.className = 'pill-count';
    countSpan.textContent = String(unreadCount);
    btn.appendChild(countSpan);

    btn.addEventListener('click', () => {
      state.activeJournalId = state.activeJournalId === j.id ? null : j.id;
      state.activeBucket = 'all';
      state.showAllInbox = false;
      setSettingsVisible(false);
      renderMainWorkspace();
    });
    els.journalNavList.appendChild(btn);
  }
}

function renderBucketPills(briefing) {
  const topics = getEffectiveTopics(state.settings);
  const bucketCounts = {};
  for (const t of topics) {
    bucketCounts[t.id] = 0;
  }

  if (state.activeTab === 'inbox' && !state.activeJournalId) {
    for (const t of topics) {
      bucketCounts[t.id] = (briefing.allInboxByBucket[t.id] || []).length;
    }
  } else {
    for (const paper of Object.values(state.papersById || {})) {
      const u = state.userStateById[paper.id] || {};
      if (u.hidden && !(state.activeTab === 'all' && state.includeLowScore)) continue;
      if (state.activeTab === 'to-read' && normalizeUserReadingStatus(u) !== READING_STATUS.TO_READ) continue;
      if (state.activeTab === 'starred' && !u.starred) continue;
      const bid = classifyPaperBucket(paper, state.settings);
      if (bid !== 'unmatched' && bucketCounts[bid] !== undefined) {
        bucketCounts[bid] += 1;
      }
    }
  }

  if (state.activeBucket !== 'all' && !topics.some((t) => t.id === state.activeBucket)) {
    state.activeBucket = 'all';
  }

  els.bucketPills.innerHTML = '';
  for (const t of topics) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `pill-btn ${state.activeBucket === t.id ? 'active' : ''}`.trim();
    btn.appendChild(createSvgIcon(t.id, 13));
    const labelSpan = document.createElement('span');
    labelSpan.textContent = t.shortName || t.name;
    btn.appendChild(labelSpan);
    const countSpan = document.createElement('span');
    countSpan.className = 'pill-count';
    countSpan.textContent = String(bucketCounts[t.id] || 0);
    btn.appendChild(countSpan);

    btn.addEventListener('click', () => {
      state.activeBucket = state.activeBucket === t.id ? 'all' : t.id;
      state.activeJournalId = null;
      state.showAllInbox = false;
      setSettingsVisible(false);
      renderMainWorkspace();
    });
    els.bucketPills.appendChild(btn);
  }
}

function createLinkPill(label, href, iconName, extraClass = '') {
  const safeHref = safeHttpUrl(href);
  if (!safeHref) return null;
  const a = document.createElement('a');
  a.className = `link-pill ${extraClass}`.trim();
  a.href = safeHref;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  if (iconName) {
    a.appendChild(createSvgIcon(iconName, 11));
  }
  a.appendChild(document.createTextNode(label));
  a.addEventListener('click', (e) => e.stopPropagation());
  return a;
}

function createActionIconBtn(iconName, label, title, onClick, extraClass = '') {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `card-action-icon-btn ${extraClass}`.trim();
  if (title) btn.title = title;
  if (iconName) btn.appendChild(createSvgIcon(iconName, 13));
  if (label) {
    const span = document.createElement('span');
    span.textContent = label;
    btn.appendChild(span);
  }
  btn.addEventListener('click', onClick);
  return btn;
}

async function addOnlinePaperToLibrary(paper, initialStatus) {
  const res = await sendSwMessage({
    type: MSG.ADD_SINGLE_PAPER || 'ADD_SINGLE_PAPER',
    paper,
    initialStatus,
  });
  if (res && res.ok) {
    await refreshFromStorage({ deferIfNoteFocused: true });
    showToast(initialStatus === READING_STATUS.TO_READ ? '已收入「待精读」' : '已收入书库');
  } else {
    showToast(`入库失败：${res?.error || '后台未响应'}`, true);
  }
}

async function maybeFetchPaperDetail(paper) {
  if (!paper || paper.s2EnrichedAt || state.fetchingDetailIds.has(paper.id)) return;
  state.fetchingDetailIds.add(paper.id);
  try {
    const isStored = Boolean(state.papersById[paper.id]);
    const res = await sendSwMessage({
      type: MSG.FETCH_PAPER_DETAIL || 'FETCH_PAPER_DETAIL',
      paperId: isStored ? paper.id : null,
      paper,
    });
    if (res && res.ok && res.detail) {
      const target = findActivePaperRecord(paper.id);
      if (target) {
        Object.assign(target, res.detail);
      }
      if (state.selectedPaperId === paper.id) {
        renderDetailPane();
      }
    }
  } finally {
    state.fetchingDetailIds.delete(paper.id);
  }
}

async function maybeFetchArxivHtml(paper) {
  if (!paper?.arxivId) return;
  const arxivId = paper.arxivId;
  if (state.htmlCacheById[arxivId] || state.fetchingOutlineIds.has(arxivId)) return;
  state.fetchingOutlineIds.add(arxivId);
  renderDetailPane();
  try {
    const res = await sendSwMessage({
      type: MSG.FETCH_ARXIV_HTML || 'FETCH_ARXIV_HTML',
      arxivId,
    });
    if (res && res.ok && res.outline) {
      state.htmlCacheById[arxivId] = res.outline;
    } else {
      state.htmlCacheById[arxivId] = {
        unavailable: true,
        reason: res?.error || '该论文暂无 arXiv HTML5 全文版本',
      };
    }
  } finally {
    state.fetchingOutlineIds.delete(arxivId);
    if (state.selectedPaperId === paper.id) {
      renderDetailPane();
    }
  }
}

async function handleFetchPaperRefs(paper) {
  if (!paper || state.fetchingRefsIds.has(paper.id)) return;
  state.fetchingRefsIds.add(paper.id);
  renderDetailPane();
  try {
    const res = await sendSwMessage({
      type: MSG.FETCH_PAPER_REFS || 'FETCH_PAPER_REFS',
      paper,
    });
    if (res && res.ok) {
      state.refsCacheById[paper.id] = {
        references: res.references || [],
        citations: res.citations || [],
      };
    } else {
      showToast(`获取引文失败：${res?.error || '请稍后重试'}`, true);
    }
  } finally {
    state.fetchingRefsIds.delete(paper.id);
    if (state.selectedPaperId === paper.id) {
      renderDetailPane();
    }
  }
}

function openImageLightbox(src, caption) {
  const safeSrc = safeHttpUrl(src);
  if (!safeSrc) return;
  els.lightboxImg.src = safeSrc;
  els.lightboxCaption.textContent = caption || '';
  els.imageLightbox.classList.remove('hidden');
}

function closeImageLightbox() {
  els.imageLightbox.classList.add('hidden');
  els.lightboxImg.src = '';
}

function buildSegmentedAbstractEl(abstractText) {
  const segments = segmentAbstractSentences(abstractText);
  if (segments.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'reader-abstract';
    empty.textContent = '暂无摘要。';
    return empty;
  }

  const wrap = document.createElement('div');
  wrap.className = 'segmented-abstract';
  for (const seg of segments) {
    const row = document.createElement('div');
    row.className = `abstract-segment role-${seg.role || 'general'}`;
    if (seg.roleLabel) {
      const badge = document.createElement('span');
      badge.className = 'abstract-role-tag';
      badge.textContent = seg.roleLabel;
      row.appendChild(badge);
    }
    row.appendChild(document.createTextNode(seg.text));
    wrap.appendChild(row);
  }
  return wrap;
}

function buildReaderOverviewTab(paper, u, isStored) {
  const frag = document.createDocumentFragment();

  const linksRow = document.createElement('div');
  linksRow.className = 'card-links-row';
  const effectivePdf = paper.openAccessPdfUrl || paper.pdfUrl;
  const pills = [
    paper.paperUrl ? createLinkPill('原文', paper.paperUrl, 'link') : null,
    effectivePdf ? createLinkPill('PDF', effectivePdf, 'pdf') : null,
    paper.codeUrl
      ? createLinkPill(`Code${paper.codeStars ? ` ★${paper.codeStars}` : ''}`, paper.codeUrl, 'code', 'link-pill-code')
      : paper.anonCodeUrl
        ? createLinkPill('匿名代码', paper.anonCodeUrl, 'code')
        : null,
    paper.projectUrl ? createLinkPill('Project', paper.projectUrl, 'link') : null,
  ];
  for (const p of pills) {
    if (p) linksRow.appendChild(p);
  }
  if (!isStored) {
    const addToReadBtn = createActionIconBtn('plus', '收入待读', '', () =>
      addOnlinePaperToLibrary(paper, READING_STATUS.TO_READ), 'is-ai'
    );
    const addLibBtn = createActionIconBtn('plus', '收入书库', '', () =>
      addOnlinePaperToLibrary(paper, READING_STATUS.UNREAD)
    );
    linksRow.appendChild(addToReadBtn);
    linksRow.appendChild(addLibBtn);
  }
  if (linksRow.childElementCount > 0) frag.appendChild(linksRow);

  if (paper.authors?.length || paper.affiliations?.length || paper.citationCount != null) {
    const infoLine = document.createElement('div');
    infoLine.className = 'paper-authors';
    const parts = [];
    if (paper.authors?.length) {
      parts.push(
        Array.isArray(paper.authors)
          ? paper.authors.slice(0, 8).join(', ') + (paper.authors.length > 8 ? ' et al.' : '')
          : String(paper.authors)
      );
    }
    if (paper.affiliations?.length) {
      parts.push(`机构：${paper.affiliations.join(' / ')}`);
    }
    if (paper.citationCount != null) {
      parts.push(`被引 ${paper.citationCount}${paper.influentialCitationCount ? `（高影响 ${paper.influentialCitationCount}）` : ''}`);
    }
    infoLine.textContent = parts.join(' · ');
    frag.appendChild(infoLine);
  }

  const calloutText = paper.aiOneLiner || paper.tldr;
  if (calloutText) {
    const callout = document.createElement('div');
    callout.className = 'reader-callout';
    callout.textContent = calloutText;
    frag.appendChild(callout);
  }

  frag.appendChild(buildSegmentedAbstractEl(paper.abstract));

  if (paper.interviewSummary) {
    const ic = paper.interviewSummary;
    const modeSpec = getReadingModeSpec(ic.readingMode || state.settings.readingMode);
    const icBox = document.createElement('div');
    icBox.className = 'interview-card';

    const icHeader = document.createElement('div');
    icHeader.className = 'interview-card-header';
    const icTitle = document.createElement('span');
    icTitle.textContent = `${modeSpec.cardTitle} (${ic.model || 'LLM'})`;
    icHeader.appendChild(icTitle);
    icBox.appendChild(icHeader);

    const values = [ic.baselineGap, ic.architectureIO, ic.hardwareBenchmarks, ic.codeCritique];
    for (let i = 0; i < 4; i += 1) {
      const item = document.createElement('div');
      item.className = 'interview-item';
      const strong = document.createElement('strong');
      strong.textContent = modeSpec.labels[i];
      item.appendChild(strong);
      item.appendChild(document.createTextNode(values[i] || '未提及'));
      icBox.appendChild(item);
    }
    frag.appendChild(icBox);
  }

  if (isStored) {
    const noteArea = document.createElement('textarea');
    noteArea.className = 'note-textarea';
    noteArea.placeholder = '记录阅读笔记、核心公式或后续想法（失焦或 Ctrl+Enter 自动保存）...';
    noteArea.value = u.note || '';
    let lastSavedNote = u.note || '';
    const saveNote = async () => {
      const nextNote = noteArea.value.trim();
      if (nextNote !== lastSavedNote) {
        lastSavedNote = nextNote;
        await updateUserState(paper.id, { note: nextNote });
      }
      if (state.pendingRenderAfterNoteBlur) {
        state.pendingRenderAfterNoteBlur = false;
        renderMainWorkspace();
      }
    };
    noteArea.addEventListener('blur', saveNote);
    noteArea.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) noteArea.blur();
    });
    frag.appendChild(noteArea);
  }

  // On-demand References & Citations
  const relWrap = document.createElement('div');
  relWrap.className = 'relations-panel';
  const cachedRefs = state.refsCacheById[paper.id];
  if (!cachedRefs) {
    const loadBtn = document.createElement('button');
    loadBtn.type = 'button';
    loadBtn.className = 'btn btn-ghost btn-sm';
    const isLoading = state.fetchingRefsIds.has(paper.id);
    loadBtn.disabled = isLoading;
    loadBtn.textContent = isLoading ? '正在加载参考文献与被引论文...' : '加载参考文献与被引论文';
    loadBtn.addEventListener('click', () => handleFetchPaperRefs(paper));
    relWrap.appendChild(loadBtn);
  } else {
    const renderRelGroup = (title, list) => {
      const header = document.createElement('strong');
      header.style.fontSize = '12px';
      header.textContent = `${title} (${list.length})`;
      relWrap.appendChild(header);
      if (list.length === 0) {
        const empty = document.createElement('span');
        empty.className = 'field-hint';
        empty.textContent = '暂无公开引文记录';
        relWrap.appendChild(empty);
        return;
      }
      for (const rel of list) {
        const item = document.createElement('div');
        item.className = 'relation-item';
        const info = document.createElement('div');
        info.className = 'relation-info';
        const t = document.createElement('span');
        t.className = 'relation-title';
        t.textContent = rel.title;
        const m = document.createElement('span');
        m.className = 'relation-meta';
        m.textContent = [rel.venue, rel.publishedAt?.slice(0, 4), rel.citationCount != null ? `被引 ${rel.citationCount}` : '']
          .filter(Boolean)
          .join(' · ');
        info.appendChild(t);
        info.appendChild(m);
        const addBtn = createActionIconBtn('plus', '收入待读', '', () =>
          addOnlinePaperToLibrary(rel, READING_STATUS.TO_READ)
        );
        item.appendChild(info);
        item.appendChild(addBtn);
        relWrap.appendChild(item);
      }
    };
    renderRelGroup('参考文献 (References)', cachedRefs.references || []);
    renderRelGroup('施引论文 (Citations)', cachedRefs.citations || []);
  }
  frag.appendChild(relWrap);

  return frag;
}

function buildReaderOutlineTab(paper) {
  const frag = document.createDocumentFragment();
  if (!paper.arxivId) {
    const box = document.createElement('div');
    box.className = 'empty-state';
    const p = document.createElement('p');
    p.textContent = '该论文暂无 arXiv ID，无法直接抽取 HTML5 图文大纲。';
    box.appendChild(p);
    const row = document.createElement('div');
    row.className = 'card-actions-row';
    row.style.justifyContent = 'center';
    const pdfBtn = document.createElement('button');
    pdfBtn.type = 'button';
    pdfBtn.className = 'btn btn-primary btn-sm';
    pdfBtn.textContent = '切换 PDF 预览';
    pdfBtn.addEventListener('click', () => {
      state.readerTab = 'pdf';
      renderDetailPane();
    });
    row.appendChild(pdfBtn);
    const orig = createLinkPill('打开期刊原文', paper.paperUrl, 'link');
    if (orig) row.appendChild(orig);
    box.appendChild(row);
    frag.appendChild(box);
    return frag;
  }

  const cached = state.htmlCacheById[paper.arxivId];
  if (!cached) {
    maybeFetchArxivHtml(paper);
    const loading = document.createElement('div');
    loading.className = 'empty-state';
    loading.textContent = '正在加载 arXiv HTML5 图文大纲...';
    frag.appendChild(loading);
    return frag;
  }

  if (cached.unavailable) {
    const box = document.createElement('div');
    box.className = 'empty-state';
    const p = document.createElement('p');
    p.textContent = cached.reason || '该论文暂未提供 arXiv HTML5 全文版本。';
    box.appendChild(p);
    const pdfBtn = document.createElement('button');
    pdfBtn.type = 'button';
    pdfBtn.className = 'btn btn-primary btn-sm';
    pdfBtn.textContent = '切换 PDF 预览';
    pdfBtn.addEventListener('click', () => {
      state.readerTab = 'pdf';
      renderDetailPane();
    });
    box.appendChild(pdfBtn);
    frag.appendChild(box);
    return frag;
  }

  if (Array.isArray(cached.sections) && cached.sections.length > 0) {
    const toc = document.createElement('div');
    toc.className = 'outline-toc';
    for (const sec of cached.sections) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'outline-toc-link';
      btn.textContent = sec.title;
      btn.addEventListener('click', () => {
        const el = els.detailPaneContent.querySelector(`[data-sec-id="${CSS.escape(sec.id)}"]`);
        el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      toc.appendChild(btn);
    }
    frag.appendChild(toc);
  }

  if (Array.isArray(cached.figures) && cached.figures.length > 0) {
    const galleryTitle = document.createElement('strong');
    galleryTitle.style.fontSize = '12.5px';
    galleryTitle.textContent = `论文图表 (${cached.figures.length})`;
    frag.appendChild(galleryTitle);

    const gallery = document.createElement('div');
    gallery.className = 'figures-gallery';
    for (const fig of cached.figures) {
      const safeSrc = safeHttpUrl(fig.src);
      if (!safeSrc) continue;
      const card = document.createElement('div');
      card.className = 'figure-card';
      const img = document.createElement('img');
      img.loading = 'lazy';
      img.src = safeSrc;
      img.alt = fig.caption || 'Figure';
      const cap = document.createElement('div');
      cap.className = 'figure-caption';
      cap.textContent = fig.caption || '';
      card.appendChild(img);
      if (fig.caption) card.appendChild(cap);
      card.addEventListener('click', () => openImageLightbox(safeSrc, fig.caption));
      gallery.appendChild(card);
    }
    frag.appendChild(gallery);
  }

  for (const sec of cached.sections || []) {
    const secDiv = document.createElement('div');
    secDiv.className = 'outline-section';
    secDiv.dataset.secId = sec.id;
    const h = document.createElement('h4');
    h.textContent = sec.title;
    secDiv.appendChild(h);
    for (const para of sec.paragraphs || []) {
      const p = document.createElement('p');
      p.textContent = para;
      secDiv.appendChild(p);
    }
    frag.appendChild(secDiv);
  }

  return frag;
}

function buildReaderPdfTab(paper) {
  const frag = document.createDocumentFragment();
  const pdfUrl = safeHttpUrl(paper.openAccessPdfUrl) || safeHttpUrl(paper.pdfUrl);

  if (pdfUrl) {
    const bar = document.createElement('div');
    bar.className = 'pdf-fallback-bar';
    const hint = document.createElement('span');
    hint.textContent = '若浏览器限制内嵌，可点右侧直接在新标签页打开：';
    const links = document.createElement('div');
    links.className = 'card-links-row';
    const pdfPill = createLinkPill('新标签页打开 PDF', pdfUrl, 'pdf');
    if (pdfPill) links.appendChild(pdfPill);
    const origPill = createLinkPill('期刊原文', paper.paperUrl, 'link');
    if (origPill) links.appendChild(origPill);
    bar.appendChild(hint);
    bar.appendChild(links);
    frag.appendChild(bar);

    const frame = document.createElement('iframe');
    frame.className = 'pdf-preview-frame';
    frame.title = 'PDF 预览';
    frame.src = pdfUrl;
    frag.appendChild(frame);
    return frag;
  }

  const box = document.createElement('div');
  box.className = 'empty-state';
  const p = document.createElement('p');
  p.textContent = '该期刊论文暂未提供免费直链 PDF（可能受出版商订阅权限限制）。';
  box.appendChild(p);
  const row = document.createElement('div');
  row.className = 'card-links-row';
  row.style.justifyContent = 'center';
  const origPill = createLinkPill('打开期刊原文 / DOI', paper.paperUrl, 'link');
  if (origPill) row.appendChild(origPill);
  const scholarUrl = `https://scholar.google.com/scholar?q=${encodeURIComponent(paper.title || '')}`;
  const scholarPill = createLinkPill('Google Scholar 检索', scholarUrl, 'link');
  if (scholarPill) row.appendChild(scholarPill);
  box.appendChild(row);
  frag.appendChild(box);
  return frag;
}

function buildPaperDetailsFragment(paper, u, isReaderPane = false) {
  const frag = document.createDocumentFragment();
  const isStored = Boolean(state.papersById[paper.id]);
  const status = normalizeUserReadingStatus(u);

  if (isReaderPane) {
    const toolbar = document.createElement('div');
    toolbar.className = 'reader-toolbar';

    const metaLeft = document.createElement('div');
    metaLeft.className = 'card-meta-row';
    const venueEl = document.createElement('span');
    venueEl.className = 'meta-venue';
    venueEl.textContent = formatVenueWithIssue(paper);
    metaLeft.appendChild(venueEl);

    const dateEl = document.createElement('span');
    dateEl.textContent = formatShortDate(paper.publishedAt || paper.fetchedAt);
    metaLeft.appendChild(dateEl);

    renderSignalBadges(paper, metaLeft, 3);
    toolbar.appendChild(metaLeft);

    const toolbarActions = document.createElement('div');
    toolbarActions.className = 'card-actions-row';

    if (isStored) {
      const seg = document.createElement('div');
      seg.className = 'status-segmented';
      const states = [
        [READING_STATUS.UNREAD, '未读'],
        [READING_STATUS.TO_READ, '待精读'],
        [READING_STATUS.DONE, '已读完'],
      ];
      for (const [val, label] of states) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `status-seg-btn ${status === val ? 'active' : ''}`.trim();
        b.textContent = label;
        b.addEventListener('click', async () => {
          await updateUserState(paper.id, { status: val });
          await sendSwMessage({ type: MSG.UPDATE_BADGE });
          await refreshFromStorage();
        });
        seg.appendChild(b);
      }
      toolbarActions.appendChild(seg);

      toolbarActions.appendChild(
        createActionIconBtn(
          u.starred ? 'star-filled' : 'star',
          u.starred ? '已收藏' : '收藏',
          '',
          async () => {
            await updateUserState(paper.id, { starred: !u.starred });
            await sendSwMessage({ type: MSG.UPDATE_BADGE });
            await refreshFromStorage();
          },
          u.starred ? 'is-starred' : ''
        )
      );
    }

    toolbarActions.appendChild(
      createActionIconBtn('copy', 'MD', '复制 Markdown', async () => {
        try {
          await navigator.clipboard.writeText(formatPaperMarkdown(paper, u, state.settings));
          showToast('已复制论文 Markdown 笔记');
        } catch {
          showToast('复制失败，请检查剪贴板权限', true);
        }
      })
    );
    toolbarActions.appendChild(
      createActionIconBtn('code', 'BibTeX', '复制 BibTeX 引用', async () => {
        try {
          await navigator.clipboard.writeText(formatPaperBibtex(paper));
          showToast('已复制 BibTeX 引用');
        } catch {
          showToast('复制失败，请检查剪贴板权限', true);
        }
      })
    );

    if (isLlmConfigured()) {
      const aiBtn = createActionIconBtn(
        'sparkles',
        state.generatingAiIds.has(paper.id) ? '生成中...' : paper.interviewSummary ? '重生成速读' : 'AI 速读',
        '',
        () => handleInterviewSummaryClick(paper, Boolean(paper.interviewSummary)),
        'is-ai'
      );
      aiBtn.disabled = state.generatingAiIds.has(paper.id);
      toolbarActions.appendChild(aiBtn);
    }

    const closeBtn = createActionIconBtn(
      'close',
      '',
      '关闭阅读栏 (Esc)',
      () => closeReaderPane(),
      'reader-close-btn'
    );
    closeBtn.setAttribute('aria-label', '关闭阅读栏');
    toolbarActions.appendChild(closeBtn);

    toolbar.appendChild(toolbarActions);
    frag.appendChild(toolbar);

    const titleEl = document.createElement('h2');
    titleEl.className = 'reader-title';
    titleEl.textContent = paper.aiTitleZh || paper.title || 'Untitled Paper';
    frag.appendChild(titleEl);

    if (paper.aiTitleZh && paper.title) {
      const enSub = document.createElement('div');
      enSub.className = 'card-subtitle-en';
      enSub.textContent = paper.title;
      frag.appendChild(enSub);
    }

    // 3-tab Progressive Reader Bar
    const tabBar = document.createElement('div');
    tabBar.id = 'readerTabBar';
    tabBar.className = 'reader-tabs';
    const tabs = [
      ['overview', '速览'],
      ['outline', '图文大纲'],
      ['pdf', 'PDF 预览'],
    ];
    for (const [tid, tlabel] of tabs) {
      const tbtn = document.createElement('button');
      tbtn.type = 'button';
      tbtn.className = `reader-tab-btn ${state.readerTab === tid ? 'active' : ''}`.trim();
      tbtn.textContent = tlabel;
      tbtn.addEventListener('click', () => {
        state.readerTab = tid;
        renderDetailPane();
      });
      tabBar.appendChild(tbtn);
    }
    frag.appendChild(tabBar);

    if (state.readerTab === 'outline') {
      frag.appendChild(buildReaderOutlineTab(paper));
    } else if (state.readerTab === 'pdf') {
      frag.appendChild(buildReaderPdfTab(paper));
    } else {
      frag.appendChild(buildReaderOverviewTab(paper, u, isStored));
    }
    return frag;
  }

  // Narrow Side Panel Inline Expanded Details
  frag.appendChild(buildReaderOverviewTab(paper, u, isStored));
  return frag;
}

function renderDetailPane(visiblePapers) {
  if (!els.detailPane || !els.detailPaneContent) return;
  if (!isDesktopThreeCol() || state.readerCollapsed) return;

  let target = findActivePaperRecord(state.selectedPaperId);
  if (!target && Array.isArray(visiblePapers) && visiblePapers.length > 0) {
    target = visiblePapers[0];
  }

  if (!target) {
    state.selectedPaperId = null;
    els.detailPaneContent.innerHTML = '';
    const box = document.createElement('div');
    box.className = 'detail-placeholder';
    const p1 = document.createElement('p');
    p1.textContent = '在左侧选择一篇论文，开始沉浸式阅读与速读分析。';
    const p2 = document.createElement('p');
    p2.className = 'shortcut-hint';
    p2.textContent = '快捷键：j / k 切换 · s 收藏 · e 已读 · o 打开 PDF · / 搜索';
    box.appendChild(p1);
    box.appendChild(p2);
    els.detailPaneContent.appendChild(box);
    return;
  }

  state.selectedPaperId = target.id;
  maybeFetchPaperDetail(target);

  els.detailPaneContent.innerHTML = '';
  const u = state.userStateById[target.id] || {};
  els.detailPaneContent.appendChild(buildPaperDetailsFragment(target, u, true));
}

function renderPaperCard(paper, isSearchResult = false) {
  const u = state.userStateById[paper.id] || {};
  const status = normalizeUserReadingStatus(u);
  const card = document.createElement('article');
  card.className = 'paper-card';
  card.dataset.paperId = paper.id;
  if (status === READING_STATUS.DONE) card.classList.add('is-read');
  if (isDesktopThreeCol() && !state.readerCollapsed && state.selectedPaperId === paper.id) {
    card.classList.add('is-selected');
  }

  card.addEventListener('click', () => {
    openPaperInReader(paper.id);
  });

  // Meta row: Venue (+ Vol/Issue) + Date + Signal badges
  const metaRow = document.createElement('div');
  metaRow.className = 'card-meta-row';

  const venueEl = document.createElement('span');
  venueEl.className = 'meta-venue';
  venueEl.textContent = formatVenueWithIssue(paper);
  metaRow.appendChild(venueEl);

  if (paper.aiActionTag) {
    const actionBadge = document.createElement('span');
    actionBadge.className = `badge-action ${paper.aiActionTag === '值得复现' || paper.aiActionTag === '必读精研' || paper.aiActionTag === '重点跟进' ? 'is-repro' : ''}`.trim();
    actionBadge.textContent = paper.aiActionTag;
    metaRow.appendChild(actionBadge);
  }

  renderSignalBadges(paper, metaRow, 3);

  const dateSpan = document.createElement('span');
  dateSpan.className = 'card-date';
  dateSpan.textContent = formatShortDate(paper.publishedAt || paper.fetchedAt);
  metaRow.appendChild(dateSpan);
  card.appendChild(metaRow);

  // Title: selects paper & opens reader (never jumps out directly!)
  const titleEl = document.createElement('h3');
  titleEl.className = 'card-title';
  titleEl.textContent = paper.aiTitleZh || paper.title || 'Untitled Paper';
  card.appendChild(titleEl);

  if (paper.aiTitleZh && paper.title) {
    const enSub = document.createElement('div');
    enSub.className = 'card-subtitle-en';
    enSub.textContent = paper.title;
    card.appendChild(enSub);
  }

  if (paper.authors?.length || paper.affiliations?.length) {
    const authorLine = document.createElement('div');
    authorLine.className = 'card-subtitle-en';
    const firstAuthor = Array.isArray(paper.authors)
      ? paper.authors.slice(0, 3).join(', ') + (paper.authors.length > 3 ? ' et al.' : '')
      : String(paper.authors || '');
    const firstAff = paper.affiliations?.[0] ? ` · ${paper.affiliations[0]}` : '';
    authorLine.textContent = `${firstAuthor}${firstAff}`;
    card.appendChild(authorLine);
  }

  // 2-line clamped snippet (TLDR / AI one-liner / abstract)
  const snippetText = paper.aiOneLiner || paper.tldr || paper.abstract || extractPaperDigest(paper, state.settings).reasonLine;
  if (snippetText) {
    const snippetEl = document.createElement('div');
    snippetEl.className = 'card-snippet';
    snippetEl.textContent = snippetText;
    card.appendChild(snippetEl);
  }

  // Footer: external links on left, quick actions on right
  const footerRow = document.createElement('div');
  footerRow.className = 'card-footer-row';

  const linksRow = document.createElement('div');
  linksRow.className = 'card-links-row';
  const effectivePdf = paper.openAccessPdfUrl || paper.pdfUrl;
  const pills = [
    paper.paperUrl ? createLinkPill('原文', paper.paperUrl, 'link') : null,
    effectivePdf ? createLinkPill('PDF', effectivePdf, 'pdf') : null,
    paper.codeUrl
      ? createLinkPill(`Code${paper.codeStars ? ` ★${paper.codeStars}` : ''}`, paper.codeUrl, 'code', 'link-pill-code')
      : paper.anonCodeUrl
        ? createLinkPill('匿名代码', paper.anonCodeUrl, 'code')
        : null,
    paper.projectUrl ? createLinkPill('Project', paper.projectUrl, 'link') : null,
  ];
  for (const p of pills) {
    if (p) linksRow.appendChild(p);
  }
  footerRow.appendChild(linksRow);

  const quickRow = document.createElement('div');
  quickRow.className = 'card-quick-actions';

  if (isSearchResult) {
    quickRow.appendChild(
      createActionIconBtn('plus', '收入待读', '', (e) => {
        e.stopPropagation();
        addOnlinePaperToLibrary(paper, READING_STATUS.TO_READ);
      }, 'is-ai')
    );
    quickRow.appendChild(
      createActionIconBtn('plus', '入库', '', (e) => {
        e.stopPropagation();
        addOnlinePaperToLibrary(paper, READING_STATUS.UNREAD);
      })
    );
  } else {
    const isToRead = status === READING_STATUS.TO_READ;
    quickRow.appendChild(
      createActionIconBtn(
        isToRead ? 'bookmark-filled' : 'bookmark',
        '',
        isToRead ? '移出待精读' : '加入待精读',
        async (e) => {
          e.stopPropagation();
          await updateUserState(paper.id, {
            status: isToRead ? READING_STATUS.UNREAD : READING_STATUS.TO_READ,
          });
          await sendSwMessage({ type: MSG.UPDATE_BADGE });
          await refreshFromStorage();
        },
        isToRead ? 'is-starred' : ''
      )
    );

    const isDone = status === READING_STATUS.DONE;
    quickRow.appendChild(
      createActionIconBtn(
        'check',
        '',
        isDone ? '标为未读' : '标为已读完',
        async (e) => {
          e.stopPropagation();
          await updateUserState(paper.id, {
            status: isDone ? READING_STATUS.UNREAD : READING_STATUS.DONE,
          });
          await sendSwMessage({ type: MSG.UPDATE_BADGE });
          await refreshFromStorage();
        }
      )
    );

    quickRow.appendChild(
      createActionIconBtn(
        u.starred ? 'star-filled' : 'star',
        '',
        u.starred ? '取消收藏' : '收藏',
        async (e) => {
          e.stopPropagation();
          await updateUserState(paper.id, { starred: !u.starred });
          await sendSwMessage({ type: MSG.UPDATE_BADGE });
          await refreshFromStorage();
        },
        u.starred ? 'is-starred' : ''
      )
    );

    quickRow.appendChild(
      createActionIconBtn(
        u.hidden ? 'restore' : 'eye-off',
        '',
        u.hidden ? '恢复显示' : '隐藏',
        async (e) => {
          e.stopPropagation();
          await updateUserState(paper.id, { hidden: !u.hidden });
          await sendSwMessage({ type: MSG.UPDATE_BADGE });
          await refreshFromStorage();
        }
      )
    );
  }

  if (!isDesktopThreeCol()) {
    const isExpanded = state.expandedCardIds.has(paper.id);
    quickRow.appendChild(
      createActionIconBtn(
        isExpanded ? 'chevron-up' : 'chevron-down',
        isExpanded ? '收起' : '详情',
        '',
        (e) => {
          e.stopPropagation();
          openPaperInReader(paper.id);
        }
      )
    );
  }

  footerRow.appendChild(quickRow);
  card.appendChild(footerRow);

  if (state.expandedCardIds.has(paper.id) && !isDesktopThreeCol()) {
    maybeFetchPaperDetail(paper);
    const detailsBox = document.createElement('div');
    detailsBox.className = 'card-details';
    detailsBox.appendChild(buildPaperDetailsFragment(paper, u, false));
    card.appendChild(detailsBox);
  }

  return card;
}

function updateFeedHeader(visibleCount) {
  let title = '未读收件箱';
  if (state.activeTab === 'search') {
    title = '全网搜结果';
  } else if (state.activeJournalId) {
    const j = (state.settings?.journals || []).find((x) => x.id === state.activeJournalId);
    title = j ? `${j.name} · 目录` : '期刊目录';
  } else if (state.activeBucket !== 'all') {
    const topics = getEffectiveTopics(state.settings);
    const found = topics.find((t) => t.id === state.activeBucket);
    title = found ? found.name : title;
  } else if (state.activeTab === 'to-read') {
    title = '待精读';
  } else if (state.activeTab === 'starred') {
    title = '我的收藏';
  } else if (state.activeTab === 'all') {
    title = '全部书库';
  }
  els.feedHeaderTitle.textContent = title;
  els.feedHeaderCount.textContent = `${visibleCount} 篇`;
}

function renderTimeGroupedList(papers, isSearchResult = false) {
  const groups = new Map([
    ['today', { label: '今天', items: [] }],
    ['week', { label: '本周', items: [] }],
    ['earlier', { label: '更早', items: [] }],
  ]);

  for (const p of papers) {
    const tb = getTimeBucket(p);
    groups.get(tb.id)?.items.push(p);
  }

  for (const [, grp] of groups) {
    if (grp.items.length === 0) continue;
    const section = document.createElement('section');
    section.className = 'bucket-section';

    const header = document.createElement('div');
    header.className = 'bucket-header';
    const titleGroup = document.createElement('div');
    titleGroup.className = 'bucket-title-group';
    const titleSpan = document.createElement('span');
    titleSpan.textContent = grp.label;
    const countSpan = document.createElement('span');
    countSpan.className = 'bucket-count-badge';
    countSpan.textContent = `${grp.items.length}`;
    titleGroup.appendChild(titleSpan);
    titleGroup.appendChild(countSpan);
    header.appendChild(titleGroup);
    section.appendChild(header);

    const list = document.createElement('div');
    list.className = 'bucket-list';
    for (const paper of grp.items) {
      list.appendChild(renderPaperCard(paper, isSearchResult));
    }
    section.appendChild(list);
    els.paperList.appendChild(section);
  }
}

function renderMainWorkspace() {
  const briefing = selectTopBriefingPapers(
    state.papersById,
    state.userStateById,
    state.settings,
    { unreadOnly: !state.showReadInInbox }
  );

  updateCountsAndVenues(briefing);
  renderJournalNavList();
  renderBucketPills(briefing);

  els.starredActionBar.classList.toggle('hidden', state.activeTab !== 'starred');
  els.showReadToggleBtn.classList.toggle('hidden', state.activeTab !== 'inbox' || Boolean(state.activeJournalId));
  els.showReadToggleBtn.classList.toggle('is-active', state.showReadInInbox);
  els.clearSearchTabBtn.classList.toggle('hidden', state.activeTab !== 'search');
  els.expandedWindowBanner.classList.add('hidden');
  els.paperList.innerHTML = '';
  els.expandMoreContainer.classList.add('hidden');

  let visiblePapers = [];

  if (state.activeTab === 'search') {
    visiblePapers = sortPapersByPriority(
      state.onlineSearchResults.filter((p) =>
        paperMatchesCommonFilters(p, state.userStateById[p.id])
      )
    );
    const frag = document.createDocumentFragment();
    for (const paper of visiblePapers) {
      frag.appendChild(renderPaperCard(paper, true));
    }
    els.paperList.appendChild(frag);
  } else if (state.activeJournalId) {
    const j = (state.settings?.journals || []).find((x) => x.id === state.activeJournalId);
    const candidates = j
      ? Object.values(state.papersById || {}).filter((p) => {
          const u = state.userStateById[p.id] || {};
          if (u.hidden && !state.includeLowScore) return false;
          return isSubscribedJournalPaper(p, { journals: [j] });
        })
      : [];
    visiblePapers = sortPapersByPriority(
      candidates.filter((p) => paperMatchesCommonFilters(p, state.userStateById[p.id]))
    );
    const frag = document.createDocumentFragment();
    for (const paper of visiblePapers) {
      frag.appendChild(renderPaperCard(paper));
    }
    els.paperList.appendChild(frag);
  } else if (
    state.activeTab === 'inbox' &&
    state.activeBucket === 'all' &&
    !hasActiveDrawerFilters()
  ) {
    const baseList = state.showAllInbox ? briefing.allInboxPapers : briefing.topPapers;
    visiblePapers = sortPapersByPriority(baseList);

    if (briefing.usedExpandedWindow && visiblePapers.length > 0) {
      els.expandedWindowBanner.classList.remove('hidden');
    }

    renderTimeGroupedList(visiblePapers);

    if (briefing.overflowCount > 0) {
      els.expandMoreContainer.classList.remove('hidden');
      els.expandMoreBtn.textContent = state.showAllInbox
        ? `收起，仅看 Top ${briefing.topPapers.length} 简报`
        : `展开其余 ${briefing.overflowCount} 篇精选`;
    }
  } else {
    let candidates = [];
    if (state.activeTab === 'inbox') {
      candidates =
        state.activeBucket === 'all'
          ? briefing.allInboxPapers
          : briefing.allInboxByBucket[state.activeBucket] || [];
    } else {
      for (const paper of Object.values(state.papersById || {})) {
        const u = state.userStateById[paper.id] || {};
        const status = normalizeUserReadingStatus(u);
        if (state.activeTab === 'to-read') {
          if (status !== READING_STATUS.TO_READ || u.hidden) continue;
        } else if (state.activeTab === 'starred') {
          if (!u.starred || u.hidden) continue;
        } else if (state.activeTab === 'all') {
          if (!state.includeLowScore && u.hidden) continue;
        }
        if (state.activeBucket !== 'all') {
          const bid = classifyPaperBucket(paper, state.settings);
          if (bid !== state.activeBucket) continue;
        }
        candidates.push(paper);
      }
    }

    visiblePapers = sortPapersByPriority(
      candidates.filter((p) => paperMatchesCommonFilters(p, state.userStateById[p.id]))
    );

    const frag = document.createDocumentFragment();
    for (const paper of visiblePapers) {
      frag.appendChild(renderPaperCard(paper));
    }
    els.paperList.appendChild(frag);
  }

  state.lastVisibleCount = visiblePapers.length;
  state.visiblePaperIds = visiblePapers.map((p) => p.id);
  updateFeedHeader(visiblePapers.length);

  if (visiblePapers.length === 0) {
    const totalCount = Object.keys(state.papersById || {}).length;
    if (state.activeTab === 'search') {
      els.emptyStateText.textContent = '全网检索未返回结果，请尝试更换英文关键词。';
    } else if (totalCount === 0) {
      els.emptyStateText.textContent = '当前视图暂无论文。点击刷新按钮拉取最新期刊与 arXiv 论文。';
    } else if (state.activeTab === 'to-read') {
      els.emptyStateText.textContent = '「待精读」清单为空。在卡片上点击书签图标即可加入。';
    } else if (state.activeTab === 'starred') {
      els.emptyStateText.textContent = '暂无已收藏论文。点击卡片上的星标即可加入收藏。';
    } else if (hasActiveDrawerFilters()) {
      els.emptyStateText.textContent = '当前筛选条件下无匹配论文，可点击「全网搜」从 arXiv 与 OpenAlex 检索。';
    } else if (state.activeTab === 'inbox') {
      els.emptyStateText.textContent = '未读收件箱已清零！可点击「显示已读」或切换至「全部书库」回顾。';
    } else {
      els.emptyStateText.textContent = '当前分桶暂无论文，可切换至「全部书库」或其它分桶查看。';
    }
    els.emptyState.classList.remove('hidden');
  } else {
    els.emptyState.classList.add('hidden');
  }

  renderDetailPane(visiblePapers);
}

async function handleInterviewSummaryClick(paper, forceRegenerate = false) {
  if (!forceRegenerate && paper.interviewSummary) {
    return;
  }
  const llm = state.settings?.llm || {};
  if (!isLlmConfigured()) {
    return;
  }

  state.generatingAiIds.add(paper.id);
  state.expandedCardIds.add(paper.id);
  renderMainWorkspace();

  try {
    const cachedHtml = paper.arxivId ? state.htmlCacheById[paper.arxivId] : null;
    const extraContext =
      cachedHtml && !cachedHtml.unavailable
        ? [cachedHtml.introExcerpt, cachedHtml.conclusionExcerpt].filter(Boolean).join('\n\n')
        : '';

    const summary = await generateInterviewSummary(
      paper,
      llm,
      undefined,
      globalThis.fetch,
      state.settings?.readingMode || 'job-engineering',
      extraContext
    );
    await updatePaperAiFields(paper.id, { interviewSummary: summary });
    await refreshFromStorage();
    showToast('已生成 4 点 AI 速读卡');
  } catch (err) {
    showToast(buildLlmErrorMessage(err, llm.baseUrl, err?.status), true);
  } finally {
    state.generatingAiIds.delete(paper.id);
    renderMainWorkspace();
  }
}

async function handleBatchRerank() {
  if (state.batchAbortController) return;

  const llm = state.settings?.llm || {};
  if (!isLlmConfigured()) {
    return;
  }

  const briefing = selectTopBriefingPapers(
    state.papersById,
    state.userStateById,
    state.settings,
    { unreadOnly: !state.showReadInInbox }
  );

  let candidates = [];
  if (state.activeTab === 'inbox' && !state.activeJournalId) {
    candidates =
      state.activeBucket === 'all'
        ? briefing.topPapers
        : briefing.allInboxByBucket[state.activeBucket] || [];
  } else {
    candidates = state.visiblePaperIds
      .map((id) => state.papersById[id])
      .filter(Boolean);
  }
  candidates = candidates.filter((p) => paperMatchesCommonFilters(p, state.userStateById[p.id]));

  if (candidates.length === 0) {
    showToast('当前列表没有可生成简报的论文。');
    return;
  }

  const limit = Math.max(1, Number(llm.batchLimit) || 20);
  const total = Math.min(limit, candidates.length);
  const controller = new AbortController();
  state.batchAbortController = controller;

  els.batchAiBtn.disabled = true;
  els.aiProgressBanner.classList.remove('hidden');
  els.aiProgressText.textContent = `AI 简报生成中 0/${total}`;

  let completed = 0;
  try {
    const res = await batchRerankPapers(candidates, state.settings, {
      signal: controller.signal,
      onItemDone: async ({ paperId, aiScore, aiReason, aiTitleZh, aiOneLiner, aiActionTag }) => {
        completed += 1;
        els.aiProgressText.textContent = `AI 简报生成中 ${completed}/${total}`;
        await updatePaperAiFields(paperId, {
          aiScore,
          aiReason,
          aiTitleZh,
          aiOneLiner,
          aiActionTag,
        });
      },
    });
    await refreshFromStorage();
    if (res.cancelled) {
      showToast(`已取消 AI 简报（已保存 ${res.completed}/${res.total} 篇）`);
    } else {
      showToast(`AI 中文简报完成，共更新 ${res.completed} 篇论文`);
    }
  } catch (err) {
    showToast(buildLlmErrorMessage(err, llm.baseUrl, err?.status), true);
  } finally {
    state.batchAbortController = null;
    els.batchAiBtn.disabled = false;
    els.aiProgressBanner.classList.add('hidden');
  }
}

function handleExportStarredMarkdown() {
  const md = exportStarredMarkdown(state.papersById, state.userStateById, state.settings);
  if (!md || !md.trim()) {
    showToast('暂无已收藏论文可导出。');
    return;
  }
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const today = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `paper-radar-starred-${today}.md`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast('已导出收藏论文 Markdown');
}

function splitCsv(text) {
  return String(text || '')
    .split(/[,，\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function renderDomainPacksList() {
  els.domainPacksList.innerHTML = '';
  for (const pack of DOMAIN_PACKS || []) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `pack-btn ${state.settings.activePackId === pack.id ? 'active' : ''}`.trim();
    btn.textContent = pack.name;
    btn.title = pack.description || '';
    btn.addEventListener('click', async () => {
      state.settings = await applyDomainPack(pack.id, state.settings);
      await rescoreAllCachedPapers(state.settings);
      await sendSwMessage({ type: MSG.UPDATE_ALARM });
      await sendSwMessage({ type: MSG.UPDATE_BADGE });
      await refreshFromStorage();
      populateSettingsForm();
      showToast(`已切换至「${pack.name}」预设包并重算评分`);
    });
    els.domainPacksList.appendChild(btn);
  }
}

function renderSubscribedJournalsList() {
  els.subscribedJournalsList.innerHTML = '';
  if (state.draftJournals.length === 0) {
    const hint = document.createElement('p');
    hint.className = 'field-hint';
    hint.textContent = '暂未订阅任何期刊。可在上方搜索添加任意学术期刊。';
    els.subscribedJournalsList.appendChild(hint);
    return;
  }

  for (let i = 0; i < state.draftJournals.length; i += 1) {
    const j = state.draftJournals[i];
    const row = document.createElement('div');
    row.className = 'source-item';

    const label = document.createElement('label');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = j.enabled !== false;
    cb.addEventListener('change', () => {
      j.enabled = cb.checked;
    });
    const nameSpan = document.createElement('span');
    nameSpan.textContent = j.name || j.id;
    label.appendChild(cb);
    label.appendChild(nameSpan);

    const rightWrap = document.createElement('div');
    rightWrap.style.display = 'flex';
    rightWrap.style.alignItems = 'center';
    rightWrap.style.gap = '6px';

    if (j.issn) {
      const issnTag = document.createElement('span');
      issnTag.className = 'source-tag';
      issnTag.textContent = j.issn;
      rightWrap.appendChild(issnTag);
    }

    const st = state.syncMeta?.sourceStatus?.[j.id];
    if (st) {
      const stBadge = document.createElement('span');
      if (st.ok) {
        const durText = st.durationMs != null ? ` · ${(st.durationMs / 1000).toFixed(1)}s` : '';
        stBadge.className = 'journal-status-badge';
        stBadge.textContent = `${st.count ?? 0} 篇 · ${st.transport || 'ok'}${durText}`;
      } else {
        stBadge.className = 'journal-status-badge journal-status-err';
        stBadge.textContent = `异常: ${st.error || '失败'}`;
        stBadge.title = st.error || '';
      }
      rightWrap.appendChild(stBadge);
    }

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-ghost btn-xs';
    delBtn.textContent = '移除';
    delBtn.addEventListener('click', () => {
      state.draftJournals.splice(i, 1);
      renderSubscribedJournalsList();
    });
    rightWrap.appendChild(delBtn);

    row.appendChild(label);
    row.appendChild(rightWrap);
    els.subscribedJournalsList.appendChild(row);
  }
}

function renderTopicsEditorList() {
  els.topicsEditorList.innerHTML = '';
  if (state.draftTopics.length === 0) {
    const hint = document.createElement('p');
    hint.className = 'field-hint';
    hint.textContent = '当前为空白专题模式（所有订阅期刊论文均按基础分进入必看）。点击下方按钮可新增专题分桶。';
    els.topicsEditorList.appendChild(hint);
    return;
  }

  for (let i = 0; i < state.draftTopics.length; i += 1) {
    const t = state.draftTopics[i];
    const box = document.createElement('div');
    box.className = 'topic-editor-item';

    const head = document.createElement('div');
    head.className = 'topic-editor-head';
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.value = t.name || '';
    nameInput.placeholder = '专题名称（即左侧分桶名）';
    nameInput.addEventListener('input', () => {
      t.name = nameInput.value;
      t.shortName = nameInput.value.slice(0, 8) || t.shortName;
    });
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-ghost btn-xs';
    delBtn.textContent = '删除';
    delBtn.addEventListener('click', () => {
      state.draftTopics.splice(i, 1);
      renderTopicsEditorList();
    });
    head.appendChild(nameInput);
    head.appendChild(delBtn);
    box.appendChild(head);

    const anchorsGroup = document.createElement('div');
    anchorsGroup.className = 'form-group';
    const anchorsLabel = document.createElement('label');
    anchorsLabel.textContent = '核心锚点词（英文逗号分隔）';
    const anchorsArea = document.createElement('textarea');
    anchorsArea.rows = 2;
    anchorsArea.value = (t.anchors || []).join(', ');
    anchorsArea.addEventListener('input', () => {
      t.anchors = splitCsv(anchorsArea.value);
    });
    anchorsGroup.appendChild(anchorsLabel);
    anchorsGroup.appendChild(anchorsArea);
    box.appendChild(anchorsGroup);

    const methodsGroup = document.createElement('div');
    methodsGroup.className = 'form-group';
    const methodsLabel = document.createElement('label');
    methodsLabel.textContent = '方法 / 基准加分词（英文逗号分隔）';
    const methodsArea = document.createElement('textarea');
    methodsArea.rows = 1;
    methodsArea.value = (t.methods || []).join(', ');
    methodsArea.addEventListener('input', () => {
      t.methods = splitCsv(methodsArea.value);
    });
    methodsGroup.appendChild(methodsLabel);
    methodsGroup.appendChild(methodsArea);
    box.appendChild(methodsGroup);

    els.topicsEditorList.appendChild(box);
  }
}

function populateSettingsForm() {
  const s = state.settings || DEFAULT_SETTINGS;

  renderDomainPacksList();

  state.draftJournals = structuredClone(Array.isArray(s.journals) ? s.journals : []);
  renderSubscribedJournalsList();
  els.journalSearchResults.classList.add('hidden');
  els.journalSearchResults.innerHTML = '';

  const activeCats = new Set(Array.isArray(s.arxivCategories) ? s.arxivCategories : []);
  const presetCodes = new Set((ARXIV_CATEGORIES || []).map((c) => c.code));
  els.arxivCategoriesList.innerHTML = '';
  for (const cat of ARXIV_CATEGORIES || []) {
    const label = document.createElement('label');
    label.className = 'arxiv-chip';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.dataset.arxivCode = cat.code;
    cb.checked = activeCats.has(cat.code);
    const span = document.createElement('span');
    span.textContent = `${cat.code} ${cat.name}`;
    span.title = `${cat.code} ${cat.name}`;
    label.appendChild(cb);
    label.appendChild(span);
    els.arxivCategoriesList.appendChild(label);
  }

  const extraCats = Array.from(activeCats).filter((c) => !presetCodes.has(c));
  els.customArxivInput.value = extraCats.join(', ');
  els.enableHfDailyCheckbox.checked = Boolean(s.enableHfDaily);
  els.customRssInput.value = (s.customRssUrls || []).join('\n');

  state.draftTopics = structuredClone(getEffectiveTopics(s));
  renderTopicsEditorList();
  els.negativeKeywordsInput.value = (s.negativeKeywords || []).join(', ');
  els.labWhitelistInput.value = (s.labWhitelist || []).join(', ');

  els.readingModeSelect.value = s.readingMode || 'job-engineering';
  els.refreshHoursSelect.value = String(s.refreshHours ?? 6);
  els.themeSelect.value = s.theme || 'system';
  els.inboxThresholdInput.value = String(s.inboxScoreThreshold ?? 4);
  els.topPerBucketInput.value = String(s.topPerBucket ?? 2);
  els.topBriefLimitInput.value = String(s.topBriefLimit ?? 10);
  els.openAlexKeyInput.value = s.openAlexApiKey || '';

  const llm = s.llm || DEFAULT_SETTINGS.llm;
  els.llmEnabledCheckbox.checked = Boolean(llm.enabled);
  els.llmBaseUrlInput.value = llm.baseUrl || '';
  els.llmApiKeyInput.value = llm.apiKey || '';
  els.llmModelInput.value = llm.model || '';
  els.llmBatchLimitInput.value = String(llm.batchLimit ?? 20);
  els.llmTestStatus.textContent = '';
  els.llmTestStatus.className = 'llm-test-status';
}

function collectSettingsFromForm() {
  const checkedArxiv = Array.from(
    els.arxivCategoriesList.querySelectorAll('input[type="checkbox"]:checked')
  ).map((cb) => cb.dataset.arxivCode);
  const extraArxiv = splitCsv(els.customArxivInput.value);
  const arxivCategories = Array.from(new Set([...checkedArxiv, ...extraArxiv]));

  const customRssUrls = els.customRssInput.value
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);

  const batchLimitRaw = Number(els.llmBatchLimitInput.value);
  const batchLimit = Number.isFinite(batchLimitRaw)
    ? Math.max(1, Math.min(50, Math.floor(batchLimitRaw)))
    : 20;

  return {
    onboardingCompleted: true,
    readingMode: els.readingModeSelect.value || 'job-engineering',
    refreshHours: Number(els.refreshHoursSelect.value) || 0,
    theme: els.themeSelect.value || 'system',
    inboxScoreThreshold: Math.max(1, Number(els.inboxThresholdInput.value) || 4),
    topPerBucket: Math.max(1, Math.min(10, Number(els.topPerBucketInput.value) || 2)),
    topBriefLimit: Math.max(1, Math.min(30, Number(els.topBriefLimitInput.value) || 10)),
    openAlexApiKey: els.openAlexKeyInput.value.trim(),
    journals: structuredClone(state.draftJournals),
    arxivCategories,
    enableHfDaily: els.enableHfDailyCheckbox.checked,
    customRssUrls,
    topics: structuredClone(state.draftTopics),
    negativeKeywords: splitCsv(els.negativeKeywordsInput.value),
    labWhitelist: splitCsv(els.labWhitelistInput.value),
    llm: {
      enabled: els.llmEnabledCheckbox.checked,
      baseUrl: normalizeBaseUrl(els.llmBaseUrlInput.value),
      apiKey: els.llmApiKeyInput.value.trim(),
      model: els.llmModelInput.value.trim(),
      batchLimit,
    },
  };
}

async function handleSaveSettings() {
  const patch = collectSettingsFromForm();
  state.settings = await saveSettings(patch);
  applyTheme(state.settings.theme);
  await rescoreAllCachedPapers(state.settings);
  await sendSwMessage({ type: MSG.UPDATE_ALARM });
  await sendSwMessage({ type: MSG.UPDATE_BADGE });
  await refreshFromStorage();
  showToast('设置已保存并重算本地评分');
}

function handleSaveAndTestLlm() {
  const rawUrl = els.llmBaseUrlInput.value.trim();
  const normUrl = normalizeBaseUrl(rawUrl);

  let originPattern = null;
  try {
    originPattern = new URL(normUrl).origin + '/*';
  } catch {
    els.llmTestStatus.textContent = 'Base URL 格式无效，请输入完整 http(s):// 地址。';
    els.llmTestStatus.className = 'llm-test-status err';
    return;
  }

  // Must be called synchronously inside the click handler before any await
  const permPromise =
    typeof chrome !== 'undefined' && chrome.permissions?.request
      ? chrome.permissions.request({ origins: [originPattern] })
      : Promise.resolve(true);

  els.saveAndTestLlmBtn.disabled = true;
  els.llmTestStatus.textContent = '正在请求域名权限并测试连接...';
  els.llmTestStatus.className = 'llm-test-status';

  permPromise
    .then(async (granted) => {
      if (!granted) {
        throw new Error(`未授予 ${originPattern} 的网络访问权限，无法请求该 LLM 接口。`);
      }
      const patch = collectSettingsFromForm();
      state.settings = await saveSettings(patch);
      applyTheme(state.settings.theme);
      await sendSwMessage({ type: MSG.UPDATE_ALARM });
      await sendSwMessage({ type: MSG.UPDATE_BADGE });
      const res = await testLlmConnection(state.settings.llm);
      els.llmTestStatus.textContent = `连接成功！模型: ${res.model}`;
      els.llmTestStatus.className = 'llm-test-status ok';
      renderMainWorkspace();
      showToast('LLM 配置已保存并测试通过');
    })
    .catch((err) => {
      const msg = buildLlmErrorMessage(err, normUrl, err?.status);
      els.llmTestStatus.textContent = msg;
      els.llmTestStatus.className = 'llm-test-status err';
    })
    .finally(() => {
      els.saveAndTestLlmBtn.disabled = false;
    });
}

function setSettingsVisible(visible) {
  els.settingsView.classList.toggle('hidden', !visible);
  els.radarView.classList.toggle('hidden', visible);
  syncDesktopLayout();
}

function renderOnboardingModal() {
  const shouldShow =
    state.settings &&
    state.settings.onboardingCompleted === false &&
    Object.keys(state.papersById || {}).length === 0;

  if (!shouldShow) {
    els.onboardingOverlay.classList.add('hidden');
    return;
  }

  els.onboardingPacksList.innerHTML = '';
  for (const pack of DOMAIN_PACKS || []) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'onboarding-pack-btn';

    const title = document.createElement('span');
    title.className = 'onboarding-pack-title';
    title.textContent = pack.name;

    const desc = document.createElement('span');
    desc.className = 'onboarding-pack-desc';
    desc.textContent = pack.description || '';

    btn.appendChild(title);
    btn.appendChild(desc);

    btn.addEventListener('click', async () => {
      state.settings = await applyDomainPack(pack.id, state.settings);
      els.onboardingOverlay.classList.add('hidden');
      applyTheme(state.settings.theme);
      await rescoreAllCachedPapers(state.settings);
      await sendSwMessage({ type: MSG.UPDATE_ALARM });
      await sendSwMessage({ type: MSG.UPDATE_BADGE });

      if (pack.id === 'blank') {
        populateSettingsForm();
        setSettingsVisible(true);
        showToast('已进入空白自定义模式，请搜索订阅期刊或添加专题');
      } else {
        renderMainWorkspace();
        showToast(`已套用「${pack.name}」，正在同步最新论文...`);
        await sendSwMessage({ type: MSG.SYNC_NOW });
        await refreshFromStorage();
      }
    });

    els.onboardingPacksList.appendChild(btn);
  }

  els.onboardingOverlay.classList.remove('hidden');
}

async function refreshFromStorage({ deferIfNoteFocused = false } = {}) {
  const data = await loadAllData();
  state.papersById = data.papersById || {};
  state.userStateById = data.userStateById || {};
  state.settings = data.settings || structuredClone(DEFAULT_SETTINGS);
  state.syncMeta = data.syncMeta || {};
  applyTheme(state.settings.theme);
  renderSyncStatus();
  renderOnboardingModal();

  const active = document.activeElement;
  const isNoteFocused =
    active &&
    (active.classList?.contains('note-input') || active.classList?.contains('note-textarea'));

  if (deferIfNoteFocused && isNoteFocused) {
    state.pendingRenderAfterNoteBlur = true;
    return;
  }
  renderMainWorkspace();
}

function bindEvents() {
  const openFullTab = () => {
    if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
      chrome.tabs.create({ url: chrome.runtime.getURL('src/ui/sidepanel.html?view=tab') });
    }
  };
  els.openTabBtn.addEventListener('click', openFullTab);
  els.openWorkbenchBannerBtn.addEventListener('click', openFullTab);

  els.syncNowBtn.addEventListener('click', async () => {
    els.syncNowBtn.disabled = true;
    els.syncNowBtn.classList.add('is-spinning');
    const res = await sendSwMessage({ type: MSG.SYNC_NOW });
    if (res && res.ok === false && res.error) {
      showToast(`同步失败：${res.error}`, true);
    } else if (res && res.status === 'error' && res.lastError) {
      showToast(`同步异常：${res.lastError}`, true);
    }
    await refreshFromStorage({ deferIfNoteFocused: true });
  });

  els.batchAiBtn.addEventListener('click', handleBatchRerank);
  els.cancelBatchAiBtn.addEventListener('click', () => {
    state.batchAbortController?.abort();
  });

  els.themeToggleBtn.addEventListener('click', async () => {
    const current = resolveEffectiveTheme(state.settings?.theme || 'system');
    const nextTheme = current === 'dark' ? 'light' : 'dark';
    state.settings = await saveSettings({ theme: nextTheme });
    applyTheme(nextTheme);
  });

  els.exportMdBtn.addEventListener('click', handleExportStarredMarkdown);

  els.toggleSettingsBtn.addEventListener('click', () => {
    if (!isSettingsOpen()) {
      populateSettingsForm();
      setSettingsVisible(true);
    } else {
      setSettingsVisible(false);
    }
  });

  els.closeSettingsBtn.addEventListener('click', () => {
    setSettingsVisible(false);
  });

  els.saveSettingsBtn.addEventListener('click', handleSaveSettings);
  els.saveAndTestLlmBtn.addEventListener('click', handleSaveAndTestLlm);

  els.clearApiKeyBtn.addEventListener('click', async () => {
    els.llmApiKeyInput.value = '';
    const patch = collectSettingsFromForm();
    patch.llm.apiKey = '';
    state.settings = await saveSettings(patch);
    await sendSwMessage({ type: MSG.UPDATE_ALARM });
    await sendSwMessage({ type: MSG.UPDATE_BADGE });
    renderMainWorkspace();
    showToast('已清除本地保存的 API Key');
  });

  els.exportConfigBtn.addEventListener('click', () => {
    const shareable = buildShareableConfig(state.settings);
    const blob = new Blob([JSON.stringify(shareable, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const today = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `paper-radar-config-${today}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('已导出脱敏配置 JSON（不含任何 API Key）');
  });

  els.importConfigBtn.addEventListener('click', () => {
    els.importConfigFile.value = '';
    els.importConfigFile.click();
  });

  els.importConfigFile.addEventListener('change', async () => {
    const file = els.importConfigFile.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const patch = parseImportedConfig(text);
      state.settings = await saveSettings(patch);
      await rescoreAllCachedPapers(state.settings);
      await sendSwMessage({ type: MSG.UPDATE_ALARM });
      await sendSwMessage({ type: MSG.UPDATE_BADGE });
      await refreshFromStorage();
      populateSettingsForm();
      showToast('已成功导入配置并重算评分');
    } catch (err) {
      showToast(`导入配置失败：${err?.message || 'JSON 格式无效'}`, true);
    }
  });

  async function handleJournalSearch() {
    const query = els.journalSearchInput.value.trim();
    if (!query) {
      showToast('请输入期刊名或 ISSN');
      return;
    }
    els.journalSearchBtn.disabled = true;
    els.journalSearchBtn.textContent = '搜索中...';
    try {
      const res = await sendSwMessage({
        type: MSG.SEARCH_JOURNALS || 'SEARCH_JOURNALS',
        query,
      });
      els.journalSearchResults.innerHTML = '';
      els.journalSearchResults.classList.remove('hidden');

      if (!res || res.ok === false) {
        const p = document.createElement('p');
        p.className = 'field-hint';
        p.textContent = `搜索失败：${res?.error || '后台未响应'}`;
        els.journalSearchResults.appendChild(p);
        return;
      }

      const items = Array.isArray(res.results) ? res.results : [];
      if (items.length === 0) {
        const p = document.createElement('p');
        p.className = 'field-hint';
        p.textContent = '未找到匹配的期刊，请尝试英文全称或 ISSN。';
        els.journalSearchResults.appendChild(p);
        return;
      }

      for (const item of items) {
        const row = document.createElement('div');
        row.className = 'journal-result-item';

        const info = document.createElement('div');
        info.className = 'journal-result-info';
        const nameEl = document.createElement('span');
        nameEl.className = 'journal-result-name';
        nameEl.textContent = item.name;
        const metaEl = document.createElement('span');
        metaEl.className = 'journal-result-meta';
        metaEl.textContent = [item.issn ? `ISSN: ${item.issn}` : '', item.publisher || '']
          .filter(Boolean)
          .join(' · ');
        info.appendChild(nameEl);
        if (metaEl.textContent) info.appendChild(metaEl);

        const addBtn = document.createElement('button');
        addBtn.type = 'button';
        addBtn.className = 'btn btn-primary btn-xs';
        const exists = state.draftJournals.some(
          (j) =>
            (item.issn && j.issn === item.issn) ||
            (item.openAlexId && j.openAlexId === item.openAlexId) ||
            j.name.toLowerCase() === item.name.toLowerCase()
        );
        addBtn.disabled = exists;
        addBtn.textContent = exists ? '已添加' : '+ 添加';
        addBtn.addEventListener('click', () => {
          state.draftJournals.push({
            id: item.id || `journal-${Date.now()}`,
            name: item.name,
            issn: item.issn || '',
            openAlexId: item.openAlexId || '',
            enabled: true,
          });
          addBtn.disabled = true;
          addBtn.textContent = '已添加';
          renderSubscribedJournalsList();
        });

        row.appendChild(info);
        row.appendChild(addBtn);
        els.journalSearchResults.appendChild(row);
      }
    } finally {
      els.journalSearchBtn.disabled = false;
      els.journalSearchBtn.textContent = '搜索期刊';
    }
  }

  els.journalSearchBtn.addEventListener('click', handleJournalSearch);
  els.journalSearchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleJournalSearch();
    }
  });

  els.addTopicBtn.addEventListener('click', () => {
    state.draftTopics.push({
      id: `topic-${Date.now()}`,
      name: '新专题',
      shortName: '新专题',
      anchors: [],
      methods: [],
    });
    renderTopicsEditorList();
  });

  els.syncErrorsToggle.addEventListener('click', () => {
    state.syncErrorsOpen = !state.syncErrorsOpen;
    els.syncErrorsPanel.classList.toggle('hidden', !state.syncErrorsOpen);
  });

  els.filterToggleBtn.addEventListener('click', () => {
    const willOpen = els.filterDrawer.classList.contains('hidden');
    els.filterDrawer.classList.toggle('hidden', !willOpen);
    els.filterToggleBtn.classList.toggle('is-active', willOpen);
    els.filterToggleBtn.setAttribute('aria-expanded', String(willOpen));
  });

  els.showReadToggleBtn.addEventListener('click', () => {
    state.showReadInInbox = !state.showReadInInbox;
    renderMainWorkspace();
  });

  els.clearSearchTabBtn.addEventListener('click', () => {
    state.onlineSearchResults = [];
    if (state.activeTab === 'search') {
      state.activeTab = 'inbox';
      document.querySelectorAll('.tab-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.tab === 'inbox');
      });
    }
    renderMainWorkspace();
  });

  els.expandMoreBtn.addEventListener('click', () => {
    if (state.activeBucket === 'all') {
      state.showAllInbox = !state.showAllInbox;
      renderMainWorkspace();
    }
  });

  async function handleOnlineSearch() {
    const query = els.searchInput.value.trim();
    if (!query) {
      showToast('请输入搜索关键词后再全网搜');
      els.searchInput.focus();
      return;
    }
    els.onlineSearchBtn.disabled = true;
    els.onlineSearchBtn.textContent = '搜索中...';
    try {
      const res = await sendSwMessage({
        type: MSG.SEARCH_ONLINE || 'SEARCH_ONLINE',
        query,
      });
      if (!res || res.ok === false) {
        showToast(`全网搜失败：${res?.error || '后台未响应'}`, true);
        return;
      }

      state.onlineSearchResults = Array.isArray(res.papers) ? res.papers : [];
      state.activeTab = 'search';
      state.activeJournalId = null;
      state.activeBucket = 'all';
      state.searchQuery = '';
      els.searchInput.value = '';
      document.querySelectorAll('.tab-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.tab === 'search');
      });
      setSettingsVisible(false);
      renderMainWorkspace();

      const errHint = Array.isArray(res.errors) && res.errors.length > 0 ? '（部分源受限）' : '';
      showToast(`全网搜到 ${res.count ?? state.onlineSearchResults.length} 篇（未写入书库，可按需收入待读）${errHint}`);
    } finally {
      els.onlineSearchBtn.disabled = false;
      els.onlineSearchBtn.textContent = '全网搜';
    }
  }

  els.onlineSearchBtn.addEventListener('click', handleOnlineSearch);

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.activeTab = btn.dataset.tab || 'inbox';
      state.activeJournalId = null;
      state.showAllInbox = false;
      if (isSettingsOpen()) setSettingsVisible(false);
      renderMainWorkspace();
    });
  });

  els.venueFilter.addEventListener('change', () => {
    state.activeVenue = els.venueFilter.value || 'all';
    renderMainWorkspace();
  });

  els.hasCodeFilter.addEventListener('change', () => {
    state.hasCodeOnly = els.hasCodeFilter.checked;
    renderMainWorkspace();
  });

  els.includeLowScoreFilter.addEventListener('change', () => {
    state.includeLowScore = els.includeLowScoreFilter.checked;
    renderMainWorkspace();
  });

  els.sortSelect.addEventListener('change', () => {
    state.sortBy = els.sortSelect.value || 'score';
    renderMainWorkspace();
  });

  els.markAllReadBtn.addEventListener('click', async () => {
    if (!state.visiblePaperIds.length) {
      showToast('当前列表没有可标记的论文');
      return;
    }
    const storedIds = state.visiblePaperIds.filter((id) => Boolean(state.papersById[id]));
    if (!storedIds.length) {
      showToast('当前为临时检索结果，请先收入书库后再标记已读');
      return;
    }
    const { markedCount } = await markPapersRead(storedIds);
    await sendSwMessage({ type: MSG.UPDATE_BADGE });
    await refreshFromStorage();
    showToast(`已将 ${markedCount} 篇论文标为已读`);
  });

  els.lightboxCloseBtn.addEventListener('click', closeImageLightbox);
  els.imageLightbox.addEventListener('click', (e) => {
    if (e.target === els.imageLightbox) closeImageLightbox();
  });

  document.addEventListener('keydown', async (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    if (!els.imageLightbox.classList.contains('hidden')) {
      if (e.key === 'Escape') closeImageLightbox();
      return;
    }

    const active = document.activeElement;
    const tag = active?.tagName;
    const isEditingInput =
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      Boolean(active?.isContentEditable);

    if (e.key === 'Escape') {
      if (isEditingInput) {
        active.blur();
        return;
      }
      if (isSettingsOpen()) {
        setSettingsVisible(false);
        return;
      }
      if (isDesktopThreeCol() && !state.readerCollapsed) {
        closeReaderPane();
        return;
      }
      if (!els.filterDrawer.classList.contains('hidden')) {
        els.filterDrawer.classList.add('hidden');
        els.filterToggleBtn.classList.remove('is-active');
        els.filterToggleBtn.setAttribute('aria-expanded', 'false');
      }
      return;
    }

    if (isEditingInput) return;
    if (!els.onboardingOverlay.classList.contains('hidden')) return;
    if (isSettingsOpen()) return;

    if (e.key === '/') {
      e.preventDefault();
      els.searchInput?.focus();
      return;
    }

    const ids = state.visiblePaperIds;
    if (!ids.length) return;

    if (e.key === 'Enter' && isDesktopThreeCol() && state.readerCollapsed) {
      const targetId = state.selectedPaperId && ids.includes(state.selectedPaperId) ? state.selectedPaperId : ids[0];
      e.preventDefault();
      openPaperInReader(targetId);
      return;
    }

    if (e.key === 'j' || e.key === 'k') {
      e.preventDefault();
      const idx = ids.indexOf(state.selectedPaperId);
      const nextIdx =
        e.key === 'j'
          ? Math.min(ids.length - 1, idx === -1 ? 0 : idx + 1)
          : Math.max(0, idx === -1 ? 0 : idx - 1);
      const nextId = ids[nextIdx];
      state.selectedPaperId = nextId;
      if (!isDesktopThreeCol()) {
        state.expandedCardIds.clear();
        state.expandedCardIds.add(nextId);
      }
      renderMainWorkspace();
      const cardEl = els.paperList.querySelector(`[data-paper-id="${CSS.escape(nextId)}"]`);
      cardEl?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      return;
    }

    const targetId = state.selectedPaperId && ids.includes(state.selectedPaperId) ? state.selectedPaperId : ids[0];
    const paper = findActivePaperRecord(targetId);
    if (!paper) return;
    const u = state.userStateById[targetId] || {};
    const isStored = Boolean(state.papersById[targetId]);

    if (e.key === 's' && isStored) {
      e.preventDefault();
      await updateUserState(targetId, { starred: !u.starred });
      await sendSwMessage({ type: MSG.UPDATE_BADGE });
      await refreshFromStorage();
    } else if (e.key === 'e' && isStored) {
      e.preventDefault();
      const cur = normalizeUserReadingStatus(u);
      await updateUserState(targetId, {
        status: cur === READING_STATUS.DONE ? READING_STATUS.UNREAD : READING_STATUS.DONE,
      });
      await sendSwMessage({ type: MSG.UPDATE_BADGE });
      await refreshFromStorage();
    } else if (e.key === 'o') {
      const targetUrl = safeHttpUrl(paper.openAccessPdfUrl) || safeHttpUrl(paper.pdfUrl) || safeHttpUrl(paper.paperUrl);
      if (targetUrl) {
        e.preventDefault();
        window.open(targetUrl, '_blank', 'noopener,noreferrer');
      }
    }
  });

  let searchTimer = null;
  els.searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.searchQuery = els.searchInput.value;
      renderMainWorkspace();
    }, 150);
  });

  els.searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.shiftKey || state.lastVisibleCount === 0)) {
      e.preventDefault();
      handleOnlineSearch();
    }
  });

  window.addEventListener('resize', () => {
    if (state.isTabMode) {
      syncDesktopLayout();
      if (!isSettingsOpen()) {
        renderMainWorkspace();
      }
    }
  });

  if (typeof window !== 'undefined' && window.matchMedia) {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if ((state.settings?.theme || 'system') === 'system') {
        applyTheme('system');
      }
    });
  }

  if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      const hasDataChanges = Boolean(
        changes[STORAGE_KEYS.PAPERS] ||
        changes[STORAGE_KEYS.USER_STATE] ||
        changes[STORAGE_KEYS.SETTINGS]
      );
      if (changes[STORAGE_KEYS.SYNC_META] && !hasDataChanges) {
        state.syncMeta = changes[STORAGE_KEYS.SYNC_META].newValue || {};
        renderSyncStatus();
        return;
      }
      if (hasDataChanges) {
        refreshFromStorage({ deferIfNoteFocused: true });
      }
    });
  }
}

async function init() {
  const ids = [
    'openWorkbenchBannerBtn',
    'syncNowBtn',
    'batchAiBtn',
    'themeToggleBtn',
    'openTabBtn',
    'toggleSettingsBtn',
    'syncStatusText',
    'syncErrorsToggle',
    'syncErrorsPanel',
    'aiProgressBanner',
    'aiProgressText',
    'cancelBatchAiBtn',
    'toastBanner',
    'searchInput',
    'onlineSearchBtn',
    'filterToggleBtn',
    'filterDrawer',
    'venueFilter',
    'hasCodeFilter',
    'includeLowScoreFilter',
    'starredActionBar',
    'exportMdBtn',
    'countInbox',
    'countToRead',
    'countStarred',
    'countAll',
    'searchResultTabBtn',
    'countSearch',
    'journalNavList',
    'bucketPills',
    'radarView',
    'feedHeader',
    'feedHeaderTitle',
    'feedHeaderCount',
    'showReadToggleBtn',
    'clearSearchTabBtn',
    'expandedWindowBanner',
    'sortSelect',
    'markAllReadBtn',
    'paperList',
    'expandMoreContainer',
    'expandMoreBtn',
    'emptyState',
    'emptyStateText',
    'detailPane',
    'detailPaneContent',
    'settingsView',
    'saveSettingsBtn',
    'closeSettingsBtn',
    'domainPacksList',
    'exportConfigBtn',
    'importConfigBtn',
    'importConfigFile',
    'journalSearchInput',
    'journalSearchBtn',
    'journalSearchResults',
    'subscribedJournalsList',
    'arxivCategoriesList',
    'customArxivInput',
    'enableHfDailyCheckbox',
    'customRssInput',
    'topicsEditorList',
    'addTopicBtn',
    'negativeKeywordsInput',
    'labWhitelistInput',
    'readingModeSelect',
    'refreshHoursSelect',
    'themeSelect',
    'inboxThresholdInput',
    'topPerBucketInput',
    'topBriefLimitInput',
    'openAlexKeyInput',
    'llmEnabledCheckbox',
    'llmBaseUrlInput',
    'llmApiKeyInput',
    'clearApiKeyBtn',
    'llmModelInput',
    'llmBatchLimitInput',
    'saveAndTestLlmBtn',
    'llmTestStatus',
    'onboardingOverlay',
    'onboardingPacksList',
    'imageLightbox',
    'lightboxCloseBtn',
    'lightboxImg',
    'lightboxCaption',
  ];
  for (const id of ids) {
    els[id] = $(id);
  }

  const params = new URLSearchParams(window.location.search);
  if (params.get('view') === 'tab') {
    state.isTabMode = true;
    document.body.classList.add('tab-mode');
    els.openTabBtn?.classList.add('hidden');
  }

  syncDesktopLayout();
  bindEvents();
  await refreshFromStorage();

  const swStatus = await sendSwMessage({ type: MSG.GET_SYNC_STATUS });
  if (swStatus && typeof swStatus === 'object') {
    const incomingMeta =
      swStatus.syncMeta && typeof swStatus.syncMeta === 'object' ? swStatus.syncMeta : {};
    state.syncMeta = {
      ...state.syncMeta,
      ...incomingMeta,
      ...(swStatus.isSyncing ? { status: 'syncing' } : {}),
    };
    renderSyncStatus();
  }
}

document.addEventListener('DOMContentLoaded', init);
