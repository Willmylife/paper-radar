import { PRESET_SOURCES, DEFAULT_SETTINGS } from '../shared/constants.js';
import {
  parseAtomFeed,
  parseRssFeed,
  cleanIeeeDescription,
  decodeXmlEntities
} from '../shared/xml.js';
import { normalizeArxivId, normalizeDoi, extractLinks, scorePaper } from '../shared/scoring.js';

export const ARXIV_MIN_INTERVAL_MS = 3500;
export const ARXIV_TIMEOUT_MS = 35000;
const REQUEST_TIMEOUT_MS = 18000;
const S2_BATCH_MAX = 20;

const defaultArxivState = {
  lastRequestAt: 0,
  queue: Promise.resolve()
};

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function defaultNowMs() {
  return Date.now();
}

export async function fetchWithTimeout(url, options = {}, deps = {}) {
  const fetchFn = deps.fetchFn || globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    throw new Error('fetchFn is not available');
  }

  const timeoutMs = deps.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const controller = new AbortController();
  const externalSignal = options.signal;

  if (externalSignal?.aborted) {
    controller.abort(externalSignal.reason);
  } else if (externalSignal) {
    externalSignal.addEventListener('abort', () => controller.abort(externalSignal.reason), {
      once: true
    });
  }

  const timer = setTimeout(() => {
    controller.abort(new Error(`Request timed out after ${timeoutMs}ms: ${url}`));
  }, timeoutMs);

  try {
    return await fetchFn(url, {
      ...options,
      signal: controller.signal
    });
  } finally {
    clearTimeout(timer);
  }
}

function toIsoDate(raw, fallbackMs) {
  if (raw !== undefined && raw !== null && raw !== '') {
    const parsed = typeof raw === 'number' ? raw : Date.parse(raw);
    if (Number.isFinite(parsed)) {
      return new Date(parsed).toISOString();
    }
  }
  return new Date(fallbackMs).toISOString();
}

function isWithinLookback(dateStr, lookbackDays, nowMsValue) {
  if (!lookbackDays || lookbackDays <= 0) return true;
  const ts = Date.parse(dateStr);
  if (!Number.isFinite(ts)) return true;
  const cutoff = nowMsValue - lookbackDays * 24 * 60 * 60 * 1000;
  return ts >= cutoff;
}

function sanitizeCodeLinks(links = {}) {
  let codeUrl = links.codeUrl || '';
  let anonCodeUrl = links.anonCodeUrl || '';
  if (codeUrl && /anonymous\.4open\.science/i.test(codeUrl)) {
    if (!anonCodeUrl) anonCodeUrl = codeUrl;
    codeUrl = '';
  }
  return {
    codeUrl,
    anonCodeUrl,
    projectUrl: links.projectUrl || ''
  };
}

function makePaperId({ arxivId, doi, id, paperUrl, title }) {
  if (arxivId) return `arxiv:${arxivId}`;
  if (doi) return `doi:${doi}`;
  if (id) return String(id);
  if (paperUrl) return `url:${paperUrl}`;
  const slug = String(title || 'untitled')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);
  return `title:${slug || 'unknown'}`;
}

export function normalizePaperRecord(raw, settings, nowMsValue = Date.now()) {
  const effectiveSettings = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  const arxivId = normalizeArxivId(raw.arxivId || '') || '';
  const doi = normalizeDoi(raw.doi || '') || '';
  const title = String(raw.title || '').replace(/\s+/g, ' ').trim();
  const abstract = String(raw.abstract || '').replace(/\s+/g, ' ').trim();
  const authors = Array.isArray(raw.authors)
    ? raw.authors.map((a) => String(a || '').trim()).filter(Boolean)
    : [];

  const extracted = extractLinks(`${title}\n${abstract}`, raw.comment || '');
  const sanitized = sanitizeCodeLinks({
    codeUrl: raw.codeUrl || extracted.codeUrl || '',
    anonCodeUrl: raw.anonCodeUrl || extracted.anonCodeUrl || '',
    projectUrl: raw.projectUrl || extracted.projectUrl || ''
  });

  const venue = String(raw.venue || '').trim();
  const venueHistory = Array.isArray(raw.venueHistory) && raw.venueHistory.length > 0
    ? [...new Set(raw.venueHistory.filter(Boolean))]
    : (venue ? [venue] : []);
  const sourceIds = Array.isArray(raw.sourceIds) && raw.sourceIds.length > 0
    ? [...new Set(raw.sourceIds.filter(Boolean))]
    : (raw.sourceId ? [raw.sourceId] : []);

  const paperUrl =
    raw.paperUrl ||
    extracted.paperUrl ||
    (arxivId ? `https://arxiv.org/abs/${arxivId}` : '') ||
    (doi ? `https://doi.org/${doi}` : '');

  const pdfUrl =
    raw.pdfUrl ||
    extracted.pdfUrl ||
    (arxivId ? `https://arxiv.org/pdf/${arxivId}.pdf` : '');

  const affiliations = Array.isArray(raw.affiliations)
    ? [...new Set(raw.affiliations.map((a) => String(a || '').trim()).filter(Boolean))].slice(0, 4)
    : [];

  const basePaper = {
    id: makePaperId({ arxivId, doi, id: raw.id, paperUrl, title }),
    arxivId,
    doi,
    title,
    abstract,
    authors,
    affiliations,
    volume: String(raw.volume || '').trim(),
    issue: String(raw.issue || '').trim(),
    publishedAt: toIsoDate(raw.publishedAt, nowMsValue),
    fetchedAt: toIsoDate(raw.fetchedAt, nowMsValue),
    venue,
    venueHistory,
    sourceIds,
    paperUrl,
    pdfUrl,
    codeUrl: sanitized.codeUrl,
    codeStars: typeof raw.codeStars === 'number' ? raw.codeStars : null,
    anonCodeUrl: sanitized.anonCodeUrl,
    projectUrl: sanitized.projectUrl,
    score: 0,
    aiScore: raw.aiScore ?? null,
    aiReason: raw.aiReason || '',
    matchedTracks: [],
    matchedKeywords: [],
    hasRealRobotSignal: false,
    hasCode: Boolean(sanitized.codeUrl)
  };

  return applyPaperScore(basePaper, effectiveSettings, raw.comment || '');
}

function applyPaperScore(paper, settings, comment = '') {
  const scored = scorePaper(comment ? { ...paper, comment } : paper, settings) || {};
  return {
    ...paper,
    score: typeof scored.score === 'number' ? scored.score : (paper.score ?? 0),
    matchedTracks: Array.isArray(scored.matchedTracks) ? scored.matchedTracks : [],
    matchedKeywords: Array.isArray(scored.matchedKeywords) ? scored.matchedKeywords : [],
    hasRealRobotSignal: Boolean(scored.hasRealRobotSignal),
    hasCode: Boolean(scored.hasCode ?? paper.codeUrl)
  };
}

