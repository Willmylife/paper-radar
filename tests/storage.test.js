import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, STORAGE_KEYS } from '../src/shared/constants.js';
import {
  createMemoryStorageArea,
  loadAllData,
  getSettings,
  saveSettings,
  applyDomainPack,
  buildShareableConfig,
  parseImportedConfig,
  upsertPapers,
  updateUserState,
  updatePaperAiFields,
  computeUnreadBadgeCount,
  formatPaperMarkdown,
  formatPaperBibtex,
  exportStarredMarkdown,
  rescoreAllCachedPapers,
  markPapersRead,
  upsertSinglePaper,
  updatePaperEnrichment
} from '../src/shared/storage.js';

function installMockChromeStorage(initial = {}) {
  const area = createMemoryStorageArea(initial);
  globalThis.chrome = { storage: { local: area } };
  return area;
}

test('upsertPapers deduplicates, never overwrites userStateById, and never prunes starred papers', async () => {
  const now = Date.now();
  const oldTs = now - 120 * 24 * 60 * 60 * 1000;
  const recentTs = now - 2 * 24 * 60 * 60 * 1000;

  installMockChromeStorage({
    [STORAGE_KEYS.PAPERS]: {
      'old-starred': {
        id: 'old-starred',
        title: 'Old Starred VLA Paper',
        score: 8,
        publishedAt: oldTs,
        venue: 'arXiv cs.RO'
      },
      'old-unstarred': {
        id: 'old-unstarred',
        title: 'Old Unstarred Paper',
        score: 5,
        publishedAt: oldTs,
        venue: 'arXiv cs.RO'
      }
    },
    [STORAGE_KEYS.USER_STATE]: {
      'old-starred': { starred: true, read: true, note: 'Important baseline' }
    }
  });

  const res = await upsertPapers(
    [
      {
        id: 'recent-1',
        title: 'New Humanoid Loco-Manipulation',
        score: 7,
        publishedAt: recentTs,
        venue: 'IEEE RA-L',
        sourceIds: ['ieee-ral']
      }
    ],
    { ...DEFAULT_SETTINGS, pruneDays: 90 }
  );

  assert.equal(res.added, 1);
  assert.equal(res.pruned, 1);

  const all = await loadAllData();
  assert.ok(all.papersById['old-starred'], 'Starred old paper must not be pruned');
  assert.equal(all.papersById['old-unstarred'], undefined, 'Unstarred old paper should be pruned');
  assert.ok(all.papersById['recent-1']);
  assert.equal(all.userStateById['old-starred'].note, 'Important baseline');
});

test('updateUserState, updatePaperAiFields, saveSettings, badge count, and exportStarredMarkdown', async () => {
  const now = Date.now();
  installMockChromeStorage();

  await saveSettings({ inboxScoreThreshold: 5 });
  await upsertPapers([
    {
      id: 'p1',
      title: 'Dexterous Manipulation with Diffusion Policy',
      abstract: 'Real robot experiments.',
      authors: ['Alice', 'Bob'],
      score: 7,
      publishedAt: now - 3600_000,
      venue: 'CoRL',
      paperUrl: 'https://openreview.net/forum?id=p1',
      codeUrl: 'https://github.com/org/p1',
      codeStars: 42
    },
    {
      id: 'p2',
      title: 'Another Humanoid Paper',
      score: 6,
      publishedAt: now - 3600_000,
      venue: 'arXiv cs.RO'
    }
  ]);

  let all = await loadAllData();
  assert.equal(computeUnreadBadgeCount(all.papersById, all.userStateById, all.settings, now), 2);

  await updateUserState('p1', { read: true, starred: true, note: 'Ask about action chunking' });
  await updatePaperAiFields('p1', { aiScore: 9, aiReason: 'Strong hardware eval' });

  all = await loadAllData();
  assert.equal(computeUnreadBadgeCount(all.papersById, all.userStateById, all.settings, now), 1);
  assert.equal(all.papersById['p1'].aiScore, 9);

  const md = exportStarredMarkdown(all.papersById, all.userStateById);
  assert.match(md, /Dexterous Manipulation with Diffusion Policy/);
  assert.match(md, /Ask about action chunking/);
  assert.match(md, /★42/);
});

