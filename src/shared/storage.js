import { STORAGE_KEYS, DEFAULT_SETTINGS, DOMAIN_PACKS, READING_MODES, READING_STATUS } from './constants.js';
import {
  findDuplicateId,
  mergePaperRecords,
  selectTopBriefingPapers,
  scorePaper,
  normalizeUserReadingStatus
} from './scoring.js';

let memoryStore = {};
let fallbackQueue = Promise.resolve();

export function createMemoryStorageArea(initial = {}) {
  memoryStore = { ...initial };
  return {
    async get(keys) {
      if (keys == null) return { ...memoryStore };
      const keyList = Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : Object.keys(keys);
      const out = {};
      for (const k of keyList) {
        if (Object.prototype.hasOwnProperty.call(memoryStore, k)) {
          out[k] = memoryStore[k];
        } else if (keys && typeof keys === 'object' && !Array.isArray(keys) && k in keys) {
          out[k] = keys[k];
        }
      }
      return out;
    },
    async set(obj) {
      Object.assign(memoryStore, obj);
    },
    async remove(keys) {
      const keyList = Array.isArray(keys) ? keys : [keys];
      for (const k of keyList) {
        delete memoryStore[k];
      }
    }
  };
}

const defaultMemoryArea = createMemoryStorageArea();

export function getStorageArea() {
  if (globalThis.chrome?.storage?.local) {
    return globalThis.chrome.storage.local;
  }
  return defaultMemoryArea;
}

export async function withStorageLock(fn) {
  if (globalThis.navigator?.locks?.request) {
    return globalThis.navigator.locks.request('paper-radar-storage', async () => fn());
  }
  const run = fallbackQueue.then(() => fn());
  fallbackQueue = run.catch(() => {});
  return run;
}

function mergeSettings(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const isExistingUser = Object.keys(s).length > 0 && s.onboardingCompleted === undefined;
  return {
    ...DEFAULT_SETTINGS,
    ...s,
    ...(isExistingUser ? { onboardingCompleted: true } : {}),
    llm: {
      ...DEFAULT_SETTINGS.llm,
      ...(s.llm && typeof s.llm === 'object' ? s.llm : {})
    }
  };
}

export function applyDomainPack(packId, currentSettings = {}) {
  const pack = DOMAIN_PACKS.find((p) => p.id === packId) || DOMAIN_PACKS[0];
  const base = mergeSettings(currentSettings);
  return {
    ...base,
    activePackId: pack.id,
    onboardingCompleted: true,
    readingMode: pack.readingMode || base.readingMode,
    journals: Array.isArray(pack.journals) ? pack.journals.map((j) => ({ ...j })) : [],
    arxivCategories: Array.isArray(pack.arxivCategories) ? [...pack.arxivCategories] : [],
    enableHfDaily: Boolean(pack.enableHfDaily),
    topics: Array.isArray(pack.topics) ? pack.topics.map((t) => ({ ...t })) : [],
    negativeKeywords: Array.isArray(pack.negativeKeywords) ? [...pack.negativeKeywords] : [],
    labWhitelist: Array.isArray(pack.labWhitelist) ? [...pack.labWhitelist] : []
  };
}

function isSafeHttpUrl(url) {
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function buildShareableConfig(settings = {}) {
  const s = mergeSettings(settings);
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    activePackId: s.activePackId,
    readingMode: s.readingMode,
    journals: Array.isArray(s.journals) ? s.journals.map((j) => ({ ...j })) : [],
    arxivCategories: Array.isArray(s.arxivCategories) ? [...s.arxivCategories] : [],
    customRssUrls: Array.isArray(s.customRssUrls) ? [...s.customRssUrls] : [],
    enableHfDaily: Boolean(s.enableHfDaily),
    topics: Array.isArray(s.topics) ? s.topics.map((t) => ({ ...t })) : [],
    negativeKeywords: Array.isArray(s.negativeKeywords) ? [...s.negativeKeywords] : [],
    labWhitelist: Array.isArray(s.labWhitelist) ? [...s.labWhitelist] : [],
    refreshHours: s.refreshHours,
    inboxScoreThreshold: s.inboxScoreThreshold,
    journalInboxWindowDays: s.journalInboxWindowDays
  };
}

