import { decodeXmlEntities } from './xml.js';
import { normalizeArxivId, normalizeDoi } from './scoring.js';

const S2_DETAIL_TIMEOUT_MS = 12000;
const S2_RELATIONS_TIMEOUT_MS = 12000;
const ARXIV_HTML_TIMEOUT_MS = 15000;

const S2_DETAIL_FIELDS =
  'paperId,title,citationCount,influentialCitationCount,tldr,openAccessPdf,externalIds,authors.affiliations,abstract';
const S2_REL_FIELDS_CITED =
  'citedPaper.paperId,citedPaper.title,citedPaper.year,citedPaper.venue,citedPaper.citationCount,citedPaper.externalIds,citedPaper.url,citedPaper.authors';
const S2_REL_FIELDS_CITING =
  'citingPaper.paperId,citingPaper.title,citingPaper.year,citingPaper.venue,citingPaper.citationCount,citingPaper.externalIds,citingPaper.url,citingPaper.authors';

function safeHttpUrl(raw) {
  if (!raw || typeof raw !== 'string') return '';
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    return '';
  }
  return '';
}

async function fetchWithTimeout(url, options = {}, fetchImpl = globalThis.fetch, timeoutMs = 12000) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('fetchImpl is not available');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error(`Request timed out after ${timeoutMs}ms`));
  }, timeoutMs);

  try {
    return await fetchImpl(url, {
      ...options,
      signal: controller.signal
    });
  } finally {
    clearTimeout(timer);
  }
}