function scheduleArxivRequest(taskFn, deps = {}) {
  const state = deps.arxivState || defaultArxivState;
  const nowMs = deps.nowMs || defaultNowMs;
  const sleepFn = deps.sleepFn || defaultSleep;

  const run = state.queue.then(async () => {
    const now = nowMs();
    const elapsed = now - state.lastRequestAt;
    if (state.lastRequestAt > 0 && elapsed < ARXIV_MIN_INTERVAL_MS) {
      await sleepFn(ARXIV_MIN_INTERVAL_MS - elapsed);
    }
    state.lastRequestAt = nowMs();
    return taskFn();
  });

  state.queue = run.catch(() => {});
  return run;
}

export async function fetchArxivSource(sourceConfig, settings = DEFAULT_SETTINGS, deps = {}) {
  const nowMs = deps.nowMs || defaultNowMs;
  const query =
    sourceConfig.query ||
    (sourceConfig.id === 'arxiv-ml-robotics'
      ? '(cat:cs.LG OR cat:cs.CV) AND (all:"robotic manipulation" OR all:"vision-language-action" OR all:"humanoid" OR all:"legged locomotion" OR all:"embodied ai" OR all:"sim-to-real")'
      : 'cat:cs.RO');
  const maxResults = sourceConfig.maxResults || 100;
  const url =
    `https://export.arxiv.org/api/query?search_query=${encodeURIComponent(query)}` +
    `&sortBy=submittedDate&sortOrder=descending&max_results=${maxResults}`;

  const currentMs = nowMs();
  const lookbackDays = sourceConfig.lookbackDays ?? 3;

  try {
    const xmlText = await scheduleArxivRequest(async () => {
      const res = await fetchWithTimeout(
        url,
        { headers: { Accept: 'application/atom+xml, application/xml, text/xml' } },
        { ...deps, timeoutMs: deps.timeoutMs ?? ARXIV_TIMEOUT_MS }
      );
      if (!res.ok) {
        throw new Error(`arXiv HTTP ${res.status} for ${sourceConfig.id || query}`);
      }
      return res.text();
    }, deps);

    const entries = parseAtomFeed(xmlText);
    const papers = [];

    for (const entry of entries) {
      const publishedAt = entry.published || entry.updated || '';
      if (publishedAt && !isWithinLookback(publishedAt, lookbackDays, currentMs)) {
        continue;
      }

      const arxivId = normalizeArxivId(entry.id || entry.link || '');
      const defaultVenue = sourceConfig.venue || 'arXiv';
      const venue = entry.journalRef ? entry.journalRef : defaultVenue;
      const venueHistory = entry.journalRef ? [defaultVenue, entry.journalRef] : [defaultVenue];

      papers.push(
        normalizePaperRecord(
          {
            id: arxivId ? `arxiv:${arxivId}` : entry.id,
            arxivId,
            doi: entry.doi || '',
            title: entry.title,
            abstract: entry.summary,
            authors: entry.authors,
            publishedAt,
            fetchedAt: currentMs,
            venue,
            venueHistory,
            sourceId: sourceConfig.id || 'arxiv',
            paperUrl: entry.link || (arxivId ? `https://arxiv.org/abs/${arxivId}` : ''),
            pdfUrl: entry.pdfLink || (arxivId ? `https://arxiv.org/pdf/${arxivId}.pdf` : ''),
            comment: entry.comment || ''
          },
          settings,
          currentMs
        )
      );
    }

    if (deps._meta) deps._meta.transport = 'arxiv';
    return papers;
  } catch (err) {
    if (!sourceConfig.rssFallbackUrl) {
      throw err;
    }

    if (deps._meta) {
      deps._meta.fallbackUsed = true;
      deps._meta.transport = 'arxiv-rss';
    }
    const rssRes = await fetchWithTimeout(
      sourceConfig.rssFallbackUrl,
      { headers: { Accept: 'application/rss+xml, application/xml, text/xml' } },
      deps
    );
    if (!rssRes.ok) {
      throw new Error(`arXiv RSS fallback HTTP ${rssRes.status} for ${sourceConfig.rssFallbackUrl}`);
    }
    const rssXml = await rssRes.text();
    const items = parseRssFeed(rssXml);
    const defaultVenue = sourceConfig.venue || 'arXiv';

    return items
      .filter((item) => !item.pubDate || isWithinLookback(item.pubDate, lookbackDays, currentMs))
      .map((item) => {
        const arxivId = normalizeArxivId(item.link || item.guid || '');
        const abstract = item.description || cleanIeeeDescription(item.rawDescription || '');
        return normalizePaperRecord(
          {
            id: arxivId ? `arxiv:${arxivId}` : item.guid || item.link,
            arxivId,
            doi: item.doi || '',
            title: item.title,
            abstract,
            authors: item.authors,
            publishedAt: item.pubDate || currentMs,
            fetchedAt: currentMs,
            venue: defaultVenue,
            venueHistory: [defaultVenue],
            sourceId: sourceConfig.id || 'arxiv',
            paperUrl: item.link || item.guid || (arxivId ? `https://arxiv.org/abs/${arxivId}` : ''),
            pdfUrl: arxivId ? `https://arxiv.org/pdf/${arxivId}.pdf` : ''
          },
          settings,
          currentMs
        );
      });
  }
}

function isWafOrHtml(text) {
  if (!text || typeof text !== 'string') return true;
  const trimmed = text.trim();
  if (!trimmed) return true;
  if (/^(<!doctype\s+html|<html\b)/i.test(trimmed)) return true;
  const hasFeedTags = /<(rss|feed|rdf:RDF|channel|item|entry)\b/i.test(trimmed);
  if (!hasFeedTags) return true;
  if (
    /<title>[\s\S]*?(access denied|cloudflare|just a moment|attention required|incapsula|captcha)/i.test(
      trimmed
    ) &&
    !/<(item|entry)\b/i.test(trimmed)
  ) {
    return true;
  }
  return false;
}

function canFallbackToOpenAlex(sourceConfig) {
  return Boolean(
    sourceConfig.openAlexId ||
      sourceConfig.issn ||
      sourceConfig.openAlexFilter ||
      sourceConfig.doiPrefix
  );
}