export function parseImportedConfig(rawJsonOrObj) {
  let obj = rawJsonOrObj;
  if (typeof rawJsonOrObj === 'string') {
    obj = JSON.parse(rawJsonOrObj);
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    throw new Error('Invalid configuration format: expected JSON object.');
  }

  const patch = {
    onboardingCompleted: true
  };

  if (typeof obj.activePackId === 'string') patch.activePackId = obj.activePackId;
  if (typeof obj.readingMode === 'string' && READING_MODES[obj.readingMode]) {
    patch.readingMode = obj.readingMode;
  }
  if (typeof obj.enableHfDaily === 'boolean') patch.enableHfDaily = obj.enableHfDaily;
  if (Number.isFinite(Number(obj.refreshHours))) patch.refreshHours = Number(obj.refreshHours);
  if (Number.isFinite(Number(obj.inboxScoreThreshold))) patch.inboxScoreThreshold = Number(obj.inboxScoreThreshold);
  if (Number.isFinite(Number(obj.journalInboxWindowDays))) patch.journalInboxWindowDays = Number(obj.journalInboxWindowDays);

  if (Array.isArray(obj.arxivCategories)) {
    patch.arxivCategories = obj.arxivCategories.map((c) => String(c).trim()).filter(Boolean);
  }
  if (Array.isArray(obj.negativeKeywords)) {
    patch.negativeKeywords = obj.negativeKeywords.map((k) => String(k).trim()).filter(Boolean);
  }
  if (Array.isArray(obj.labWhitelist)) {
    patch.labWhitelist = obj.labWhitelist.map((l) => String(l).trim()).filter(Boolean);
  }
  if (Array.isArray(obj.customRssUrls)) {
    patch.customRssUrls = obj.customRssUrls.map((u) => String(u).trim()).filter(isSafeHttpUrl);
  }
  if (Array.isArray(obj.journals)) {
    patch.journals = obj.journals
      .filter((j) => j && typeof j === 'object' && j.name)
      .map((j) => {
        const clean = {
          id: String(j.id || j.issn || j.name).trim(),
          name: String(j.name).trim(),
          enabled: j.enabled !== false
        };
        if (j.issn) clean.issn = String(j.issn).trim();
        if (j.openAlexId) clean.openAlexId = String(j.openAlexId).trim();
        if (j.rssUrl && isSafeHttpUrl(j.rssUrl)) clean.rssUrl = String(j.rssUrl).trim();
        return clean;
      });
  }
  if (Array.isArray(obj.topics)) {
    patch.topics = obj.topics
      .filter((t) => t && typeof t === 'object' && (t.name || t.id))
      .map((t) => ({
        id: String(t.id || t.name).trim(),
        name: String(t.name || t.id).trim(),
        shortName: String(t.shortName || t.name || t.id).trim(),
        anchors: Array.isArray(t.anchors) ? t.anchors.map((k) => String(k).trim()).filter(Boolean) : [],
        methods: Array.isArray(t.methods) ? t.methods.map((k) => String(k).trim()).filter(Boolean) : [],
        chineseAliases: Array.isArray(t.chineseAliases) ? t.chineseAliases.map((k) => String(k).trim()).filter(Boolean) : []
      }));
  }

  return patch;
}

export async function loadAllData() {
  const area = getStorageArea();
  const data = await area.get([
    STORAGE_KEYS.PAPERS,
    STORAGE_KEYS.USER_STATE,
    STORAGE_KEYS.SETTINGS,
    STORAGE_KEYS.SYNC_META
  ]);

  return {
    papersById: data[STORAGE_KEYS.PAPERS] || {},
    userStateById: data[STORAGE_KEYS.USER_STATE] || {},
    settings: mergeSettings(data[STORAGE_KEYS.SETTINGS]),
    syncMeta: data[STORAGE_KEYS.SYNC_META] || {}
  };
}

