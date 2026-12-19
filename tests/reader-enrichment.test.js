import test from 'node:test';
import assert from 'node:assert/strict';

import {
  fetchS2PaperDetail,
  fetchS2PaperRelations,
  parseArxivHtmlOutline,
  fetchAndParseArxivHtml
} from '../src/shared/reader-enrichment.js';

function makeResponse(body, { status = 200, headers = {} } = {}) {
  const textBody = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get(name) {
        return headers[name.toLowerCase()] || '';
      }
    },
    async text() {
      return textBody;
    },
    async json() {
      return typeof body === 'string' ? JSON.parse(body) : body;
    }
  };
}

test('fetchS2PaperDetail queries ARXIV then falls back to DOI, deduplicates affiliations, and sanitizes URLs', async () => {
  const calledUrls = [];
  const fetchImpl = async (url) => {
    calledUrls.push(url);
    if (url.includes('/paper/ARXIV:')) {
      return makeResponse('Not Found', { status: 404 });
    }
    if (url.includes('/paper/DOI:')) {
      return makeResponse({
        paperId: 's2-12345',
        citationCount: 42,
        influentialCitationCount: 7,
        tldr: { text: 'A concise TLDR about robotic manipulation.' },
        openAccessPdf: { url: 'javascript:alert(1)' },
        externalIds: { ArXiv: '2612.01234' },
        authors: [
          { name: 'Alice', affiliations: ['Stanford', 'MIT'] },
          { name: 'Bob', affiliations: ['MIT', 'CMU', 'Berkeley', 'ETH Zurich'] }
        ],
        abstract: 'Detailed abstract from S2.'
      });
    }
    return makeResponse({}, { status: 404 });
  };

  const detail = await fetchS2PaperDetail(
    { arxivId: '2612.01234', doi: '10.1109/lra.2026.1234', title: 'Test Paper' },
    fetchImpl
  );

  assert.equal(calledUrls.length, 2);
  assert.ok(calledUrls[0].includes('ARXIV:2612.01234'));
  assert.ok(calledUrls[1].includes('DOI:10.1109%2Flra.2026.1234'));
  assert.equal(detail.s2PaperId, 's2-12345');
  assert.equal(detail.citationCount, 42);
  assert.equal(detail.influentialCitationCount, 7);
  assert.equal(detail.tldr, 'A concise TLDR about robotic manipulation.');
  assert.equal(detail.openAccessPdfUrl, '');
  assert.equal(detail.pdfUrl, 'https://arxiv.org/pdf/2612.01234.pdf');
  assert.deepEqual(detail.affiliations, ['Stanford', 'MIT', 'CMU', 'Berkeley']);
  assert.equal(detail.abstract, 'Detailed abstract from S2.');
  assert.ok(detail.s2EnrichedAt);
});

test('fetchS2PaperRelations tolerates single-side HTTP failure', async () => {
  const fetchImpl = async (url) => {
    if (url.includes('/references')) {
      return makeResponse({
        data: [
          {
            citedPaper: {
              paperId: 'ref-1',
              title: 'Diffusion Policy',
              year: 2023,
              venue: 'RSS',
              citationCount: 900,
              externalIds: { ArXiv: '2303.04137' },
              url: 'https://www.semanticscholar.org/paper/ref-1',
              authors: [{ name: 'Cheng Chi' }]
            }
          }
        ]
      });
    }
    if (url.includes('/citations')) {
      return makeResponse('Server Error', { status: 500 });
    }
    return makeResponse({});
  };

  const rels = await fetchS2PaperRelations({ arxivId: '2612.01234' }, fetchImpl);
  assert.equal(rels.references.length, 1);
  assert.equal(rels.references[0].id, 'arxiv:2303.04137');
  assert.equal(rels.references[0].sourceId, 's2-relation');
  assert.equal(rels.citations.length, 0);
});

test('parseArxivHtmlOutline extracts sections/figures, resolves relative src, and strips XSS scripts', () => {
  const html = `<!DOCTYPE html>
  <html>
    <head><style>.x{color:red}</style><script>alert("xss")</script></head>
    <body>
      <article>
        <section>
          <h2>1 Introduction</h2>
          <p>We study bimanual manipulation.<script>evil()</script></p>
          <figure>
            <img src="extracted/2612.01234/fig1.png" alt="fig1">
            <figcaption>Figure 1: System overview.</figcaption>
          </figure>
          <figure>
            <img src="https://evil.example.com/tracker.png">
            <figcaption>Blocked external image</figcaption>
          </figure>
        </section>
        <section>
          <h3>2.1 Policy Architecture</h3>
          <p>Our policy uses flow matching &amp; tactile feedback.</p>
        </section>
        <section>
          <h2>5 Conclusion</h2>
          <p>We achieve 92% success on real hardware.</p>
        </section>
      </article>
    </body>
  </html>`;

  const outline = parseArxivHtmlOutline(html, '2612.01234');
  assert.equal(outline.arxivId, '2612.01234');
  assert.equal(outline.htmlUrl, 'https://arxiv.org/html/2612.01234');
  assert.equal(outline.sections.length, 3);
  assert.equal(outline.sections[0].title, '1 Introduction');
  assert.equal(outline.sections[0].paragraphs[0], 'We study bimanual manipulation.');
  assert.ok(!JSON.stringify(outline).includes('alert('));
  assert.ok(!JSON.stringify(outline).includes('evil('));
  assert.equal(outline.sections[1].level, 3);
  assert.equal(outline.sections[1].paragraphs[0], 'Our policy uses flow matching & tactile feedback.');
  assert.equal(outline.figures.length, 1);
  assert.equal(outline.figures[0].src, 'https://arxiv.org/html/2612.01234/extracted/2612.01234/fig1.png');
  assert.equal(outline.figures[0].caption, 'Figure 1: System overview.');
  assert.ok(outline.introExcerpt.includes('bimanual manipulation'));
  assert.ok(outline.conclusionExcerpt.includes('92% success'));
});

test('fetchAndParseArxivHtml returns unavailable on 404 or non-HTML', async () => {
  const res404 = await fetchAndParseArxivHtml('2612.01234', async () =>
    makeResponse('Not Found', { status: 404 })
  );
  assert.equal(res404.unavailable, true);
  assert.ok(res404.reason.includes('404'));

  const resPdf = await fetchAndParseArxivHtml('2612.01234', async () =>
    makeResponse('%PDF-1.5', { status: 200, headers: { 'content-type': 'application/pdf' } })
  );
  assert.equal(resPdf.unavailable, true);
});