export async function fetchRssSource(sourceConfig, settings = DEFAULT_SETTINGS, deps = {}) {
  const nowMs = deps.nowMs || defaultNowMs;
  const currentMs = nowMs();
  const url = sourceConfig.rssUrl || sourceConfig.url;

  if (!url) {
    if (canFallbackToOpenAlex(sourceConfig)) {
      if (deps._meta) deps._meta.fallbackUsed = true;
      return fetchOpenAlexSource(sourceConfig, settings, deps);
    }
    throw new Error(`RSS source ${sourceConfig.id || 'unknown'} is missing rssUrl`);
  }

  let res;
  try {
    res = await fetchWithTimeout(
      url,
      { headers: { Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' } },
      deps
    );
  } catch (err) {
    if (canFallbackToOpenAlex(sourceConfig)) {
      if (deps._meta) deps._meta.fallbackUsed = true;
      return fetchOpenAlexSource(sourceConfig, settings, deps);
    }
    throw err;
  }

  if (!res.ok) {
    if (canFallbackToOpenAlex(sourceConfig)) {
      if (deps._meta) deps._meta.fallbackUsed = true;
      return fetchOpenAlexSource(sourceConfig, settings, deps);
    }
    throw new Error(`RSS HTTP ${res.status} for ${url}`);
  }

  const text = await res.text();
  if (isWafOrHtml(text)) {
    if (canFallbackToOpenAlex(sourceConfig)) {
      if (deps._meta) deps._meta.fallbackUsed = true;
      return fetchOpenAlexSource(sourceConfig, settings, deps);
    }
    throw new Error(`RSS returned WAF/HTML instead of XML for ${url}`);
  }

  const isAtom = /<feed\b/i.test(text) && !/<rss\b/i.test(text);
  if (deps._meta) deps._meta.transport = 'rss';
  if (isAtom) {
    const entries = parseAtomFeed(text);
    return entries.map((entry) =>
      normalizePaperRecord(
        {
          id: entry.id || entry.link,
          arxivId: normalizeArxivId(entry.id || entry.link || ''),
          doi: entry.doi || '',
          title: entry.title,
          abstract: cleanIeeeDescription(entry.summary || ''),
          authors: entry.authors,
          publishedAt: entry.published || entry.updated,
          fetchedAt: currentMs,
          venue: sourceConfig.venue || sourceConfig.name || 'RSS',
          sourceId: sourceConfig.id || 'custom-rss',
          paperUrl: entry.link,
          pdfUrl: entry.pdfLink || '',
          comment: entry.comment || ''
        },
        settings,
        currentMs
      )
    );
  }

  const items = parseRssFeed(text);
  return items.map((item) => {
    const cleanedAbstract = item.description || cleanIeeeDescription(item.rawDescription || '');
    const arxivId = normalizeArxivId(item.link || item.guid || '');
    return normalizePaperRecord(
      {
        id: item.doi ? `doi:${normalizeDoi(item.doi)}` : item.guid || item.link,
        arxivId,
        doi: item.doi || '',
        title: item.title,
        abstract: cleanedAbstract,
        authors: item.authors,
        publishedAt: item.pubDate,
        fetchedAt: currentMs,
        venue: sourceConfig.venue || sourceConfig.name || 'RSS',
        sourceId: sourceConfig.id || 'custom-rss',
        paperUrl: item.link || item.guid || '',
        pdfUrl: ''
      },
      settings,
      currentMs
    );
  });
}

export function reconstructOpenAlexAbstract(invertedIndex) {
  if (!invertedIndex || typeof invertedIndex !== 'object') return '';
  const tokens = [];
  for (const [word, positions] of Object.entries(invertedIndex)) {
    if (!Array.isArray(positions)) continue;
    for (const pos of positions) {
      tokens.push([pos, word]);
    }
  }
  tokens.sort((a, b) => a[0] - b[0]);
  return tokens.map((t) => t[1]).join(' ').trim();
}

export async function fetchOpenAlexSource(sourceConfig, settings = DEFAULT_SETTINGS, deps = {}) {
  const nowMs = deps.nowMs || defaultNowMs;
  const currentMs = nowMs();
  const lookbackDays = sourceConfig.lookbackDays ?? 30;
  const fromDate = new Date(currentMs - lookbackDays * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  const filters = [];
  if (sourceConfig.openAlexId) {
    filters.push(`primary_location.source.id:${sourceConfig.openAlexId}`);
  } else if (sourceConfig.issn) {
    filters.push(`primary_location.source.issn:${sourceConfig.issn}`);
  } else if (sourceConfig.doiPrefix) {
    filters.push(`doi:${sourceConfig.doiPrefix}/*`);
  } else if (sourceConfig.openAlexFilter) {
    filters.push(sourceConfig.openAlexFilter);
  }
  filters.push(`from_publication_date:${fromDate}`);

  const params = new URLSearchParams({
    filter: filters.join(','),
    sort: 'publication_date:desc',
    'per-page': String(sourceConfig.perPage || 100)
  });

  if (sourceConfig.searchQuery) {
    params.set('search', sourceConfig.searchQuery);
  }

  const apiKey = String(settings?.openAlexApiKey || '').trim();
  if (apiKey) {
    params.set('api_key', apiKey);
  }

  // Single-page fetch (per-page=100, no cursor paging when openAlexApiKey is empty)
  const url = `https://api.openalex.org/works?${params.toString()}`;
  let data;
  try {
    const res = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } }, deps);
    if (!res.ok) {
      throw new Error(`OpenAlex HTTP ${res.status} for ${sourceConfig.id || url}`);
    }
    data = await res.json();
  } catch (err) {
    if (sourceConfig.issn) {
      if (deps._meta) deps._meta.fallbackUsed = true;
      return fetchCrossrefSource(sourceConfig, settings, deps);
    }
    throw err;
  }

  if (deps._meta) deps._meta.transport = 'openalex';
  const results = Array.isArray(data?.results) ? data.results : [];

  return results.map((work) => {
    const abstract =
      typeof work.abstract === 'string' && work.abstract.trim()
        ? work.abstract.trim()
        : reconstructOpenAlexAbstract(work.abstract_inverted_index);

    const authors = Array.isArray(work.authorships)
      ? work.authorships.map((a) => a?.author?.display_name).filter(Boolean)
      : [];
    const affiliations = Array.isArray(work.authorships)
      ? [
          ...new Set(
            work.authorships
              .flatMap((a) => (Array.isArray(a?.institutions) ? a.institutions : []))
              .map((inst) => String(inst?.display_name || '').trim())
              .filter(Boolean)
          )
        ].slice(0, 4)
      : [];

    const doi = normalizeDoi(work.doi || '');
    const arxivId = normalizeArxivId(work.ids?.arxiv || '');
    const venue =
      sourceConfig.venue ||
      work.primary_location?.source?.display_name ||
      sourceConfig.name ||
      'OpenAlex';

    const paperUrl =
      work.primary_location?.landing_page_url ||
      (doi ? `https://doi.org/${doi}` : work.id || '');
    const pdfUrl =
      work.primary_location?.pdf_url ||
      work.open_access?.oa_url ||
      '';

    return normalizePaperRecord(
      {
        id: doi ? `doi:${doi}` : work.id,
        arxivId,
        doi,
        title: work.display_name || work.title || '',
        abstract,
        authors,
        affiliations,
        volume: String(work.biblio?.volume || '').trim(),
        issue: String(work.biblio?.issue || '').trim(),
        publishedAt: work.publication_date || work.created_date,
        fetchedAt: currentMs,
        venue,
        sourceId: sourceConfig.id || 'openalex',
        paperUrl,
        pdfUrl
      },
      settings,
      currentMs
    );
  });
}