export async function getSettings() {
  const area = getStorageArea();
  const data = await area.get(STORAGE_KEYS.SETTINGS);
  return mergeSettings(data[STORAGE_KEYS.SETTINGS]);
}

export async function saveSettings(patch) {
  return withStorageLock(async () => {
    const area = getStorageArea();
    const data = await area.get(STORAGE_KEYS.SETTINGS);
    const current = mergeSettings(data[STORAGE_KEYS.SETTINGS]);
    const next = {
      ...current,
      ...patch,
      llm: {
        ...current.llm,
        ...(patch?.llm && typeof patch.llm === 'object' ? patch.llm : {})
      }
    };
    await area.set({ [STORAGE_KEYS.SETTINGS]: next });
    return next;
  });
}

function pruneUnstarredPapers(papersById, userStateById, settings, nowMs = Date.now()) {
  const pruneDays = Number(settings?.pruneDays ?? 90);
  const maxUnstarred = Number(settings?.maxUnstarredPapers ?? 1500);
  const cutoffMs = nowMs - pruneDays * 24 * 60 * 60 * 1000;

  let pruned = 0;
  const kept = {};
  const unstarred = [];

  for (const [id, paper] of Object.entries(papersById)) {
    const isProtected =
      Boolean(userStateById[id]?.starred) ||
      normalizeUserReadingStatus(userStateById[id]) === READING_STATUS.TO_READ;
    if (isProtected) {
      kept[id] = paper;
      continue;
    }
    const ts = new Date(paper.publishedAt || paper.fetchedAt || 0).getTime();
    if (Number.isFinite(ts) && ts > 0 && ts < cutoffMs) {
      pruned += 1;
      continue;
    }
    unstarred.push([id, paper, ts || 0]);
  }

  if (unstarred.length > maxUnstarred) {
    unstarred.sort((a, b) => b[2] - a[2]);
    const keepSlice = unstarred.slice(0, maxUnstarred);
    pruned += unstarred.length - keepSlice.length;
    for (const [id, paper] of keepSlice) {
      kept[id] = paper;
    }
  } else {
    for (const [id, paper] of unstarred) {
      kept[id] = paper;
    }
  }

  return { kept, pruned };
}

export async function upsertPapers(incomingPapers, settings) {
  return withStorageLock(async () => {
    const area = getStorageArea();
    const data = await area.get([STORAGE_KEYS.PAPERS, STORAGE_KEYS.USER_STATE, STORAGE_KEYS.SETTINGS]);
    const papersById = { ...(data[STORAGE_KEYS.PAPERS] || {}) };
    const userStateById = data[STORAGE_KEYS.USER_STATE] || {};
    const effectiveSettings = mergeSettings(settings || data[STORAGE_KEYS.SETTINGS]);

    let added = 0;
    let updated = 0;

    for (const incoming of incomingPapers || []) {
      if (!incoming || !incoming.id) continue;
      const dupId = papersById[incoming.id]
        ? incoming.id
        : findDuplicateId(incoming, papersById);

      if (dupId && papersById[dupId]) {
        papersById[dupId] = mergePaperRecords(papersById[dupId], incoming);
        updated += 1;
      } else {
        papersById[incoming.id] = {
          ...incoming,
          venueHistory: Array.isArray(incoming.venueHistory)
            ? incoming.venueHistory
            : incoming.venue
              ? [incoming.venue]
              : []
        };
        added += 1;
      }
    }

    let { kept, pruned } = pruneUnstarredPapers(papersById, userStateById, effectiveSettings);

    try {
      await area.set({ [STORAGE_KEYS.PAPERS]: kept });
    } catch (err) {
      const msg = String(err?.message || err || '');
      if (/QUOTA_BYTES|quota/i.test(msg)) {
        const fallbackSettings = {
          ...effectiveSettings,
          maxUnstarredPapers: Math.min(300, Math.floor((effectiveSettings.maxUnstarredPapers || 1500) / 3))
        };
        const aggressive = pruneUnstarredPapers(kept, userStateById, fallbackSettings);
        kept = aggressive.kept;
        pruned += aggressive.pruned;
        await area.set({ [STORAGE_KEYS.PAPERS]: kept });
      } else {
        throw err;
      }
    }

    return {
      added,
      updated,
      pruned,
      total: Object.keys(kept).length
    };
  });
}