test('upsertPapers handles QUOTA_BYTES by aggressively pruning unstarred papers', async () => {
  const now = Date.now();
  const baseArea = createMemoryStorageArea();
  let failOnce = true;
  globalThis.chrome = {
    storage: {
      local: {
        get: (k) => baseArea.get(k),
        remove: (k) => baseArea.remove(k),
        set: async (obj) => {
          if (failOnce && obj[STORAGE_KEYS.PAPERS]) {
            failOnce = false;
            throw new Error('QUOTA_BYTES quota exceeded');
          }
          return baseArea.set(obj);
        }
      }
    }
  };

  const incoming = Array.from({ length: 10 }, (_, i) => ({
    id: `p-${i}`,
    title: `Paper ${i}`,
    score: 5,
    publishedAt: now - i * 1000,
    venue: 'arXiv cs.RO'
  }));

  const res = await upsertPapers(incoming, { ...DEFAULT_SETTINGS, maxUnstarredPapers: 12 });
  assert.ok(res.total <= 4);
});

test('formatPaperMarkdown handles invalid publishedAt without throwing and includes V2 AI fields', () => {
  const md = formatPaperMarkdown(
    {
      id: 'bad-date',
      title: 'Robust Date Handling',
      aiTitleZh: '稳健日期处理',
      aiOneLiner: '用真机验证了抗干扰策略。',
      aiActionTag: '值得复现',
      publishedAt: 'not-a-valid-date',
      venue: 'CoRL',
      score: 5
    },
    {
      aiSummary: {
        baselineGap: '传统方法易受延迟影响',
        architectureIO: '图像+本体感知输入',
        hardwareBenchmarks: 'Franka 真机',
        codeCritique: '代码已开源'
      }
    }
  );
  assert.match(md, /Unknown date/);
  assert.match(md, /稳健日期处理/);
  assert.match(md, /值得复现/);
  assert.match(md, /用真机验证了抗干扰策略/);
  assert.match(md, /传统方法易受延迟影响/);
});

test('computeUnreadBadgeCount only counts unread papers inside Top-10 briefing', () => {
  const now = Date.now();
  const papersById = {};
  // 5 VLA papers -> only top 2 are in Top-10 briefing
  for (let i = 0; i < 5; i++) {
    papersById[`vla-${i}`] = {
      id: `vla-${i}`,
      title: `VLA Manipulation ${i}`,
      score: 5 + i,
      publishedAt: now - 1000
    };
  }
  const count = computeUnreadBadgeCount(papersById, {}, DEFAULT_SETTINGS, now);
  assert.equal(count, 2);
});