function unwrapOpenReviewValue(field) {
  if (field && typeof field === 'object' && 'value' in field && !Array.isArray(field)) {
    return field.value;
  }
  return field;
}

export async function fetchOpenReviewSource(sourceConfig, settings = DEFAULT_SETTINGS, deps = {}) {
  const nowMs = deps.nowMs || defaultNowMs;
  const currentMs = nowMs();
  const limit = sourceConfig.limit || 100;

  let urlsToTry = [];
  if (sourceConfig.openReviewUrl) {
    urlsToTry = [sourceConfig.openReviewUrl];
  } else if (sourceConfig.venueId) {
    urlsToTry = [
      `https://api2.openreview.net/notes?content.venueid=${encodeURIComponent(sourceConfig.venueId)}&sort=cdate:desc&limit=${limit}`
    ];
  } else if (sourceConfig.invitationPrefix) {
    const year = new Date(currentMs).getUTCFullYear();
    urlsToTry = [
      `https://api2.openreview.net/notes?content.venueid=${encodeURIComponent(`${sourceConfig.invitationPrefix}/${year}/Conference`)}&sort=cdate:desc&limit=${limit}`,
      `https://api2.openreview.net/notes?content.venueid=${encodeURIComponent(`${sourceConfig.invitationPrefix}/${year - 1}/Conference`)}&sort=cdate:desc&limit=${limit}`,
      `https://api2.openreview.net/notes/search?term=${encodeURIComponent(sourceConfig.venue || sourceConfig.invitationPrefix)}&limit=${limit}`
    ];
  } else {
    urlsToTry = [
      `https://api2.openreview.net/notes?content.venue=${encodeURIComponent(sourceConfig.venue || 'CoRL')}&sort=cdate:desc&limit=${limit}`
    ];
  }

  let notes = [];
  try {
    for (const url of urlsToTry) {
      const res = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } }, deps);
      if (!res.ok) {
        throw new Error(`OpenReview HTTP ${res.status} for ${sourceConfig.id || url}`);
      }
      const data = await res.json();
      const candidateNotes = Array.isArray(data?.notes) ? data.notes : [];
      if (candidateNotes.length > 0) {
        notes = candidateNotes;
        break;
      }
    }
  } catch (err) {
    const fallbackQuery = sourceConfig.openAlexSearch || sourceConfig.venue;
    if (!fallbackQuery) {
      throw err;
    }
    if (deps._meta) deps._meta.fallbackUsed = true;
    return fetchOpenAlexSource(
      {
        ...sourceConfig,
        openAlexId: '',
        issn: '',
        doiPrefix: '',
        openAlexFilter: '',
        searchQuery: fallbackQuery,
        perPage: 50,
        lookbackDays: sourceConfig.lookbackDays || 365
      },
      settings,
      deps
    );
  }

  if (deps._meta) deps._meta.transport = 'openreview';
  return notes
    .map((note) => {
      const content = note.content || {};
      const title = String(unwrapOpenReviewValue(content.title) || '').trim();
      if (!title) return null;

      const abstract = String(unwrapOpenReviewValue(content.abstract) || '').trim();
      const rawAuthors = unwrapOpenReviewValue(content.authors);
      const authors = Array.isArray(rawAuthors) ? rawAuthors.map(String) : [];
      const rawPdf = unwrapOpenReviewValue(content.pdf) || '';
      const pdfUrl = rawPdf.startsWith('http')
        ? rawPdf
        : rawPdf
          ? `https://openreview.net${rawPdf.startsWith('/') ? '' : '/'}${rawPdf}`
          : `https://openreview.net/pdf?id=${note.id}`;
      const venue =
        String(unwrapOpenReviewValue(content.venue) || '').trim() ||
        sourceConfig.venue ||
        'OpenReview';
      const explicitCode = String(
        unwrapOpenReviewValue(content.code) || unwrapOpenReviewValue(content.github) || ''
      ).trim();
      const explicitProject = String(
        unwrapOpenReviewValue(content.project_page) || unwrapOpenReviewValue(content.website) || ''
      ).trim();

      return normalizePaperRecord(
        {
          id: `openreview:${note.id}`,
          title,
          abstract,
          authors,
          publishedAt: note.pdate || note.cdate || note.tcdate,
          fetchedAt: currentMs,
          venue,
          sourceId: sourceConfig.id || 'openreview',
          paperUrl: `https://openreview.net/forum?id=${note.id}`,
          pdfUrl,
          codeUrl: explicitCode,
          projectUrl: explicitProject
        },
        settings,
        currentMs
      );
    })
    .filter(Boolean);
}

export async function fetchHfDailyMap(deps = {}) {
  const url = deps.apiUrl || 'https://huggingface.co/api/daily_papers';
  const map = new Map();

  const res = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } }, deps);
  if (!res.ok) {
    throw new Error(`HF Daily HTTP ${res.status} for ${url}`);
  }

  const data = await res.json();

  const items = Array.isArray(data)
    ? data
    : Array.isArray(data?.papers)
      ? data.papers
      : Array.isArray(data?.items)
        ? data.items
        : [];

  for (const item of items) {
    const p = item?.paper || item || {};
    const arxivId = normalizeArxivId(p.id || p.arxivId || item?.id || '');
    if (!arxivId) continue;

    const rawGithub = String(p.githubRepo || item?.githubRepo || '').trim();
    const isAnon = /anonymous\.4open\.science/i.test(rawGithub);
    const githubRepo = isAnon ? '' : rawGithub;
    const anonCodeUrl = isAnon ? rawGithub : '';

    const rawStars = p.githubStars ?? item?.githubStars;
    const githubStars = typeof rawStars === 'number' && Number.isFinite(rawStars) ? rawStars : null;
    const projectPage = String(p.projectPage || item?.projectPage || '').trim();

    map.set(arxivId, {
      githubRepo,
      githubStars,
      projectPage,
      anonCodeUrl
    });
  }

  return map;
}