function syncUserReadingState(current = {}, patch = {}) {
  const next = { ...current, ...patch };
  const validStatuses = new Set([READING_STATUS.UNREAD, READING_STATUS.TO_READ, READING_STATUS.DONE]);

  if (patch.status !== undefined && validStatuses.has(patch.status)) {
    next.status = patch.status;
    next.read = patch.status === READING_STATUS.DONE;
  } else if (typeof patch.read === 'boolean') {
    next.read = patch.read;
    if (patch.read) {
      next.status = READING_STATUS.DONE;
    } else {
      next.status =
        current.status === READING_STATUS.TO_READ ? READING_STATUS.TO_READ : READING_STATUS.UNREAD;
    }
  } else {
    next.status = normalizeUserReadingStatus(next);
    next.read = next.status === READING_STATUS.DONE;
  }
  return next;
}

export async function updateUserState(paperId, patch) {
  return withStorageLock(async () => {
    const area = getStorageArea();
    const data = await area.get(STORAGE_KEYS.USER_STATE);
    const userStateById = { ...(data[STORAGE_KEYS.USER_STATE] || {}) };
    const current = userStateById[paperId] || {};
    userStateById[paperId] = {
      ...syncUserReadingState(current, patch),
      updatedAt: Date.now()
    };
    await area.set({ [STORAGE_KEYS.USER_STATE]: userStateById });
    return userStateById[paperId];
  });
}

export async function updatePaperAiFields(paperId, aiPatch) {
  return withStorageLock(async () => {
    const area = getStorageArea();
    const data = await area.get(STORAGE_KEYS.PAPERS);
    const papersById = { ...(data[STORAGE_KEYS.PAPERS] || {}) };
    if (!papersById[paperId]) return null;
    papersById[paperId] = {
      ...papersById[paperId],
      ...aiPatch
    };
    await area.set({ [STORAGE_KEYS.PAPERS]: papersById });
    return papersById[paperId];
  });
}

export async function saveSyncMeta(patch) {
  return withStorageLock(async () => {
    const area = getStorageArea();
    const data = await area.get(STORAGE_KEYS.SYNC_META);
    const current = data[STORAGE_KEYS.SYNC_META] || {};
    const next = { ...current, ...patch };
    await area.set({ [STORAGE_KEYS.SYNC_META]: next });
    return next;
  });
}

export function computeUnreadBadgeCount(papersById, userStateById, settings, nowMs = Date.now()) {
  if (!papersById || typeof papersById !== 'object') return 0;
  const states = userStateById || {};
  const { topPapers } = selectTopBriefingPapers(papersById, states, settings, {
    nowMs,
    unreadOnly: true
  });
  let count = 0;
  for (const paper of topPapers) {
    if (normalizeUserReadingStatus(states[paper.id]) === READING_STATUS.UNREAD) {
      count += 1;
    }
  }
  return count;
}