function extractAffiliations(authors) {
  if (!Array.isArray(authors)) return [];
  const seen = new Set();
  const out = [];
  for (const author of authors) {
    const affs = Array.isArray(author?.affiliations) ? author.affiliations : [];
    for (const aff of affs) {
      const name = typeof aff === 'string' ? aff.trim() : String(aff?.name || '').trim();
      if (!name || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      out.push(name);
      if (out.length >= 4) return out;
    }
  }
  return out;
}

function mapS2DetailPayload(data) {
  if (!data || typeof data !== 'object') return null;
  const arxivId = normalizeArxivId(data.externalIds?.ArXiv || '');
  const openAccessPdfUrl = safeHttpUrl(data.openAccessPdf?.url || '');
  const pdfUrl = openAccessPdfUrl || (arxivId ? `https://arxiv.org/pdf/${arxivId}.pdf` : '');
  return {
    s2PaperId: String(data.paperId || ''),
    citationCount: typeof data.citationCount === 'number' ? data.citationCount : null,
    influentialCitationCount:
      typeof data.influentialCitationCount === 'number' ? data.influentialCitationCount : null,
    tldr: typeof data.tldr?.text === 'string' ? data.tldr.text.trim() : '',
    openAccessPdfUrl,
    affiliations: extractAffiliations(data.authors),
    arxivId,
    pdfUrl,
    abstract: typeof data.abstract === 'string' ? data.abstract.trim() : '',
    s2EnrichedAt: new Date().toISOString()
  };
}

export async function fetchS2PaperDetail(paper, fetchImpl = globalThis.fetch) {
  const arxivId = normalizeArxivId(paper?.arxivId || '');
  const doi = normalizeDoi(paper?.doi || '');
  const title = String(paper?.title || '').trim();

  const candidateUrls = [];
  if (arxivId) {
    candidateUrls.push(
      `https://api.semanticscholar.org/graph/v1/paper/ARXIV:${encodeURIComponent(arxivId)}?fields=${S2_DETAIL_FIELDS}`
    );
  }
  if (doi) {
    candidateUrls.push(
      `https://api.semanticscholar.org/graph/v1/paper/DOI:${encodeURIComponent(doi)}?fields=${S2_DETAIL_FIELDS}`
    );
  }

  for (const url of candidateUrls) {
    try {
      const res = await fetchWithTimeout(
        url,
        { headers: { Accept: 'application/json' } },
        fetchImpl,
        S2_DETAIL_TIMEOUT_MS
      );
      if (res.ok) {
        const data = await res.json();
        const mapped = mapS2DetailPayload(data);
        if (mapped) return mapped;
      }
    } catch {
      // Try next lookup strategy
    }
  }

  if (title) {
    const searchUrl =
      `https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(title)}` +
      `&limit=1&fields=${S2_DETAIL_FIELDS}`;
    const res = await fetchWithTimeout(
      searchUrl,
      { headers: { Accept: 'application/json' } },
      fetchImpl,
      S2_DETAIL_TIMEOUT_MS
    );
    if (!res.ok) {
      throw new Error(`S2 search HTTP ${res.status}`);
    }
    const data = await res.json();
    const first = Array.isArray(data?.data) ? data.data[0] : null;
    if (first) {
      return mapS2DetailPayload(first);
    }
  }

  throw new Error('Paper not found in Semantic Scholar');
}

function normalizeS2RelationItem(rawPaper) {
  if (!rawPaper || typeof rawPaper !== 'object') return null;
  const title = String(rawPaper.title || '').replace(/\s+/g, ' ').trim();
  if (!title) return null;

  const arxivId = normalizeArxivId(rawPaper.externalIds?.ArXiv || '');
  const doi = normalizeDoi(rawPaper.externalIds?.DOI || '');
  const s2Id = String(rawPaper.paperId || '').trim();
  const id = arxivId
    ? `arxiv:${arxivId}`
    : doi
      ? `doi:${doi}`
      : s2Id
        ? `s2:${s2Id}`
        : '';
  if (!id) return null;

  const authors = Array.isArray(rawPaper.authors)
    ? rawPaper.authors.map((a) => String(a?.name || '').trim()).filter(Boolean)
    : [];
  const year = Number(rawPaper.year);
  const publishedAt =
    Number.isFinite(year) && year > 1900 ? `${year}-01-01T00:00:00.000Z` : '';
  const paperUrl =
    safeHttpUrl(rawPaper.url || '') ||
    (arxivId ? `https://arxiv.org/abs/${arxivId}` : '') ||
    (doi ? `https://doi.org/${doi}` : '');
  const pdfUrl = arxivId ? `https://arxiv.org/pdf/${arxivId}.pdf` : '';

  return {
    id,
    title,
    authors,
    venue: String(rawPaper.venue || '').trim() || (arxivId ? 'arXiv' : 'Semantic Scholar'),
    publishedAt,
    citationCount: typeof rawPaper.citationCount === 'number' ? rawPaper.citationCount : null,
    arxivId,
    doi,
    paperUrl,
    pdfUrl,
    sourceId: 's2-relation'
  };
}

export async function fetchS2PaperRelations(paper, fetchImpl = globalThis.fetch) {
  const arxivId = normalizeArxivId(paper?.arxivId || '');
  const doi = normalizeDoi(paper?.doi || '');
  const lookupId = paper?.s2PaperId
    ? String(paper.s2PaperId).trim()
    : arxivId
      ? `ARXIV:${arxivId}`
      : doi
        ? `DOI:${doi}`
        : '';

  if (!lookupId) {
    return { references: [], citations: [] };
  }

  const encodedId = encodeURIComponent(lookupId);
  const refsUrl = `https://api.semanticscholar.org/graph/v1/paper/${encodedId}/references?limit=15&fields=${S2_REL_FIELDS_CITED}`;
  const citesUrl = `https://api.semanticscholar.org/graph/v1/paper/${encodedId}/citations?limit=15&fields=${S2_REL_FIELDS_CITING}`;

  const [refsSettled, citesSettled] = await Promise.allSettled([
    (async () => {
      const res = await fetchWithTimeout(
        refsUrl,
        { headers: { Accept: 'application/json' } },
        fetchImpl,
        S2_RELATIONS_TIMEOUT_MS
      );
      if (!res.ok) throw new Error(`S2 references HTTP ${res.status}`);
      const json = await res.json();
      const rows = Array.isArray(json?.data) ? json.data : [];
      return rows.map((r) => normalizeS2RelationItem(r?.citedPaper)).filter(Boolean);
    })(),
    (async () => {
      const res = await fetchWithTimeout(
        citesUrl,
        { headers: { Accept: 'application/json' } },
        fetchImpl,
        S2_RELATIONS_TIMEOUT_MS
      );
      if (!res.ok) throw new Error(`S2 citations HTTP ${res.status}`);
      const json = await res.json();
      const rows = Array.isArray(json?.data) ? json.data : [];
      return rows.map((r) => normalizeS2RelationItem(r?.citingPaper)).filter(Boolean);
    })()
  ]);

  return {
    references: refsSettled.status === 'fulfilled' ? refsSettled.value : [],
    citations: citesSettled.status === 'fulfilled' ? citesSettled.value : []
  };
}

function cleanHtmlText(fragment) {
  if (!fragment || typeof fragment !== 'string') return '';
  const stripped = fragment.replace(/<[^>]+>/g, ' ');
  return decodeXmlEntities(stripped).replace(/\s+/g, ' ').trim();
}

export function parseArxivHtmlOutline(html, arxivId) {
  const cleanId = normalizeArxivId(arxivId || '') || String(arxivId || '').trim();
  const baseUrl = `https://arxiv.org/html/${cleanId}/`;

  if (!html || typeof html !== 'string') {
    return {
      arxivId: cleanId,
      htmlUrl: `https://arxiv.org/html/${cleanId}`,
      sections: [],
      figures: [],
      introExcerpt: '',
      conclusionExcerpt: ''
    };
  }

  // Strip dangerous/non-content blocks first
  const sanitized = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ');

  // Extract figures
  const figures = [];
  const figRe = /<figure\b[^>]*>([\s\S]*?)<\/figure>/gi;
  let fm;
  while ((fm = figRe.exec(sanitized)) !== null) {
    const figBlock = fm[1];
    const imgMatch = figBlock.match(/<img\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/i);
    if (!imgMatch) continue;

    let resolvedSrc = '';
    try {
      const rawSrc = decodeXmlEntities(imgMatch[1]).trim();
      if (!/^javascript:/i.test(rawSrc) && !/^data:/i.test(rawSrc)) {
        const u = new URL(rawSrc, baseUrl);
        if (u.href.startsWith('https://arxiv.org/')) {
          resolvedSrc = u.href;
        }
      }
    } catch {
      resolvedSrc = '';
    }
    if (!resolvedSrc) continue;

    const capMatch = figBlock.match(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i);
    const caption = capMatch ? cleanHtmlText(capMatch[1]) : '';
    figures.push({
      id: `fig-${figures.length + 1}`,
      src: resolvedSrc,
      caption
    });
  }

  // Remove figures before extracting section paragraphs so captions don't duplicate as body paragraphs
  const withoutFigures = sanitized.replace(/<figure\b[^>]*>[\s\S]*?<\/figure>/gi, ' ');

  const headingRe = /<h([2-4])\b[^>]*>([\s\S]*?)<\/h\1>/gi;
  const headings = [];
  let hm;
  while ((hm = headingRe.exec(withoutFigures)) !== null) {
    const title = cleanHtmlText(hm[2]);
    if (!title) continue;
    headings.push({
      level: Number(hm[1]),
      title,
      start: hm.index,
      end: hm.index + hm[0].length
    });
  }

  const sections = [];
  const pRe = /<p\b[^>]*>([\s\S]*?)<\/p>/gi;

  for (let i = 0; i < headings.length; i++) {
    const curr = headings[i];
    const sliceEnd = i + 1 < headings.length ? headings[i + 1].start : withoutFigures.length;
    const bodySlice = withoutFigures.slice(curr.end, sliceEnd);

    const paragraphs = [];
    pRe.lastIndex = 0;
    let pm;
    while ((pm = pRe.exec(bodySlice)) !== null) {
      const text = cleanHtmlText(pm[1]);
      if (text) paragraphs.push(text);
    }

    sections.push({
      id: `sec-${sections.length + 1}`,
      level: curr.level,
      title: curr.title,
      paragraphs
    });
  }

  const introSec =
    sections.find((s) => /intro/i.test(s.title) && s.paragraphs.length > 0) ||
    sections.find((s) => s.paragraphs.length > 0);
  const conclusionSec =
    [...sections].reverse().find((s) => /(conclu|discuss|summary)/i.test(s.title) && s.paragraphs.length > 0) ||
    [...sections].reverse().find((s) => s !== introSec && s.paragraphs.length > 0);

  const introExcerpt = introSec ? introSec.paragraphs.join(' ').slice(0, 1200) : '';
  const conclusionExcerpt = conclusionSec ? conclusionSec.paragraphs.join(' ').slice(0, 1200) : '';

  return {
    arxivId: cleanId,
    htmlUrl: `https://arxiv.org/html/${cleanId}`,
    sections,
    figures,
    introExcerpt,
    conclusionExcerpt
  };
}

export async function fetchAndParseArxivHtml(arxivId, fetchImpl = globalThis.fetch) {
  const cleanId = normalizeArxivId(arxivId || '');
  if (!cleanId) {
    return { unavailable: true, reason: 'Invalid arXiv ID' };
  }

  const url = `https://arxiv.org/html/${cleanId}`;
  const res = await fetchWithTimeout(
    url,
    { headers: { Accept: 'text/html,application/xhtml+xml' } },
    fetchImpl,
    ARXIV_HTML_TIMEOUT_MS
  );

  if (!res.ok) {
    return { unavailable: true, reason: `HTTP ${res.status}` };
  }

  const contentType = res.headers?.get?.('content-type') || '';
  if (contentType && !/html|xml/i.test(contentType)) {
    return { unavailable: true, reason: `Unsupported content-type: ${contentType}` };
  }

  const html = await res.text();
  if (!html || !/<(article|section|h[1-4]|p)\b/i.test(html) || /No HTML for/i.test(html)) {
    return { unavailable: true, reason: 'HTML version unavailable' };
  }

  const outline = parseArxivHtmlOutline(html, cleanId);
  if (outline.sections.length === 0 && outline.figures.length === 0) {
    return { unavailable: true, reason: 'Empty HTML outline' };
  }

  return outline;
}