function enrichPapersWithHfMap(papers, hfMap, settings) {
  if (!hfMap || hfMap.size === 0) return papers;
  return papers.map((paper) => {
    if (!paper.arxivId) return paper;
    const hf = hfMap.get(paper.arxivId);
    if (!hf) return paper;

    const nextCodeUrl =
      paper.codeUrl ||
      (hf.githubRepo && !/anonymous\.4open\.science/i.test(hf.githubRepo) ? hf.githubRepo : '');
    const nextAnonCodeUrl = paper.anonCodeUrl || hf.anonCodeUrl || '';
    const nextCodeStars = paper.codeStars ?? hf.githubStars ?? null;
    const nextProjectUrl = paper.projectUrl || hf.projectPage || '';

    const updated = {
      ...paper,
      codeUrl: nextCodeUrl,
      anonCodeUrl: nextAnonCodeUrl,
      codeStars: nextCodeStars,
      projectUrl: nextProjectUrl,
      hasCode: Boolean(nextCodeUrl)
    };
    return applyPaperScore(updated, settings);
  });
}

export async function backfillMissingAbstractsS2(papers, deps = {}) {
  if (!Array.isArray(papers) || papers.length === 0) return papers || [];

  const candidates = [];
  for (let i = 0; i < papers.length; i++) {
    const p = papers[i];
    if ((!p.abstract || !p.abstract.trim()) && (p.doi || p.arxivId)) {
      const s2Id = p.doi ? `DOI:${p.doi}` : `ARXIV:${p.arxivId}`;
      candidates.push({ index: i, s2Id });
      if (candidates.length >= S2_BATCH_MAX) break;
    }
  }

  if (candidates.length === 0) return papers;

  const url =
    'https://api.semanticscholar.org/graph/v1/paper/batch?fields=abstract,externalIds,openAccessPdf,url';

  let res;
  try {
    res = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({ ids: candidates.map((c) => c.s2Id) })
      },
      deps
    );
  } catch {
    return papers;
  }

  if (!res.ok) return papers;

  let results;
  try {
    results = await res.json();
  } catch {
    return papers;
  }

  if (!Array.isArray(results)) return papers;

  const nextPapers = [...papers];
  const settings = { ...DEFAULT_SETTINGS, ...(deps.settings || {}) };

  for (let j = 0; j < candidates.length; j++) {
    const item = results[j];
    if (!item || typeof item !== 'object') continue;

    const idx = candidates[j].index;
    const orig = nextPapers[idx];
    const abstract = typeof item.abstract === 'string' ? item.abstract.trim() : '';
    const arxivFromS2 = item.externalIds?.ArXiv ? normalizeArxivId(item.externalIds.ArXiv) : '';
    const pdfFromS2 = item.openAccessPdf?.url || '';

    if (!abstract && !arxivFromS2 && !pdfFromS2) continue;

    const mergedAbstract = orig.abstract || abstract;
    const extracted = extractLinks(`${orig.title}\n${mergedAbstract}`, '');
    const sanitized = sanitizeCodeLinks({
      codeUrl: orig.codeUrl || extracted.codeUrl || '',
      anonCodeUrl: orig.anonCodeUrl || extracted.anonCodeUrl || '',
      projectUrl: orig.projectUrl || extracted.projectUrl || ''
    });

    const updated = {
      ...orig,
      abstract: mergedAbstract,
      arxivId: orig.arxivId || arxivFromS2 || '',
      pdfUrl: orig.pdfUrl || pdfFromS2 || '',
      codeUrl: sanitized.codeUrl,
      anonCodeUrl: sanitized.anonCodeUrl,
      projectUrl: sanitized.projectUrl,
      hasCode: Boolean(sanitized.codeUrl)
    };

    nextPapers[idx] = applyPaperScore(updated, settings);
  }

  return nextPapers;
}