export function formatPaperMarkdown(paper, userState = {}, settings = {}) {
  if (!paper) return '';
  let dateStr = 'Unknown date';
  if (paper.publishedAt) {
    const d = new Date(paper.publishedAt);
    if (!Number.isNaN(d.getTime())) {
      dateStr = d.toISOString().slice(0, 10);
    }
  }
  const lines = [];
  const heading = paper.aiTitleZh ? `${paper.aiTitleZh} (${paper.title || 'Untitled'})` : paper.title || 'Untitled';
  lines.push(`### ${heading}`);
  lines.push(
    `- **Venue**: ${paper.venue || 'Unknown'} | **Date**: ${dateStr} | **Score**: ${paper.score ?? 0}${paper.aiScore != null ? ` (AI: ${paper.aiScore})` : ''}${paper.aiActionTag ? ` | **Tag**: ${paper.aiActionTag}` : ''}`
  );
  if (paper.aiOneLiner) {
    lines.push(`- **AI 速览**: ${paper.aiOneLiner}`);
  }
  if (Array.isArray(paper.authors) && paper.authors.length > 0) {
    lines.push(`- **Authors**: ${paper.authors.slice(0, 8).join(', ')}${paper.authors.length > 8 ? ' et al.' : ''}`);
  }
  const links = [];
  if (paper.paperUrl) links.push(`[Paper](${paper.paperUrl})`);
  if (paper.pdfUrl) links.push(`[PDF](${paper.pdfUrl})`);
  if (paper.codeUrl) links.push(`[Code${paper.codeStars ? ` ★${paper.codeStars}` : ''}](${paper.codeUrl})`);
  if (paper.projectUrl) links.push(`[Project](${paper.projectUrl})`);
  if (links.length > 0) {
    lines.push(`- **Links**: ${links.join(' · ')}`);
  }
  if (userState?.note) {
    lines.push(`- **Note**: ${userState.note}`);
  }
  const summary = userState?.aiSummary || paper.aiSummary;
  if (summary && typeof summary === 'object') {
    const mode = READING_MODES[settings?.readingMode || summary.readingMode] || READING_MODES['job-engineering'];
    lines.push(`- **${mode.cardTitle}**:`);
    if (summary.baselineGap) lines.push(`  - ${mode.labels.baselineGap}: ${summary.baselineGap}`);
    if (summary.architectureIO) lines.push(`  - ${mode.labels.architectureIO}: ${summary.architectureIO}`);
    if (summary.hardwareBenchmarks) lines.push(`  - ${mode.labels.hardwareBenchmarks}: ${summary.hardwareBenchmarks}`);
    if (summary.codeCritique) lines.push(`  - ${mode.labels.codeCritique}: ${summary.codeCritique}`);
  }
  if (paper.abstract) {
    lines.push(`\n> ${paper.abstract}`);
  }
  return lines.join('\n');
}

export function exportStarredMarkdown(papersById, userStateById, settings = {}) {
  const papers = papersById || {};
  const states = userStateById || {};
  const starred = Object.entries(papers)
    .filter(([id]) => Boolean(states[id]?.starred))
    .map(([id, paper]) => ({ paper, state: states[id] }))
    .sort((a, b) => new Date(b.paper.publishedAt || 0).getTime() - new Date(a.paper.publishedAt || 0).getTime());

  if (starred.length === 0) {
    return '# Paper Radar - Starred Papers\n\n_No starred papers yet._\n';
  }

  const header = `# Paper Radar - Starred Papers (${starred.length})\n\n`;
  return header + starred.map(({ paper, state }) => formatPaperMarkdown(paper, state, settings)).join('\n\n---\n\n') + '\n';
}

export async function rescoreAllCachedPapers(settingsOverride) {
  return withStorageLock(async () => {
    const area = getStorageArea();
    const data = await area.get([STORAGE_KEYS.PAPERS, STORAGE_KEYS.SETTINGS]);
    const papersById = { ...(data[STORAGE_KEYS.PAPERS] || {}) };
    const effectiveSettings = mergeSettings(settingsOverride || data[STORAGE_KEYS.SETTINGS]);

    let updatedCount = 0;
    for (const [id, paper] of Object.entries(papersById)) {
      if (!paper) continue;
      const scored = scorePaper(paper, effectiveSettings);
      papersById[id] = {
        ...paper,
        score: scored.score,
        matchedTracks: scored.matchedTracks,
        matchedKeywords: scored.matchedKeywords,
        hasRealRobotSignal: scored.hasRealRobotSignal,
        hasCode: scored.hasCode,
        bucketId: scored.bucketId,
        digest: scored.digest
      };
      updatedCount += 1;
    }

    await area.set({ [STORAGE_KEYS.PAPERS]: papersById });
    return { updatedCount };
  });
}