test('V4 migration, applyDomainPack, buildShareableConfig, parseImportedConfig, and readingMode markdown', async () => {
  // V3 -> V4 migration sets onboardingCompleted: true for existing non-empty settings
  installMockChromeStorage({
    [STORAGE_KEYS.SETTINGS]: {
      refreshHours: 12,
      openAlexApiKey: 'secret-oa-key',
      llm: { enabled: true, apiKey: 'sk-secret-llm', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' }
    }
  });
  const migrated = await getSettings();
  assert.equal(migrated.onboardingCompleted, true);
  assert.equal(migrated.refreshHours, 12);
  assert.equal(migrated.llm.apiKey, 'sk-secret-llm');

  // applyDomainPack preserves llm, openAlexApiKey, refreshHours, theme
  const switched = applyDomainPack('biomed', { ...migrated, theme: 'dark' });
  assert.equal(switched.activePackId, 'biomed');
  assert.equal(switched.readingMode, 'academic-research');
  assert.equal(switched.enableHfDaily, false);
  assert.equal(switched.llm.apiKey, 'sk-secret-llm');
  assert.equal(switched.openAlexApiKey, 'secret-oa-key');
  assert.equal(switched.theme, 'dark');
  assert.equal(switched.refreshHours, 12);

  // buildShareableConfig NEVER leaks openAlexApiKey or llm
  const shared = buildShareableConfig(switched);
  assert.equal(shared.openAlexApiKey, undefined);
  assert.equal(shared.llm, undefined);
  assert.equal(shared.activePackId, 'biomed');

  // parseImportedConfig strips injected secrets and unsafe URLs
  const parsed = parseImportedConfig(
    JSON.stringify({
      activePackId: 'llm-nlp',
      readingMode: 'industry-brief',
      openAlexApiKey: 'evil-key',
      apiKey: 'evil-key-2',
      llm: { apiKey: 'evil-llm' },
      customRssUrls: ['https://example.com/rss.xml', 'javascript:alert(1)'],
      journals: [{ name: 'TACL', issn: '2307-387X', rssUrl: 'javascript:alert(2)' }]
    })
  );
  assert.equal(parsed.openAlexApiKey, undefined);
  assert.equal(parsed.apiKey, undefined);
  assert.equal(parsed.llm, undefined);
  assert.deepEqual(parsed.customRssUrls, ['https://example.com/rss.xml']);
  assert.equal(parsed.journals[0].rssUrl, undefined);

  // formatPaperMarkdown uses readingMode labels
  const md = formatPaperMarkdown(
    { id: 'p-bio', title: 'Protein Design', venue: 'Nature', score: 8 },
    { aiSummary: { baselineGap: '结构预测精度不足' } },
    { readingMode: 'academic-research' }
  );
  assert.match(md, /AI 科研精读卡/);
  assert.match(md, /研究问题与动机: 结构预测精度不足/);
});

test('V4.1 rescoreAllCachedPapers, markPapersRead, and formatPaperBibtex', async () => {
  installMockChromeStorage({
    [STORAGE_KEYS.PAPERS]: {
      'p-1': {
        id: 'p-1',
        title: 'De novo protein design with RFdiffusion',
        abstract: 'Structural biology benchmark.',
        venue: 'Nature',
        score: 2,
        bucketId: 'vla-general',
        aiScore: 9,
        aiTitleZh: '蛋白质从头设计',
        aiOneLiner: '用扩散模型设计蛋白。',
        aiActionTag: '值得复现',
        publishedAt: '2025-02-01T00:00:00Z'
      }
    },
    [STORAGE_KEYS.USER_STATE]: {
      'p-1': { starred: true, read: false, note: 'Keep this note' }
    }
  });

  const biomedSettings = applyDomainPack('biomed', DEFAULT_SETTINGS);
  const rescoreRes = await rescoreAllCachedPapers(biomedSettings);
  assert.equal(rescoreRes.updatedCount, 1);

  let all = await loadAllData();
  assert.ok(all.papersById['p-1'].score >= 6);
  assert.equal(all.papersById['p-1'].bucketId, 'protein-ai');
  assert.equal(all.papersById['p-1'].aiScore, 9);
  assert.equal(all.papersById['p-1'].aiTitleZh, '蛋白质从头设计');
  assert.equal(all.userStateById['p-1'].note, 'Keep this note');
  assert.equal(all.userStateById['p-1'].read, false);

  const readRes = await markPapersRead(['p-1']);
  assert.equal(readRes.markedCount, 1);
  all = await loadAllData();
  assert.equal(all.userStateById['p-1'].read, true);
  assert.equal(all.userStateById['p-1'].starred, true);
  assert.equal(all.userStateById['p-1'].note, 'Keep this note');

  const journalBib = formatPaperBibtex({
    title: 'Fast & Exact Control_v2: 100% Real-World #1',
    authors: ['Alice Zhang', 'Bob Li'],
    venue: 'IEEE RA-L',
    doi: '10.1109/LRA.2025.001',
    paperUrl: 'https://ieeexplore.ieee.org/document/1',
    publishedAt: '2025-02-10T00:00:00Z'
  });
  assert.match(journalBib, /^@article\{zhang2025fast,/);
  assert.match(journalBib, /Fast \\& Exact Control\\_v2: 100\\% Real-World \\#1/);
  assert.match(journalBib, /author = \{Alice Zhang and Bob Li\}/);
  assert.match(journalBib, /journal = \{IEEE RA-L\}/);
  assert.match(journalBib, /doi = \{10\.1109\/LRA\.2025\.001\}/);

  const arxivBib = formatPaperBibtex({
    title: 'A Survey of Vision-Language-Action Models',
    authors: ['Jane Doe'],
    venue: 'arXiv cs.RO',
    arxivId: '2501.12345',
    paperUrl: 'https://arxiv.org/abs/2501.12345',
    publishedAt: '2025-01-15T00:00:00Z'
  });
  assert.match(arxivBib, /^@misc\{doe2025survey,/);
  assert.match(arxivBib, /eprint = \{2501\.12345\}/);
  assert.match(arxivBib, /archivePrefix = \{arXiv\}/);
});

test('V5 bidirectional status sync, to-read prune protection, upsertSinglePaper, and updatePaperEnrichment', async () => {
  const now = Date.now();
  const veryOld = now - 150 * 24 * 60 * 60 * 1000;

  installMockChromeStorage({
    [STORAGE_KEYS.PAPERS]: {
      'old-toread': {
        id: 'old-toread',
        title: 'Old To-Read Paper',
        score: 7,
        publishedAt: veryOld,
        venue: 'arXiv cs.RO'
      }
    },
    [STORAGE_KEYS.USER_STATE]: {
      'old-toread': { status: 'to-read', read: false, starred: false }
    }
  });

  // Bidirectional status sync
  let u = await updateUserState('p-sync', { status: 'done' });
  assert.equal(u.status, 'done');
  assert.equal(u.read, true);

  u = await updateUserState('p-sync', { status: 'to-read' });
  assert.equal(u.status, 'to-read');
  assert.equal(u.read, false);

  u = await updateUserState('p-sync', { read: false });
  assert.equal(u.status, 'to-read');

  // markPapersRead sets status: 'done' and read: true
  await markPapersRead(['p-sync']);
  let all = await loadAllData();
  assert.equal(all.userStateById['p-sync'].status, 'done');
  assert.equal(all.userStateById['p-sync'].read, true);

  // upsertPapers protects status === 'to-read' from pruning
  const pruneRes = await upsertPapers(
    [{ id: 'new-1', title: 'New Paper', score: 6, publishedAt: now, venue: 'arXiv cs.RO' }],
    { ...DEFAULT_SETTINGS, pruneDays: 90 }
  );
  assert.equal(pruneRes.pruned, 0);
  all = await loadAllData();
  assert.ok(all.papersById['old-toread']);

  // upsertSinglePaper
  const singleRes = await upsertSinglePaper(
    {
      id: 'arxiv:2504.99999',
      arxivId: '2504.99999',
      title: 'Vision-Language-Action Manipulation',
      abstract: 'Real-world Franka evaluation.',
      venue: 'arXiv cs.RO',
      publishedAt: new Date(now).toISOString()
    },
    DEFAULT_SETTINGS,
    { status: 'to-read' }
  );
  assert.equal(singleRes.added, true);
  assert.equal(singleRes.paperId, 'arxiv:2504.99999');

  // updatePaperEnrichment
  const enriched = await updatePaperEnrichment('arxiv:2504.99999', {
    citationCount: 88,
    influentialCitationCount: 12,
    tldr: 'A fast VLA model.',
    affiliations: ['UC Berkeley'],
    openAccessPdfUrl: 'https://arxiv.org/pdf/2504.99999.pdf',
    s2PaperId: 's2-99999',
    s2EnrichedAt: '2025-04-10T00:00:00Z'
  });
  assert.equal(enriched.citationCount, 88);
  assert.equal(enriched.tldr, 'A fast VLA model.');
  assert.deepEqual(enriched.affiliations, ['UC Berkeley']);

  all = await loadAllData();
  assert.equal(all.userStateById['arxiv:2504.99999'].status, 'to-read');
  assert.equal(all.userStateById['arxiv:2504.99999'].read, false);
});