export async function fetchAllEnabledSources(
  settings = DEFAULT_SETTINGS,
  { fetchFn, sleepFn, nowMs, onSourceDone } = {}
) {
  const effectiveSettings = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  const enabledIds = new Set(
    Array.isArray(effectiveSettings.enabledSourceIds)
      ? effectiveSettings.enabledSourceIds
      : DEFAULT_SETTINGS.enabledSourceIds || []
  );

  const arxivState = {
    lastRequestAt: 0,
    queue: Promise.resolve()
  };

  const baseDeps = {
    fetchFn: fetchFn || globalThis.fetch,
    sleepFn: sleepFn || defaultSleep,
    nowMs: nowMs || defaultNowMs,
    arxivState,
    settings: effectiveSettings
  };

  const customRss = (effectiveSettings.customRssUrls || [])
    .map((url) => (typeof url === 'string' ? url.trim() : ''))
    .filter(Boolean)
    .map((url, idx) => ({
      id: `custom-rss-${idx + 1}`,
      name: `Custom RSS ${idx + 1}`,
      kind: 'rss',
      venue: 'Custom RSS',
      rssUrl: url
    }));

  const defaultIdsJson = JSON.stringify(DEFAULT_SETTINGS.enabledSourceIds || []);
  const passedIdsJson = JSON.stringify(settings?.enabledSourceIds || []);
  const hasCustomLegacyIds = Array.isArray(settings?.enabledSourceIds) && passedIdsJson !== defaultIdsJson;
  const hasExplicitV4 =
    (Array.isArray(settings?.journals) && settings.journals !== DEFAULT_SETTINGS.journals) ||
    (Array.isArray(settings?.arxivCategories) && settings.arxivCategories !== DEFAULT_SETTINGS.arxivCategories);

  const useV4Plan =
    (!hasCustomLegacyIds || hasExplicitV4) &&
    (Array.isArray(effectiveSettings.journals) || Array.isArray(effectiveSettings.arxivCategories));

  let hfSource = null;
  let paperSources = [];

  if (useV4Plan) {
    const journalSources = (effectiveSettings.journals || [])
      .filter((j) => j && j.enabled !== false)
      .map((j) => ({
        id: j.id || j.openAlexId || j.issn || j.name,
        name: j.name || j.venue || j.id,
        venue: j.venue || j.name || j.id,
        kind: j.rssUrl ? 'rss' : 'openalex',
        rssUrl: j.rssUrl || '',
        openAlexId: j.openAlexId || '',
        issn: j.issn || '',
        lookbackDays: j.lookbackDays || 45
      }));

    const arxivSourcesFromCats = (effectiveSettings.arxivCategories || [])
      .map((c) => String(c || '').trim())
      .filter(Boolean)
      .map((cat) => ({
        id: `arxiv-${cat.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        name: `arXiv ${cat}`,
        venue: `arXiv ${cat}`,
        kind: 'arxiv',
        query: `cat:${cat}`,
        lookbackDays: 3,
        maxResults: 50,
        rssFallbackUrl: `https://rss.arxiv.org/rss/${cat}`
      }));

    if (effectiveSettings.enableHfDaily) {
      hfSource = PRESET_SOURCES.find((s) => s.kind === 'hf-daily') || {
        id: 'hf-daily',
        kind: 'hf-daily',
        apiUrl: 'https://huggingface.co/api/daily_papers'
      };
    }

    paperSources = [...arxivSourcesFromCats, ...journalSources, ...customRss];
  } else {
    const presetEnabled = PRESET_SOURCES.filter((s) => enabledIds.has(s.id));
    hfSource = presetEnabled.find((s) => s.kind === 'hf-daily') || null;
    paperSources = [...presetEnabled.filter((s) => s.kind !== 'hf-daily'), ...customRss];
  }

  const sourceStatus = {};
  const errors = [];
  const allPapers = [];

  const hfStartMs = baseDeps.nowMs();
  const hfPromise = hfSource
    ? fetchHfDailyMap({ ...baseDeps, apiUrl: hfSource.apiUrl })
        .then((map) => {
          const endMs = baseDeps.nowMs();
          const info = {
            sourceId: hfSource.id,
            ok: true,
            count: map.size,
            error: '',
            transport: 'hf-daily',
            durationMs: Math.max(0, Math.round(endMs - hfStartMs)),
            fallbackUsed: false,
            updatedAt: new Date(endMs).toISOString()
          };
          sourceStatus[hfSource.id] = info;
          onSourceDone?.(info);
          return map;
        })
        .catch((err) => {
          const endMs = baseDeps.nowMs();
          const info = {
            sourceId: hfSource.id,
            ok: false,
            count: 0,
            error: err?.message || String(err),
            transport: 'hf-daily',
            durationMs: Math.max(0, Math.round(endMs - hfStartMs)),
            fallbackUsed: false,
            updatedAt: new Date(endMs).toISOString()
          };
          sourceStatus[hfSource.id] = info;
          errors.push({ sourceId: hfSource.id, error: info.error });
          onSourceDone?.(info);
          return new Map();
        })
    : Promise.resolve(new Map());

  const arxivSources = paperSources.filter((s) => s.kind === 'arxiv');
  const otherSources = paperSources.filter((s) => s.kind !== 'arxiv');

  async function runOneSource(src) {
    const startMs = baseDeps.nowMs();
    const meta = { fallbackUsed: false, transport: src.kind };
    const srcDeps = { ...baseDeps, _meta: meta };
    try {
      let papers = [];
      if (src.kind === 'arxiv') {
        papers = await fetchArxivSource(src, effectiveSettings, srcDeps);
      } else if (src.kind === 'rss') {
        papers = await fetchRssSource(src, effectiveSettings, srcDeps);
      } else if (src.kind === 'openalex') {
        papers = await fetchOpenAlexSource(src, effectiveSettings, srcDeps);
      } else if (src.kind === 'openreview') {
        papers = await fetchOpenReviewSource(src, effectiveSettings, srcDeps);
      }

      const endMs = baseDeps.nowMs();
      const info = {
        sourceId: src.id,
        ok: true,
        count: papers.length,
        error: '',
        transport: meta.transport || src.kind,
        durationMs: Math.max(0, Math.round(endMs - startMs)),
        fallbackUsed: meta.fallbackUsed,
        updatedAt: new Date(endMs).toISOString()
      };
      sourceStatus[src.id] = info;
      allPapers.push(...papers);
      onSourceDone?.(info);
    } catch (err) {
      const endMs = baseDeps.nowMs();
      const info = {
        sourceId: src.id,
        ok: false,
        count: 0,
        error: err?.message || String(err),
        transport: meta.transport || src.kind,
        durationMs: Math.max(0, Math.round(endMs - startMs)),
        fallbackUsed: meta.fallbackUsed,
        updatedAt: new Date(endMs).toISOString()
      };
      sourceStatus[src.id] = info;
      errors.push({ sourceId: src.id, error: info.error });
      onSourceDone?.(info);
    }
  }

  // Run arXiv sources strictly serialized; other sources in parallel with per-source isolation
  const arxivTask = (async () => {
    for (const src of arxivSources) {
      await runOneSource(src);
    }
  })();

  const otherTasks = otherSources.map((src) => runOneSource(src));

  const [hfMap] = await Promise.all([hfPromise, arxivTask, ...otherTasks]);

  let finalPapers = enrichPapersWithHfMap(allPapers, hfMap, effectiveSettings);
  finalPapers = await backfillMissingAbstractsS2(finalPapers, baseDeps);

  return {
    papers: finalPapers,
    sourceStatus,
    errors
  };
}


