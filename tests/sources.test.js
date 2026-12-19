import test from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_SETTINGS } from '../src/shared/constants.js';
import {
  ARXIV_MIN_INTERVAL_MS,
  ARXIV_TIMEOUT_MS,
  fetchAllEnabledSources,
  fetchArxivSource,
  fetchRssSource,
  fetchOpenAlexSource,
  fetchOpenReviewSource,
  fetchCrossrefSource,
  fetchHfDailyMap,
  backfillMissingAbstractsS2,
  searchPapersOnline,
  searchJournalsOnline
} from '../src/background/sources.js';

const NOW_ISO = '2026-12-10T12:00:00.000Z';
const NOW_MS = Date.parse(NOW_ISO);

const ARXIV_CS_RO_XML = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
  <entry>
    <id>http://arxiv.org/abs/2612.01234v1</id>
    <updated>2026-12-10T08:00:00Z</updated>
    <published>2026-12-10T08:00:00Z</published>
    <title>DexVLA: Bimanual Dexterous Manipulation with Vision-Language-Action Diffusion Policy</title>
    <summary>We present DexVLA for bimanual robotic manipulation on real robot hardware using diffusion policy.</summary>
    <author><name>Alice Zhang</name></author>
    <author><name>Bob Li</name></author>
    <arxiv:comment>Accepted to CoRL. Code at https://anonymous.4open.science/r/dexvla-1234</arxiv:comment>
    <link href="http://arxiv.org/abs/2612.01234v1" rel="alternate" type="text/html"/>
    <link title="pdf" href="http://arxiv.org/pdf/2612.01234v1" rel="related" type="application/pdf"/>
    <category term="cs.RO"/>
  </entry>
  <entry>
    <id>http://arxiv.org/abs/2611.00001v1</id>
    <updated>2026-11-01T08:00:00Z</updated>
    <published>2026-11-01T08:00:00Z</published>
    <title>Old Paper Outside Lookback Window</title>
    <summary>Robotic manipulation from last month.</summary>
    <author><name>Old Author</name></author>
    <category term="cs.RO"/>
  </entry>
</feed>`;

const ARXIV_ML_XML = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
  <entry>
    <id>http://arxiv.org/abs/2612.05678v1</id>
    <updated>2026-12-09T10:00:00Z</updated>
    <published>2026-12-09T10:00:00Z</published>
    <title>Humanoid Whole-Body Control via Sim-to-Real Reinforcement Learning</title>
    <summary>We train a Unitree G1 humanoid for agile locomotion and whole-body control in Isaac Lab.</summary>
    <author><name>Carol Wang</name></author>
    <link href="http://arxiv.org/abs/2612.05678v1" rel="alternate" type="text/html"/>
    <category term="cs.LG"/>
  </entry>
</feed>`;

const IEEE_RAL_RSS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>IEEE Robotics and Automation Letters</title>
    <item>
      <title>Tactile Manipulation for Deformable Objects with Franka Emika</title>
      <link>https://ieeexplore.ieee.org/document/10800001/</link>
      <guid>https://ieeexplore.ieee.org/document/10800001/</guid>
      <pubDate>Tue, 09 Dec 2026 00:00:00 GMT</pubDate>
      <dc:creator>David Chen</dc:creator>
      <description>&lt;p&gt;Publication Date: 2026&lt;br/&gt;Authors: David Chen&lt;br/&gt;We propose a tactile manipulation framework for deformable object grasping on a real Franka robot. DOI: 10.1109/LRA.2026.10800001&lt;/p&gt;</description>
    </item>
  </channel>