export async function markPapersRead(paperIds) {
  return withStorageLock(async () => {
    const area = getStorageArea();
    const data = await area.get(STORAGE_KEYS.USER_STATE);
    const userStateById = { ...(data[STORAGE_KEYS.USER_STATE] || {}) };
    const now = Date.now();
    let markedCount = 0;

    for (const id of Array.isArray(paperIds) ? paperIds : []) {
      if (!id || typeof id !== 'string') continue;
      const current = userStateById[id] || {};
      userStateById[id] = {
        ...current,
        read: true,
        status: READING_STATUS.DONE,
        updatedAt: now
      };
      markedCount += 1;
    }

    await area.set({ [STORAGE_KEYS.USER_STATE]: userStateById });
    return { markedCount };
  });
}

export async function upsertSinglePaper(rawPaper, settings, initialUserState = null) {
  return withStorageLock(async () => {
    const area = getStorageArea();
    const data = await area.get([
      STORAGE_KEYS.PAPERS,
      STORAGE_KEYS.USER_STATE,
      STORAGE_KEYS.SETTINGS
    ]);
    const papersById = { ...(data[STORAGE_KEYS.PAPERS] || {}) };
    const userStateById = { ...(data[STORAGE_KEYS.USER_STATE] || {}) };
    const effectiveSettings = mergeSettings(settings || data[STORAGE_KEYS.SETTINGS]);

    const scored = scorePaper(rawPaper, effectiveSettings);
    const candidate = {
      ...rawPaper,
      id: rawPaper.id || (rawPaper.arxivId ? `arxiv:${rawPaper.arxivId}` : rawPaper.doi ? `doi:${rawPaper.doi}` : `paper-${Date.now()}`),
      score: typeof rawPaper.score === 'number' && rawPaper.score > 0 ? rawPaper.score : scored.score,
      matchedTracks: scored.matchedTracks,
      matchedKeywords: scored.matchedKeywords,
      hasRealRobotSignal: Boolean(rawPaper.hasRealRobotSignal || scored.hasRealRobotSignal),
      hasCode: Boolean(rawPaper.hasCode || scored.hasCode || rawPaper.codeUrl),
      bucketId: scored.bucketId,
      digest: scored.digest
    };

    const dupId = papersById[candidate.id]
      ? candidate.id
      : findDuplicateId(candidate, papersById);

    let paperId;
    let added = false;
    if (dupId && papersById[dupId]) {
      papersById[dupId] = mergePaperRecords(papersById[dupId], candidate);
      paperId = dupId;
    } else {
      papersById[candidate.id] = {
        ...candidate,
        venueHistory: Array.isArray(candidate.venueHistory)
          ? candidate.venueHistory
          : candidate.venue
            ? [candidate.venue]
            : []
      };
      paperId = candidate.id;
      added = true;
    }

    const toWrite = { [STORAGE_KEYS.PAPERS]: papersById };

    if (initialUserState && typeof initialUserState === 'object') {
      const currentU = userStateById[paperId] || {};
      userStateById[paperId] = {
        ...syncUserReadingState(currentU, initialUserState),
        updatedAt: Date.now()
      };
      toWrite[STORAGE_KEYS.USER_STATE] = userStateById;
    }

    await area.set(toWrite);
    return { paperId, paper: papersById[paperId], added };
  });
}