export async function searchPapersOnline(query, settings = DEFAULT_SETTINGS, deps = {}) {
  const trimmed = String(query || '').trim();
  if (!trimmed) {
    return { papers: [], errors: [], arXivCount: 0, openAlexCount: 0 };
  }

  const effectiveSettings = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  const nowMs = deps.nowMs || defaultNowMs;
  const currentMs = nowMs();

  const arxivUrl =
    `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(trimmed)}` +
    `&sortBy=relevance&sortOrder=descending&max_results=20`;

  const openAlexParams = new URLSearchParams({
    search: trimmed,
    sort: 'publication_date:desc',
    'per-page': '20'
  });
  const apiKey = String(effectiveSettings.openAlexApiKey || '').trim();
  if (apiKey) {
    openAlexParams.set('api_key', apiKey);
  }
  const openAlexUrl = `https://api.openalex.org/works?${openAlexParams.toString()}`;

  const arxivPromise = (async () => {
    const res = await fetchWithTimeout(
      arxivUrl,
      { headers: { Accept: 'application/atom+xml, application/xml, text/xml' } },
      { ...deps, timeoutMs: deps.arxivTimeoutMs ?? deps.timeoutMs ?? 30000 }
    );
    if (!res.ok) {
      throw new Error(`arXiv search HTTP ${res.status}`);
    }
    const xml = await res.text();
    const entries = parseAtomFeed(xml);
    return entries.map((entry) => {
      const arxivId = normalizeArxivId(entry.id || entry.link || '');
      const venue = entry.journalRef ? entry.journalRef : 'arXiv';
      const venueHistory = entry.journalRef ? ['arXiv', entry.journalRef] : ['arXiv'];
      return normalizePaperRecord(
        {
          id: arxivId ? `arxiv:${arxivId}` : entry.id,
          arxivId,
          doi: entry.doi || '',
          title: entry.title,
          abstract: entry.summary,
          authors: entry.authors,
          publishedAt: entry.published || entry.updated || currentMs,
          fetchedAt: currentMs,
          venue,
          venueHistory,
          sourceId: 'online-search',
          paperUrl: entry.link || (arxivId ? `https://arxiv.org/abs/${arxivId}` : ''),
          pdfUrl: entry.pdfLink || (arxivId ? `https://arxiv.org/pdf/${arxivId}.pdf` : ''),
          comment: entry.comment || ''
        },
        effectiveSettings,
        currentMs
      );
    });
  })();

  const openAlexPromise = (async () => {
    const res = await fetchWithTimeout(
      openAlexUrl,
      { headers: { Accept: 'application/json' } },
      { ...deps, timeoutMs: deps.openAlexTimeoutMs ?? deps.timeoutMs ?? 18000 }
    );
    if (!res.ok) {
      throw new Error(`OpenAlex search HTTP ${res.status}`);
    }
    const data = await res.json();
    if (deps._meta) deps._meta.transport = 'openalex';
  const results = Array.isArray(data?.results) ? data.results : [];
    return results.map((work) => {
      const abstract =
        typeof work.abstract === 'string' && work.abstract.trim()
          ? work.abstract.trim()
          : reconstructOpenAlexAbstract(work.abstract_inverted_index);
      const authors = Array.isArray(work.authorships)
        ? work.authorships.map((a) => a?.author?.display_name).filter(Boolean)
        : [];
      const doi = normalizeDoi(work.doi || '');
      const arxivId = normalizeArxivId(work.ids?.arxiv || '');
      const venue = work.primary_location?.source?.display_name || 'OpenAlex';
      const paperUrl =
        work.primary_location?.landing_page_url ||
        (doi ? `https://doi.org/${doi}` : work.id || '');
      const pdfUrl = work.primary_location?.pdf_url || work.open_access?.oa_url || '';

      return normalizePaperRecord(
        {
          id: doi ? `doi:${doi}` : work.id,
          arxivId,
          doi,
          title: work.display_name || work.title || '',
          abstract,
          authors,
          publishedAt: work.publication_date || work.created_date || currentMs,
          fetchedAt: currentMs,
          venue,
          sourceId: 'online-search',
          paperUrl,
          pdfUrl
        },
        effectiveSettings,
        currentMs
      );
    });
  })();

  const [arxivSettled, openAlexSettled] = await Promise.allSettled([arxivPromise, openAlexPromise]);
  const errors = [];
  const rawCombined = [];

  let arXivCount = 0;
  if (arxivSettled.status === 'fulfilled') {
    arXivCount = arxivSettled.value.length;
    rawCombined.push(...arxivSettled.value);
  } else {
    errors.push({ source: 'arxiv', error: arxivSettled.reason?.message || String(arxivSettled.reason) });
  }

  let openAlexCount = 0;
  if (openAlexSettled.status === 'fulfilled') {
    openAlexCount = openAlexSettled.value.length;
    rawCombined.push(...openAlexSettled.value);
  } else {
    errors.push({
      source: 'openalex',
      error: openAlexSettled.reason?.message || String(openAlexSettled.reason)
    });
  }

  const byKey = new Map();
  const deduped = [];

  for (const paper of rawCombined) {
    if (!paper || !paper.id) continue;
    const keys = [
      paper.id,
      paper.arxivId ? `arxiv:${paper.arxivId}` : '',
      paper.doi ? `doi:${paper.doi}` : ''
    ].filter(Boolean);

    let existingIdx = -1;
    for (const k of keys) {
      if (byKey.has(k)) {
        existingIdx = byKey.get(k);
        break;
      }
    }

    if (existingIdx === -1) {
      const idx = deduped.length;
      deduped.push(paper);
      for (const k of keys) byKey.set(k, idx);
    } else {
      const existing = deduped[existingIdx];
      deduped[existingIdx] = {
        ...existing,
        abstract: existing.abstract || paper.abstract,
        codeUrl: existing.codeUrl || paper.codeUrl,
        pdfUrl: existing.pdfUrl || paper.pdfUrl,
        projectUrl: existing.projectUrl || paper.projectUrl,
        score: Math.max(existing.score || 0, paper.score || 0),
        hasCode: Boolean(existing.codeUrl || paper.codeUrl),
        hasRealRobotSignal: Boolean(existing.hasRealRobotSignal || paper.hasRealRobotSignal)
      };
      for (const k of keys) byKey.set(k, existingIdx);
    }
  }

  return {
    papers: deduped,
    errors,
    arXivCount,
    openAlexCount
  };
}