</rss>`;

const OPENALEX_RAL_JSON = {
  results: [
    {
      id: 'https://openalex.org/W4400001234',
      doi: 'https://doi.org/10.1109/LRA.2026.9999999',
      display_name: 'Whole-Body Loco-Manipulation on Quadruped Robots',
      publication_date: '2026-12-08',
      abstract_inverted_index: {
        We: [0],
        present: [1],
        'whole-body': [2],
        'loco-manipulation': [3],
        with: [4],
        reinforcement: [5],
        learning: [6]
      },
      authorships: [{ author: { display_name: 'Eve Liu' } }],
      primary_location: {
        landing_page_url: 'https://ieeexplore.ieee.org/document/9999999/',
        pdf_url: null,
        source: { display_name: 'IEEE Robotics and Automation Letters' }
      }
    },
    {
      id: 'https://openalex.org/W4400005678',
      doi: 'https://doi.org/10.1109/LRA.2026.8888888',
      display_name: 'Contact-Rich Robotic Manipulation Policy',
      publication_date: '2026-12-07',
      abstract_inverted_index: null,
      authorships: [{ author: { display_name: 'Frank Wu' } }],
      primary_location: {
        landing_page_url: 'https://ieeexplore.ieee.org/document/8888888/',
        source: { display_name: 'IEEE Robotics and Automation Letters' }
      }
    }
  ]
};

const OPENREVIEW_CORL_JSON = {
  notes: [
    {
      id: 'corl2026xyz',
      cdate: Date.parse('2026-12-05T00:00:00Z'),
      content: {
        title: { value: 'Visuomotor Flow Matching for Dexterous Manipulation' },
        abstract: {
          value:
            'We introduce a visuomotor flow matching policy evaluated on real robot benchmarks. Code: https://github.com/embodied-lab/flow-manip'
        },
        authors: { value: ['Grace Kim', 'Henry Park'] },
        pdf: { value: '/pdf?id=corl2026xyz' },
        venue: { value: 'CoRL 2026' }
      }
    }
  ]
};

const HF_DAILY_JSON = [
  {
    paper: {
      id: '2612.01234',
      githubRepo: 'https://github.com/dexvla-team/dexvla',
      githubStars: 412,
      projectPage: 'https://dexvla-team.github.io/dexvla/'
    }
  },
  {
    paper: {
      id: '2612.05678',
      githubRepo: 'https://anonymous.4open.science/r/humanoid-anon',
      githubStars: 0,
      projectPage: ''
    }
  }
];

function makeResponse(body, { status = 200, ok = status >= 200 && status < 300 } = {}) {
  const textBody = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok,
    status,
    async text() {
      return textBody;
    },
    async json() {
      return typeof body === 'string' ? JSON.parse(body) : body;
    }
  };
}

test('fetchArxivSource enforces strict >= 3500ms serialization across arXiv requests', async () => {
  let virtualNow = NOW_MS;
  const requestTimestamps = [];
  const sleepDurations = [];
  let sawAbortSignal = false;

  const fetchFn = async (url, opts) => {
    sawAbortSignal = sawAbortSignal || opts?.signal instanceof AbortSignal;
    requestTimestamps.push(virtualNow);
    virtualNow += 120; // simulate 120ms network time
    if (url.includes('cs.RO')) {
      return makeResponse(ARXIV_CS_RO_XML);
    }
    return makeResponse(ARXIV_ML_XML);
  };

  const sleepFn = async (ms) => {
    sleepDurations.push(ms);
    virtualNow += ms;
  };

  const arxivState = { lastRequestAt: 0, queue: Promise.resolve() };
  const deps = { fetchFn, sleepFn, nowMs: () => virtualNow, arxivState };

  const [roPapers, mlPapers] = await Promise.all([
    fetchArxivSource(
      { id: 'arxiv-cs-ro', venue: 'arXiv cs.RO', query: 'cat:cs.RO', lookbackDays: 3 },
      DEFAULT_SETTINGS,
      deps
    ),
    fetchArxivSource(
      {
        id: 'arxiv-ml-robotics',
        venue: 'arXiv ML/CV',
        query: '(cat:cs.LG OR cat:cs.CV) AND robot',
        lookbackDays: 3
      },
      DEFAULT_SETTINGS,
      deps
    )
  ]);

  assert.equal(sawAbortSignal, true);
  assert.equal(requestTimestamps.length, 2);
  assert.ok(
    requestTimestamps[1] - requestTimestamps[0] >= ARXIV_MIN_INTERVAL_MS,
    `Expected >= ${ARXIV_MIN_INTERVAL_MS}ms gap, got ${requestTimestamps[1] - requestTimestamps[0]}ms`
  );
  assert.equal(sleepDurations.length, 1);
  assert.ok(sleepDurations[0] >= ARXIV_MIN_INTERVAL_MS - 120);

  // Old paper outside 3-day lookback should be filtered out
  assert.equal(roPapers.length, 1);
  assert.equal(roPapers[0].arxivId, '2612.01234');
  assert.equal(roPapers[0].anonCodeUrl, 'https://anonymous.4open.science/r/dexvla-1234');
  assert.equal(roPapers[0].codeUrl, '');

  assert.equal(mlPapers.length, 1);
  assert.equal(mlPapers[0].arxivId, '2612.05678');
  assert.ok(
    mlPapers[0].matchedTracks.includes('loco-wbc') || mlPapers[0].matchedTracks.includes('loco-rl')
  );
});

test('fetchRssSource parses IEEE RSS and falls back to single-page OpenAlex on non-200 or WAF HTML', async () => {
  const validFetch = async () => makeResponse(IEEE_RAL_RSS_XML);
  const rssPapers = await fetchRssSource(
    {
      id: 'ieee-ral',
      venue: 'IEEE RA-L',
      rssUrl: 'https://ieeexplore.ieee.org/rss/TOC7083369.XML',
      openAlexId: 'S4210169774'
    },
    DEFAULT_SETTINGS,
    { fetchFn: validFetch, nowMs: () => NOW_MS }
  );
  assert.equal(rssPapers.length, 1);
  assert.equal(rssPapers[0].doi, '10.1109/lra.2026.10800001');
  assert.equal(rssPapers[0].venue, 'IEEE RA-L');
  assert.ok(!rssPapers[0].abstract.includes('Publication Date:'));

  // Test WAF HTML fallback to OpenAlex single-page (no cursor, no api_key when empty)
  const calledUrls = [];
  const wafFetch = async (url) => {
    calledUrls.push(url);
    if (url.includes('ieeexplore.ieee.org')) {
      return makeResponse('<!DOCTYPE html><html><title>Access Denied</title><body>WAF</body></html>', {
        status: 200
      });
    }
    return makeResponse(OPENALEX_RAL_JSON);
  };

  const meta = { fallbackUsed: false };
  const fallbackPapers = await fetchRssSource(
    {
      id: 'ieee-ral',
      venue: 'IEEE RA-L',
      rssUrl: 'https://ieeexplore.ieee.org/rss/TOC7083369.XML',
      openAlexId: 'S4210169774'
    },
    { ...DEFAULT_SETTINGS, openAlexApiKey: '' },
    { fetchFn: wafFetch, nowMs: () => NOW_MS, _meta: meta }
  );

  assert.equal(meta.fallbackUsed, true);
  assert.equal(calledUrls.length, 2);
  assert.ok(calledUrls[1].includes('api.openalex.org/works'));
  assert.ok(calledUrls[1].includes('per-page=100'));
  assert.ok(!calledUrls[1].includes('cursor='));
  assert.ok(!calledUrls[1].includes('api_key='));
  assert.equal(fallbackPapers.length, 2);
  assert.equal(
    fallbackPapers[0].abstract,
    'We present whole-body loco-manipulation with reinforcement learning'
  );
  assert.equal(fallbackPapers[1].abstract, '');
});

test('fetchOpenAlexSource includes api_key when configured', async () => {
  let requestedUrl = '';
  const fetchFn = async (url) => {
    requestedUrl = url;
    return makeResponse(OPENALEX_RAL_JSON);
  };

  await fetchOpenAlexSource(
    { id: 'ijrr', venue: 'IJRR', issn: '0278-3649|1741-3176', lookbackDays: 30 },
    { ...DEFAULT_SETTINGS, openAlexApiKey: 'oa-test-key' },
    { fetchFn, nowMs: () => NOW_MS }
  );

  assert.ok(requestedUrl.includes('api_key=oa-test-key'));
  assert.ok(requestedUrl.includes('per-page=100'));
});

test('fetchOpenReviewSource parses OpenReview v2 notes', async () => {
  const fetchFn = async () => makeResponse(OPENREVIEW_CORL_JSON);
  const papers = await fetchOpenReviewSource(
    { id: 'corl', venue: 'CoRL', invitationPrefix: 'robot-learning.org/CoRL' },
    DEFAULT_SETTINGS,
    { fetchFn, nowMs: () => NOW_MS }
  );

  assert.equal(papers.length, 1);
  assert.equal(papers[0].id, 'openreview:corl2026xyz');
  assert.equal(papers[0].venue, 'CoRL 2026');
  assert.equal(papers[0].codeUrl, 'https://github.com/embodied-lab/flow-manip');
  assert.equal(papers[0].pdfUrl, 'https://openreview.net/pdf?id=corl2026xyz');
  assert.equal(papers[0].hasCode, true);
});

test('fetchHfDailyMap parses HF Daily papers and excludes anonymous.4open.science from githubRepo', async () => {
  const fetchFn = async () => makeResponse(HF_DAILY_JSON);
  const map = await fetchHfDailyMap({ fetchFn });

  assert.equal(map.size, 2);
  assert.deepEqual(map.get('2612.01234'), {
    githubRepo: 'https://github.com/dexvla-team/dexvla',
    githubStars: 412,
    projectPage: 'https://dexvla-team.github.io/dexvla/',
    anonCodeUrl: ''
  });
  assert.deepEqual(map.get('2612.05678'), {
    githubRepo: '',
    githubStars: 0,
    projectPage: '',
    anonCodeUrl: 'https://anonymous.4open.science/r/humanoid-anon'
  });
});

test('backfillMissingAbstractsS2 caps batch requests at 20 papers and re-scores backfilled papers', async () => {
  const papers = Array.from({ length: 25 }, (_, i) => ({
    id: `doi:10.1109/lra.2026.${1000 + i}`,
    arxivId: '',
    doi: `10.1109/lra.2026.${1000 + i}`,
    title: `Robotic Manipulation Paper ${i}`,
    abstract: '',
    authors: ['Tester'],
    publishedAt: NOW_ISO,
    fetchedAt: NOW_ISO,
    venue: 'IEEE RA-L',
    venueHistory: ['IEEE RA-L'],
    sourceIds: ['ieee-ral'],
    paperUrl: '',
    pdfUrl: '',
    codeUrl: '',
    codeStars: null,
    anonCodeUrl: '',
    projectUrl: '',
    score: 0,
    aiScore: null,
    aiReason: '',
    matchedTracks: [],
    matchedKeywords: [],
    hasRealRobotSignal: false,
    hasCode: false
  }));

  let sentIds = [];
  const fetchFn = async (_url, opts) => {
    const body = JSON.parse(opts.body);
    sentIds = body.ids;
    return makeResponse(
      sentIds.map((_, idx) =>
        idx === 0
          ? {
              abstract:
                'We present a vision-language-action diffusion policy for bimanual manipulation on real Franka hardware. https://github.com/test/repo',
              externalIds: { ArXiv: '2612.99999' },
              openAccessPdf: { url: 'https://arxiv.org/pdf/2612.99999.pdf' }
            }
          : null
      )
    );
  };

  const updated = await backfillMissingAbstractsS2(papers, {
    fetchFn,
    settings: DEFAULT_SETTINGS
  });

  assert.equal(sentIds.length, 20);
  assert.ok(updated[0].abstract.includes('vision-language-action'));
  assert.equal(updated[0].arxivId, '2612.99999');
  assert.equal(updated[0].codeUrl, 'https://github.com/test/repo');
  assert.ok(updated[0].score >= 4);
  assert.equal(updated[24].abstract, '');
});

test('fetchAllEnabledSources integrates HF enrichment, S2 backfill, and per-source error isolation', async () => {
  let virtualNow = NOW_MS;
  const doneEvents = [];

  const fetchFn = async (url, opts) => {
    if (url.includes('export.arxiv.org') && url.includes('cs.RO')) {
      return makeResponse(ARXIV_CS_RO_XML);
    }
    if (url.includes('export.arxiv.org') && url.includes('cs.LG')) {
      return makeResponse(ARXIV_ML_XML);
    }
    if (url.includes('ieeexplore.ieee.org/rss/TOC7083369.XML')) {
      return makeResponse('Forbidden', { status: 403 });
    }
    if (url.includes('api.openalex.org') && url.includes('S4210169774')) {
      return makeResponse(OPENALEX_RAL_JSON);
    }
    if (url.includes('ieeexplore.ieee.org/rss/TOC8860.XML')) {
      return makeResponse('Service Unavailable', { status: 503 });
    }
    if (url.includes('api.openalex.org') && url.includes('S144620930')) {
      return makeResponse('OpenAlex Down', { status: 500 });
    }
    if (url.includes('huggingface.co/api/daily_papers')) {
      return makeResponse(HF_DAILY_JSON);
    }
    if (url.includes('api.semanticscholar.org/graph/v1/paper/batch')) {
      const body = JSON.parse(opts.body);
      return makeResponse(
        body.ids.map(() => ({
          abstract: 'Backfilled contact-rich robotic manipulation abstract on real robot.'
        }))
      );
    }
    return makeResponse({ results: [], notes: [] });
  };

  const sleepFn = async (ms) => {
    virtualNow += ms;
  };

  const settings = {
    ...DEFAULT_SETTINGS,
    enabledSourceIds: ['arxiv-cs-ro', 'arxiv-ml-robotics', 'ieee-ral', 'ieee-tro', 'hf-daily']
  };

  const result = await fetchAllEnabledSources(settings, {
    fetchFn,
    sleepFn,
    nowMs: () => virtualNow,
    onSourceDone: (info) => doneEvents.push(info)
  });

  assert.equal(result.sourceStatus['arxiv-cs-ro'].ok, true);
  assert.equal(result.sourceStatus['arxiv-ml-robotics'].ok, true);
  assert.equal(result.sourceStatus['ieee-ral'].ok, true);
  assert.equal(result.sourceStatus['ieee-ral'].fallbackUsed, true);
  assert.equal(result.sourceStatus['ieee-tro'].ok, false);
  assert.equal(result.errors.length, 1);
  assert.equal(doneEvents.length, 5);

  const dexvla = result.papers.find((p) => p.arxivId === '2612.01234');
  assert.ok(dexvla);
  assert.equal(dexvla.codeUrl, 'https://github.com/dexvla-team/dexvla');
  assert.equal(dexvla.codeStars, 412);
  assert.equal(dexvla.projectUrl, 'https://dexvla-team.github.io/dexvla/');
  assert.equal(dexvla.anonCodeUrl, 'https://anonymous.4open.science/r/dexvla-1234');

  const humanoid = result.papers.find((p) => p.arxivId === '2612.05678');
  assert.ok(humanoid);
  assert.equal(humanoid.codeUrl, '');
  assert.equal(humanoid.anonCodeUrl, 'https://anonymous.4open.science/r/humanoid-anon');

  const backfilledRal = result.papers.find((p) => p.doi === '10.1109/lra.2026.8888888');
  assert.ok(backfilledRal);
  assert.ok(backfilledRal.abstract.includes('Backfilled contact-rich robotic manipulation'));
});


test('fetchOpenReviewSource avoids regex invitation, uses sort=cdate:desc, and filters empty-title notes', async () => {
  const calledUrls = [];
  const fetchFn = async (url) => {
    calledUrls.push(url);
    return makeResponse({
      notes: [
        { id: 'empty1', cdate: NOW_MS, content: { title: { value: '   ' }, abstract: { value: 'No title' } } },
        ...OPENREVIEW_CORL_JSON.notes
      ]
    });
  };

  const papers = await fetchOpenReviewSource(
    { id: 'corl', venue: 'CoRL', invitationPrefix: 'robot-learning.org/CoRL' },
    DEFAULT_SETTINGS,
    { fetchFn, nowMs: () => NOW_MS }
  );

  assert.equal(calledUrls.length, 1);
  assert.ok(!calledUrls[0].includes('.*'));
  assert.ok(calledUrls[0].includes('content.venueid=robot-learning.org%2FCoRL%2F2026%2FConference'));
  assert.ok(calledUrls[0].includes('sort=cdate%3Adesc') || calledUrls[0].includes('sort=cdate:desc'));
  assert.equal(papers.length, 1);
  assert.equal(papers[0].id, 'openreview:corl2026xyz');
});

test('fetchOpenAlexSource applies doiPrefix filter when openAlexId and issn are absent', async () => {
  let requestedUrl = '';
  const fetchFn = async (url) => {
    requestedUrl = url;
    return makeResponse({ results: [] });
  };

  await fetchOpenAlexSource(
    {
      id: 'rss-icra',
      venue: 'RSS / ICRA',
      doiPrefix: '10.15607',
      searchQuery: 'robotics manipulation',
      lookbackDays: 60
    },
    DEFAULT_SETTINGS,
    { fetchFn, nowMs: () => NOW_MS }
  );

  assert.ok(requestedUrl.includes('doi%3A10.15607%2F*') || requestedUrl.includes('doi:10.15607/*'));
});

test('fetchHfDailyMap throws on HTTP error and fetchAllEnabledSources records hf-daily failure without aborting', async () => {
  await assert.rejects(
    () => fetchHfDailyMap({ fetchFn: async () => makeResponse('Server Error', { status: 500 }) }),
    /HF Daily HTTP 500/
  );

  const fetchFn = async (url) => {
    if (url.includes('export.arxiv.org')) return makeResponse(ARXIV_CS_RO_XML);
    if (url.includes('huggingface.co/api/daily_papers')) return makeResponse('Down', { status: 502 });
    return makeResponse({ results: [] });
  };

  const result = await fetchAllEnabledSources(
    { ...DEFAULT_SETTINGS, enabledSourceIds: ['arxiv-cs-ro', 'hf-daily'] },
    { fetchFn, sleepFn: async () => {}, nowMs: () => NOW_MS }
  );

  assert.equal(result.sourceStatus['hf-daily'].ok, false);
  assert.ok(result.sourceStatus['hf-daily'].error.includes('502'));
  assert.equal(result.sourceStatus['arxiv-cs-ro'].ok, true);
  assert.equal(result.papers.length, 1);
});

test('fetchArxivSource passes arxiv:comment to scorePaper for labWhitelist matching', async () => {
  const xmlWithLabComment = ARXIV_CS_RO_XML.replace(
    '<arxiv:comment>Accepted to CoRL. Code at https://anonymous.4open.science/r/dexvla-1234</arxiv:comment>',
    '<arxiv:comment>Accepted to CoRL. Physical Intelligence lab release.</arxiv:comment>'
  );

  const fetchFn = async () => makeResponse(xmlWithLabComment);
  const papers = await fetchArxivSource(
    { id: 'arxiv-cs-ro', venue: 'arXiv cs.RO', query: 'cat:cs.RO', lookbackDays: 3 },
    DEFAULT_SETTINGS,
    { fetchFn, sleepFn: async () => {}, nowMs: () => NOW_MS, arxivState: { lastRequestAt: 0, queue: Promise.resolve() } }
  );

  assert.equal(papers.length, 1);
  assert.ok(
    papers[0].matchedKeywords.some((k) => /physical intelligence/i.test(k)),
    `Expected Physical Intelligence in matchedKeywords, got: ${JSON.stringify(papers[0].matchedKeywords)}`
  );
});


test('fetchArxivSource uses 35s timeout and falls back to rss.arxiv.org on timeout or non-200', async () => {
  assert.equal(ARXIV_TIMEOUT_MS, 35000);

  const arxivRssXml = `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/">
    <channel>
      <item>
        <title>Fallback VLA Manipulation Policy</title>
        <link>https://arxiv.org/abs/2612.77777</link>
        <guid>https://arxiv.org/abs/2612.77777</guid>
        <pubDate>Thu, 10 Dec 2026 06:00:00 GMT</pubDate>
        <dc:creator>Zoe Lin</dc:creator>
        <description>Visuomotor robotic manipulation trained on real robot trajectories.</description>
      </item>
    </channel>
  </rss>`;

  const calledUrls = [];
  const fetchFn = async (url) => {
    calledUrls.push(url);
    if (url.includes('export.arxiv.org')) {
      throw new Error('Request timed out after 35000ms');
    }
    return makeResponse(arxivRssXml);
  };

  const meta = { fallbackUsed: false };
  const papers = await fetchArxivSource(
    {
      id: 'arxiv-cs-ro',
      venue: 'arXiv cs.RO',
      query: 'cat:cs.RO',
      lookbackDays: 3,
      rssFallbackUrl: 'https://rss.arxiv.org/rss/cs.RO'
    },
    DEFAULT_SETTINGS,
    {
      fetchFn,
      sleepFn: async () => {},
      nowMs: () => NOW_MS,
      arxivState: { lastRequestAt: 0, queue: Promise.resolve() },
      _meta: meta
    }
  );

  assert.equal(meta.fallbackUsed, true);
  assert.equal(calledUrls.length, 2);
  assert.equal(calledUrls[1], 'https://rss.arxiv.org/rss/cs.RO');
  assert.equal(papers.length, 1);
  assert.equal(papers[0].arxivId, '2612.77777');
  assert.equal(papers[0].venue, 'arXiv cs.RO');
});

test('fetchOpenReviewSource falls back to OpenAlex per-page=50 on HTTP 403', async () => {
  const calledUrls = [];
  const fetchFn = async (url) => {
    calledUrls.push(url);
    if (url.includes('api2.openreview.net')) {
      return makeResponse('Forbidden', { status: 403 });
    }
    return makeResponse(OPENALEX_RAL_JSON);
  };

  const meta = { fallbackUsed: false };
  const papers = await fetchOpenReviewSource(
    {
      id: 'corl',
      venue: 'CoRL',
      invitationPrefix: 'robot-learning.org/CoRL',
      openAlexSearch: 'Conference on Robot Learning'
    },
    DEFAULT_SETTINGS,
    { fetchFn, nowMs: () => NOW_MS, _meta: meta }
  );

  assert.equal(meta.fallbackUsed, true);
  assert.equal(calledUrls.length, 2);
  assert.ok(calledUrls[1].includes('api.openalex.org/works'));
  assert.ok(calledUrls[1].includes('per-page=50'));
  assert.ok(calledUrls[1].includes('Conference+on+Robot+Learning'));
  assert.equal(papers.length, 2);
});

test('searchPapersOnline queries arXiv + OpenAlex in parallel and tolerates single-source failure', async () => {
  const fetchFn = async (url) => {
    if (url.includes('export.arxiv.org')) {
      return makeResponse('arXiv Rate Limited', { status: 429 });
    }
    if (url.includes('api.openalex.org')) {
      return makeResponse(OPENALEX_RAL_JSON);
    }
    return makeResponse({});
  };

  const res = await searchPapersOnline('robotic manipulation', DEFAULT_SETTINGS, {
    fetchFn,
    nowMs: () => NOW_MS
  });

  assert.equal(res.arXivCount, 0);
  assert.equal(res.openAlexCount, 2);
  assert.equal(res.papers.length, 2);
  assert.equal(res.errors.length, 1);
  assert.equal(res.errors[0].source, 'arxiv');
  assert.ok(res.papers[0].sourceIds.includes('online-search'));
});


test('searchJournalsOnline merges OpenAlex + Crossref results by ISSN/name and tolerates single-source failure', async () => {
  const fetchFn = async (url) => {
    if (url.includes('api.openalex.org/sources')) {
      return makeResponse({
        results: [
          {
            id: 'https://openalex.org/S137773608',
            display_name: 'Nature',
            issn: ['0028-0836', '1476-4687'],
            host_organization_name: 'Nature Portfolio',
            works_count: 420000
          }
        ]
      });
    }
    if (url.includes('api.crossref.org/journals')) {
      return makeResponse({
        message: {
          items: [
            {
              title: 'Nature',
              ISSN: ['0028-0836', '1476-4687'],
              publisher: 'Springer Nature',
              counts: { 'total-dois': 430000 }
            },
            {
              title: 'Nature Biotechnology',
              ISSN: ['1087-0156'],
              publisher: 'Springer Nature',
              counts: { 'total-dois': 18000 }
            }
          ]
        }
      });
    }
    return makeResponse({});
  };

  const merged = await searchJournalsOnline('Nature', DEFAULT_SETTINGS, { fetchFn });
  assert.equal(merged.errors.length, 0);
  assert.equal(merged.results.length, 2);
  assert.equal(merged.results[0].openAlexId, 'S137773608');
  assert.equal(merged.results[0].source, 'openalex+crossref');
  assert.equal(merged.results[0].worksCount, 430000);
  assert.equal(merged.results[1].name, 'Nature Biotechnology');
  assert.equal(merged.results[1].issn, '1087-0156');

  // Single-source failure tolerance
  const partial = await searchJournalsOnline('Nature', DEFAULT_SETTINGS, {
    fetchFn: async (url) => {
      if (url.includes('api.openalex.org/sources')) return makeResponse('Err', { status: 503 });
      return fetchFn(url);
    }
  });
  assert.equal(partial.errors.length, 1);
  assert.equal(partial.errors[0].source, 'openalex');
  assert.equal(partial.results.length, 2);
});

test('fetchCrossrefSource strips JATS XML tags from abstract and normalizes metadata', async () => {
  const fetchFn = async (url) => {
    assert.ok(url.includes('https://api.crossref.org/journals/0028-0836/works'));
    return makeResponse({
      message: {
        items: [
          {
            DOI: '10.1038/s41586-026-00001-x',
            title: ['Protein Structure Design with Diffusion'],
            abstract:
              '<jats:title>Abstract</jats:title><jats:p>We present <jats:italic>BioDiff</jats:italic> for protein design.</jats:p>',
            author: [{ given: 'Jane', family: 'Doe' }],
            published: { 'date-parts': [[2026, 12, 1]] },
            'container-title': ['Nature'],
            URL: 'https://www.nature.com/articles/s41586-026-00001-x'
          }
        ]
      }
    });
  };

  const papers = await fetchCrossrefSource(
    { id: 'nature', name: 'Nature', venue: 'Nature', issn: '0028-0836|1476-4687' },
    DEFAULT_SETTINGS,
    { fetchFn, nowMs: () => NOW_MS }
  );

  assert.equal(papers.length, 1);
  assert.equal(papers[0].doi, '10.1038/s41586-026-00001-x');
  assert.equal(papers[0].abstract, 'Abstract We present BioDiff for protein design.');
  assert.deepEqual(papers[0].authors, ['Jane Doe']);
  assert.equal(papers[0].venue, 'Nature');
});

test('fetchOpenAlexSource falls back to Crossref on HTTP 403 when issn is present', async () => {
  const calledUrls = [];
  const fetchFn = async (url) => {
    calledUrls.push(url);
    if (url.includes('api.openalex.org/works')) {
      return makeResponse('Forbidden', { status: 403 });
    }
    return makeResponse({
      message: {
        items: [
          {
            DOI: '10.1038/s41586-026-00002-y',
            title: ['CRISPR Base Editing Benchmark'],
            abstract: '<jats:p>A clinical CRISPR benchmark.</jats:p>',
            author: [{ given: 'John', family: 'Smith' }],
            published: { 'date-parts': [[2026, 12, 2]] },
            URL: 'https://www.nature.com/articles/s41586-026-00002-y'
          }
        ]
      }
    });
  };

  const meta = { fallbackUsed: false };
  const papers = await fetchOpenAlexSource(
    { id: 'nature', venue: 'Nature', openAlexId: 'S137773608', issn: '0028-0836' },
    DEFAULT_SETTINGS,
    { fetchFn, nowMs: () => NOW_MS, _meta: meta }
  );

  assert.equal(meta.fallbackUsed, true);
  assert.equal(calledUrls.length, 2);
  assert.ok(calledUrls[1].includes('api.crossref.org/journals/0028-0836/works'));
  assert.equal(papers.length, 1);
  assert.equal(papers[0].doi, '10.1038/s41586-026-00002-y');
});

test('fetchAllEnabledSources supports V4 dynamic journals + arxivCategories + enableHfDaily=false', async () => {
  const qBioXml = `<?xml version="1.0" encoding="UTF-8"?>
  <feed xmlns="http://www.w3.org/2005/Atom">
    <entry>
      <id>http://arxiv.org/abs/2612.88888v1</id>
      <published>2026-12-10T07:00:00Z</published>
      <title>Single-Cell Transcriptomics Foundation Model</title>
      <summary>A foundation model for single-cell RNA-seq.</summary>
      <author><name>Bio Author</name></author>
      <link href="http://arxiv.org/abs/2612.88888v1" rel="alternate" type="text/html"/>
    </entry>
  </feed>`;

  let hfCalled = false;
  const fetchFn = async (url) => {
    if (url.includes('huggingface.co')) {
      hfCalled = true;
      return makeResponse([]);
    }
    if (url.includes('export.arxiv.org') && url.includes('q-bio.BM')) {
      return makeResponse(qBioXml);
    }
    if (url.includes('api.openalex.org/works')) {
      return makeResponse('Rate limited', { status: 429 });
    }
    if (url.includes('api.crossref.org/journals/0028-0836/works')) {
      return makeResponse({
        message: {
          items: [
            {
              DOI: '10.1038/s41586-026-00003-z',
              title: ['Spatial Proteomics in Tissue'],
              abstract: '<jats:p>High-throughput proteomics.</jats:p>',
              author: [{ given: 'Alice', family: 'Bio' }],
              published: { 'date-parts': [[2026, 12, 3]] }
            }
          ]
        }
      });
    }
    return makeResponse({});
  };

  const v4Settings = {
    ...DEFAULT_SETTINGS,
    journals: [
      { id: 'nature', name: 'Nature', venue: 'Nature', openAlexId: 'S137773608', issn: '0028-0836', enabled: true }
    ],
    arxivCategories: ['q-bio.BM'],
    enableHfDaily: false
  };

  const result = await fetchAllEnabledSources(v4Settings, {
    fetchFn,
    sleepFn: async () => {},
    nowMs: () => NOW_MS
  });

  assert.equal(hfCalled, false);
  assert.equal(result.sourceStatus['nature'].ok, true);
  assert.equal(result.sourceStatus['nature'].fallbackUsed, true);
  assert.equal(result.sourceStatus['arxiv-q-bio-bm'].ok, true);
  assert.equal(result.papers.length, 2);
});


test('fetchAllEnabledSources records accurate transport, durationMs, and fallbackUsed telemetry', async () => {
  let virtualNow = NOW_MS;

  const arxivRssXml = `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/">
    <channel>
      <item>
        <title>RSS Fallback Paper</title>
        <link>https://arxiv.org/abs/2612.11111</link>
        <guid>https://arxiv.org/abs/2612.11111</guid>
        <pubDate>Thu, 10 Dec 2026 06:00:00 GMT</pubDate>
        <description>Visuomotor manipulation.</description>
      </item>
    </channel>
  </rss>`;

  const fetchFn = async (url) => {
    virtualNow += 45;
    if (url.includes('export.arxiv.org')) {
      return makeResponse('Timeout', { status: 504 });
    }
    if (url.includes('rss.arxiv.org')) {
      return makeResponse(arxivRssXml);
    }
    if (url.includes('ieeexplore.ieee.org/rss/TOC7083369.XML')) {
      return makeResponse(IEEE_RAL_RSS_XML);
    }
    if (url.includes('api.openalex.org/works')) {
      return makeResponse('Rate limited', { status: 429 });
    }
    if (url.includes('api.crossref.org/journals/0028-0836/works')) {
      return makeResponse({
        message: {
          items: [
            {
              DOI: '10.1038/s41586-026-00009-x',
              title: ['Telemetry Crossref Paper'],
              abstract: '<jats:p>Abstract text.</jats:p>',
              published: { 'date-parts': [[2026, 12, 9]] }
            }
          ]
        }
      });
    }
    if (url.includes('huggingface.co/api/daily_papers')) {
      return makeResponse(HF_DAILY_JSON);
    }
    return makeResponse({ results: [] });
  };

  const settings = {
    ...DEFAULT_SETTINGS,
    journals: [
      {
        id: 'ieee-ral',
        name: 'IEEE RA-L',
        venue: 'IEEE RA-L',
        rssUrl: 'https://ieeexplore.ieee.org/rss/TOC7083369.XML',
        openAlexId: 'S4210169774',
        enabled: true
      },
      {
        id: 'nature',
        name: 'Nature',
        venue: 'Nature',
        openAlexId: 'S137773608',
        issn: '0028-0836',
        enabled: true
      }
    ],
    arxivCategories: ['cs.RO'],
    enableHfDaily: true
  };

  const result = await fetchAllEnabledSources(settings, {
    fetchFn,
    sleepFn: async (ms) => {
      virtualNow += ms;
    },
    nowMs: () => virtualNow
  });

  const ral = result.sourceStatus['ieee-ral'];
  assert.equal(ral.ok, true);
  assert.equal(ral.transport, 'rss');
  assert.equal(ral.fallbackUsed, false);
  assert.equal(Number.isInteger(ral.durationMs), true);
  assert.ok(ral.durationMs >= 0);

  const nature = result.sourceStatus['nature'];
  assert.equal(nature.ok, true);
  assert.equal(nature.transport, 'crossref');
  assert.equal(nature.fallbackUsed, true);
  assert.equal(Number.isInteger(nature.durationMs), true);
  assert.ok(nature.durationMs >= 0);

  const arxiv = result.sourceStatus['arxiv-cs-ro'];
  assert.equal(arxiv.ok, true);
  assert.equal(arxiv.transport, 'arxiv-rss');
  assert.equal(arxiv.fallbackUsed, true);
  assert.equal(Number.isInteger(arxiv.durationMs), true);
  assert.ok(arxiv.durationMs >= 0);

  const hf = result.sourceStatus['hf-daily'];
  assert.equal(hf.ok, true);
  assert.equal(hf.transport, 'hf-daily');
  assert.equal(hf.fallbackUsed, false);
  assert.equal(Number.isInteger(hf.durationMs), true);
  assert.ok(hf.durationMs >= 0);
});


test('fetchOpenAlexSource and fetchCrossrefSource preserve volume, issue, and deduplicated affiliations (max 4)', async () => {
  const oaFetch = async () =>
    makeResponse({
      results: [
        {
          id: 'https://openalex.org/W999',
          doi: 'https://doi.org/10.1109/LRA.2026.5555555',
          display_name: 'Tactile Dexterous Policy',
          publication_date: '2026-12-10',
          biblio: { volume: '11', issue: '4' },
          authorships: [
            { author: { display_name: 'A' }, institutions: [{ display_name: 'Stanford' }, { display_name: 'MIT' }] },
            { author: { display_name: 'B' }, institutions: [{ display_name: 'MIT' }, { display_name: 'CMU' }, { display_name: 'Berkeley' }, { display_name: 'ETH Zurich' }] }
          ],
          primary_location: { source: { display_name: 'IEEE RA-L' } }
        }
      ]
    });

  const oaPapers = await fetchOpenAlexSource(
    { id: 'ieee-ral', venue: 'IEEE RA-L', openAlexId: 'S4210169774' },
    DEFAULT_SETTINGS,
    { fetchFn: oaFetch, nowMs: () => NOW_MS }
  );

  assert.equal(oaPapers.length, 1);
  assert.equal(oaPapers[0].volume, '11');
  assert.equal(oaPapers[0].issue, '4');
  assert.deepEqual(oaPapers[0].affiliations, ['Stanford', 'MIT', 'CMU', 'Berkeley']);

  const crFetch = async () =>
    makeResponse({
      message: {
        items: [
          {
            DOI: '10.1038/s41586-026-00055-z',
            title: ['Nature Volume Issue Test'],
            volume: '638',
            issue: '8049',
            author: [{ given: 'Alice', family: 'Wu', affiliation: [{ name: 'Tsinghua' }] }],
            published: { 'date-parts': [[2026, 12, 5]] }
          }
        ]
      }
    });

  const crPapers = await fetchCrossrefSource(
    { id: 'nature', venue: 'Nature', issn: '0028-0836' },
    DEFAULT_SETTINGS,
    { fetchFn: crFetch, nowMs: () => NOW_MS }
  );

  assert.equal(crPapers.length, 1);
  assert.equal(crPapers[0].volume, '638');
  assert.equal(crPapers[0].issue, '8049');
  assert.deepEqual(crPapers[0].affiliations, ['Tsinghua']);
});