export async function updatePaperEnrichment(paperId, enrichmentPatch) {
  return withStorageLock(async () => {
    if (!paperId || !enrichmentPatch || typeof enrichmentPatch !== 'object') return null;
    const area = getStorageArea();
    const data = await area.get(STORAGE_KEYS.PAPERS);
    const papersById = { ...(data[STORAGE_KEYS.PAPERS] || {}) };
    const existing = papersById[paperId];
    if (!existing) return null;

    const exAff = Array.isArray(existing.affiliations) ? existing.affiliations : [];
    const inAff = Array.isArray(enrichmentPatch.affiliations) ? enrichmentPatch.affiliations : [];
    const mergedAff = Array.from(new Set([...exAff, ...inAff].filter(Boolean))).slice(0, 4);

    papersById[paperId] = {
      ...existing,
      citationCount:
        typeof enrichmentPatch.citationCount === 'number'
          ? enrichmentPatch.citationCount
          : existing.citationCount ?? null,
      influentialCitationCount:
        typeof enrichmentPatch.influentialCitationCount === 'number'
          ? enrichmentPatch.influentialCitationCount
          : existing.influentialCitationCount ?? null,
      tldr: enrichmentPatch.tldr || existing.tldr || '',
      affiliations: mergedAff,
      openAccessPdfUrl: enrichmentPatch.openAccessPdfUrl || existing.openAccessPdfUrl || '',
      s2PaperId: enrichmentPatch.s2PaperId || existing.s2PaperId || '',
      s2EnrichedAt: enrichmentPatch.s2EnrichedAt || existing.s2EnrichedAt || new Date().toISOString(),
      arxivId: existing.arxivId || enrichmentPatch.arxivId || '',
      pdfUrl: existing.pdfUrl || enrichmentPatch.pdfUrl || '',
      abstract: existing.abstract || enrichmentPatch.abstract || ''
    };

    await area.set({ [STORAGE_KEYS.PAPERS]: papersById });
    return papersById[paperId];
  });
}

function escapeBibtexValue(str) {
  return String(str || '')
    .replace(/([&%_#])/g, '\\$1')
    .replace(/\s+/g, ' ')
    .trim();
}

const BIBTEX_STOPWORDS = new Set([
  'a', 'an', 'the', 'of', 'for', 'in', 'on', 'with', 'to', 'and', 'or', 'via', 'from', 'by', 'as', 'is', 'are', 'towards', 'using', 'based'
]);

function buildBibtexCiteKey(paper, year) {
  let surname = '';
  if (Array.isArray(paper?.authors) && paper.authors.length > 0) {
    const first = String(paper.authors[0] || '').trim();
    const rawSurname = first.includes(',')
      ? first.split(',')[0].trim()
      : first.split(/\s+/).filter(Boolean).pop() || '';
    surname = rawSurname
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
  }

  let titleWord = '';
  const words = String(paper?.title || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  for (const w of words) {
    if (!BIBTEX_STOPWORDS.has(w) && w.length >= 2) {
      titleWord = w;
      break;
    }
  }
  if (!titleWord && words.length > 0) {
    titleWord = words[0];
  }

  const key = `${surname}${year}${titleWord}`.replace(/[^a-z0-9]/g, '');
  return key && /^[a-z]/.test(key) ? key : `paper${year}${titleWord}`;
}

export function formatPaperBibtex(paper) {
  if (!paper) return '';
  let year = String(new Date().getFullYear());
  if (paper.publishedAt) {
    const d = new Date(paper.publishedAt);
    if (!Number.isNaN(d.getTime())) {
      year = String(d.getUTCFullYear());
    }
  }

  const isArxiv = !paper.venue || /^arxiv/i.test(String(paper.venue).trim());
  const entryType = isArxiv ? 'misc' : 'article';
  const citekey = buildBibtexCiteKey(paper, year);

  const fields = [];
  if (paper.title) {
    fields.push(`  title = {${escapeBibtexValue(paper.title)}}`);
  }
  if (Array.isArray(paper.authors) && paper.authors.length > 0) {
    const authorStr = paper.authors.map((a) => escapeBibtexValue(a)).filter(Boolean).join(' and ');
    if (authorStr) fields.push(`  author = {${authorStr}}`);
  }
  fields.push(`  year = {${year}}`);
  if (!isArxiv && paper.venue) {
    fields.push(`  journal = {${escapeBibtexValue(paper.venue)}}`);
  }
  if (isArxiv && paper.arxivId) {
    fields.push(`  eprint = {${escapeBibtexValue(paper.arxivId)}}`);
    fields.push('  archivePrefix = {arXiv}');
  }
  if (paper.doi) {
    fields.push(`  doi = {${escapeBibtexValue(paper.doi)}}`);
  }
  if (paper.paperUrl) {
    fields.push(`  url = {${escapeBibtexValue(paper.paperUrl)}}`);
  }

  return `@${entryType}{${citekey},\n${fields.join(',\n')}\n}`;
}