export function cleanJatsAbstract(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let text = raw
    .replace(/<\/(jats:p|p|jats:sec|sec|jats:title|title)>/gi, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  text = decodeXmlEntities(text);
  return text.replace(/\s+/g, ' ').trim();
}

function parseCrossrefDate(item, fallbackMs) {
  const parts =
    item?.published?.['date-parts']?.[0] ||
    item?.['published-online']?.['date-parts']?.[0] ||
    item?.['published-print']?.['date-parts']?.[0];
  if (Array.isArray(parts) && parts.length > 0 && Number.isFinite(Number(parts[0]))) {
    const year = Number(parts[0]);
    const month = Number(parts[1] || 1);
    const day = Number(parts[2] || 1);
    return new Date(Date.UTC(year, Math.max(0, month - 1), day)).toISOString();
  }
  const iso = item?.created?.['date-time'] || item?.indexed?.['date-time'];
  return toIsoDate(iso, fallbackMs);
}

export async function fetchCrossrefSource(sourceConfig, settings = DEFAULT_SETTINGS, deps = {}) {
  const nowMs = deps.nowMs || defaultNowMs;
  const currentMs = nowMs();

  const rawIssn = String(sourceConfig.issn || '').trim();
  const primaryIssn = rawIssn
    .split(/[|,\s]+/)
    .map((s) => s.trim())
    .find(Boolean);

  if (!primaryIssn) {
    throw new Error(`Crossref source ${sourceConfig.id || 'unknown'} is missing ISSN`);
  }

  const rows = sourceConfig.rows || 30;
  const url = `https://api.crossref.org/journals/${encodeURIComponent(primaryIssn)}/works?rows=${rows}&sort=published&order=desc`;

  const res = await fetchWithTimeout(
    url,
    { headers: { Accept: 'application/json' } },
    { ...deps, timeoutMs: deps.timeoutMs ?? REQUEST_TIMEOUT_MS }
  );
  if (!res.ok) {
    throw new Error(`Crossref HTTP ${res.status} for ${primaryIssn}`);
  }

  const data = await res.json();
  if (deps._meta) deps._meta.transport = 'crossref';
  const items = Array.isArray(data?.message?.items) ? data.message.items : [];

  return items.map((item) => {
    const title = Array.isArray(item.title) ? item.title[0] || '' : String(item.title || '');
    const abstract = cleanJatsAbstract(item.abstract || '');
    const authors = Array.isArray(item.author)
      ? item.author
          .map((a) => [a?.given, a?.family].filter(Boolean).join(' ') || a?.name || '')
          .filter(Boolean)
      : [];
    const affiliations = Array.isArray(item.author)
      ? [
          ...new Set(
            item.author
              .flatMap((a) => (Array.isArray(a?.affiliation) ? a.affiliation : []))
              .map((aff) => String(aff?.name || '').trim())
              .filter(Boolean)
          )
        ].slice(0, 4)
      : [];
    const doi = normalizeDoi(item.DOI || '');
    const venue =
      sourceConfig.venue ||
      sourceConfig.name ||
      (Array.isArray(item['container-title']) ? item['container-title'][0] : '') ||
      'Crossref';
    const paperUrl = item.URL || (doi ? `https://doi.org/${doi}` : '');
    const pdfUrl =
      (Array.isArray(item.link)
        ? item.link.find((l) => l?.['content-type'] === 'application/pdf')?.URL
        : '') || '';

    return normalizePaperRecord(
      {
        id: doi ? `doi:${doi}` : item.URL || title,
        doi,
        title,
        abstract,
        authors,
        affiliations,
        volume: String(item.volume || '').trim(),
        issue: String(item.issue || '').trim(),
        publishedAt: parseCrossrefDate(item, currentMs),
        fetchedAt: currentMs,
        venue,
        sourceId: sourceConfig.id || 'crossref',
        paperUrl,
        pdfUrl
      },
      settings,
      currentMs
    );
  });
}

export async function searchJournalsOnline(query, settings = DEFAULT_SETTINGS, deps = {}) {
  const trimmed = String(query || '').trim();
  if (!trimmed) {
    return { results: [], errors: [] };
  }

  const effectiveSettings = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  const oaParams = new URLSearchParams({
    search: trimmed,
    'per-page': '10'
  });
  const apiKey = String(effectiveSettings.openAlexApiKey || '').trim();
  if (apiKey) {
    oaParams.set('api_key', apiKey);
  }
  const oaUrl = `https://api.openalex.org/sources?${oaParams.toString()}`;
  const crUrl = `https://api.crossref.org/journals?query=${encodeURIComponent(trimmed)}&rows=10`;

  const oaPromise = (async () => {
    const res = await fetchWithTimeout(
      oaUrl,
      { headers: { Accept: 'application/json' } },
      { ...deps, timeoutMs: deps.timeoutMs ?? 12000 }
    );
    if (!res.ok) {
      throw new Error(`OpenAlex sources HTTP ${res.status}`);
    }
    const data = await res.json();
    const items = Array.isArray(data?.results) ? data.results : [];
    return items.map((s) => {
      const openAlexId = String(s.id || '').split('/').pop() || '';
      const issnList = Array.isArray(s.issn)
        ? s.issn.filter(Boolean)
        : s.issn_l
          ? [s.issn_l]
          : [];
      return {
        id: openAlexId ? `oa-${openAlexId.toLowerCase()}` : '',
        name: String(s.display_name || '').trim(),
        issn: [...new Set(issnList)].join('|'),
        openAlexId,
        publisher: String(s.host_organization_name || '').trim(),
        worksCount: typeof s.works_count === 'number' ? s.works_count : 0,
        source: 'openalex'
      };
    });
  })();

  const crPromise = (async () => {
    const res = await fetchWithTimeout(
      crUrl,
      { headers: { Accept: 'application/json' } },
      { ...deps, timeoutMs: deps.timeoutMs ?? 12000 }
    );
    if (!res.ok) {
      throw new Error(`Crossref journals HTTP ${res.status}`);
    }
    const data = await res.json();
    const items = Array.isArray(data?.message?.items) ? data.message.items : [];
    return items.map((j) => {
      const issnList = Array.isArray(j.ISSN) ? j.ISSN.filter(Boolean) : [];
      const primaryIssn = issnList[0] || '';
      return {
        id: primaryIssn ? `issn-${primaryIssn.toLowerCase()}` : '',
        name: String(j.title || '').trim(),
        issn: [...new Set(issnList)].join('|'),
        openAlexId: '',
        publisher: String(j.publisher || '').trim(),
        worksCount: typeof j.counts?.['total-dois'] === 'number' ? j.counts['total-dois'] : 0,
        source: 'crossref'
      };
    });
  })();

  const [oaSettled, crSettled] = await Promise.allSettled([oaPromise, crPromise]);
  const errors = [];
  const rawItems = [];

  if (oaSettled.status === 'fulfilled') {
    rawItems.push(...oaSettled.value);
  } else {
    errors.push({ source: 'openalex', error: oaSettled.reason?.message || String(oaSettled.reason) });
  }

  if (crSettled.status === 'fulfilled') {
    rawItems.push(...crSettled.value);
  } else {
    errors.push({ source: 'crossref', error: crSettled.reason?.message || String(crSettled.reason) });
  }

  const keyToIdx = new Map();
  const results = [];

  for (const item of rawItems) {
    if (!item.name) continue;
    const issnTokens = String(item.issn || '')
      .split('|')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const normName = item.name.toLowerCase().replace(/\s+/g, ' ').trim();
    const lookupKeys = [...issnTokens.map((t) => `issn:${t}`), `name:${normName}`];

    let matchIdx = -1;
    for (const k of lookupKeys) {
      if (keyToIdx.has(k)) {
        matchIdx = keyToIdx.get(k);
        break;
      }
    }

    if (matchIdx === -1) {
      const idx = results.length;
      const fallbackId =
        item.id ||
        `journal-${normName.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32)}`;
      results.push({ ...item, id: fallbackId });
      for (const k of lookupKeys) keyToIdx.set(k, idx);
    } else {
      const existing = results[matchIdx];
      const mergedIssns = [
        ...new Set(
          `${existing.issn}|${item.issn}`
            .split('|')
            .map((s) => s.trim())
            .filter(Boolean)
        )
      ].join('|');
      const mergedSource =
        existing.source === item.source ? existing.source : 'openalex+crossref';
      results[matchIdx] = {
        ...existing,
        id: existing.openAlexId
          ? existing.id
          : item.openAlexId
            ? `oa-${item.openAlexId.toLowerCase()}`
            : existing.id,
        openAlexId: existing.openAlexId || item.openAlexId,
        issn: mergedIssns,
        publisher: existing.publisher || item.publisher,
        worksCount: Math.max(existing.worksCount || 0, item.worksCount || 0),
        source: mergedSource
      };
      for (const k of lookupKeys) keyToIdx.set(k, matchIdx);
    }
  }

  return { results, errors };
}
