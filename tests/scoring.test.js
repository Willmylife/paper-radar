import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUCKETS,
  DEFAULT_SETTINGS,
  DOMAIN_PACKS,
  READING_MODES,
  READING_STATUS,
  ARXIV_CATEGORIES,
  MSG,
  PRESET_SOURCES
} from '../src/shared/constants.js';
import {
  normalizeArxivId,
  normalizeDoi,
  normalizeTitle,
  extractLinks,
  getEffectiveTopics,
  classifyPaperBucket,
  extractPaperDigest,
  scorePaper,
  findDuplicateId,
  mergePaperRecords,
  isInboxPaper,
  selectTopBriefingPapers,
  normalizeUserReadingStatus,
  isSubscribedJournalPaper,
  getTimeBucket,
  extractPaperSignals,
  segmentAbstractSentences
} from '../src/shared/scoring.js';

test('normalizeArxivId and normalizeDoi handle URLs, prefixes, and versions', () => {
  assert.equal(normalizeArxivId('https://arxiv.org/abs/2501.12345v2'), '2501.12345');
  assert.equal(normalizeArxivId('http://arxiv.org/pdf/2501.12345v1.pdf'), '2501.12345');
  assert.equal(normalizeArxivId('arXiv:cs/0601001v1'), 'cs/0601001');
  assert.equal(normalizeArxivId('https://ieeexplore.ieee.org/document/9876543'), '');
  assert.equal(normalizeArxivId('https://example.com/2501.12345'), '');
  assert.equal(normalizeDoi('https://doi.org/10.1109/LRA.2025.12345.'), '10.1109/lra.2025.12345');
  assert.equal(normalizeDoi('DOI: 10.1126/scirobotics.abc1234'), '10.1126/scirobotics.abc1234');
});

test('extractLinks separates GitHub codeUrl from anonymous.4open.science anonCodeUrl', () => {
  const res1 = extractLinks(
    'Anonymous code at https://anonymous.4open.science/r/vla-1234 and project https://vla-test.github.io/',
    ''
  );
  assert.equal(res1.codeUrl, '');
  assert.equal(res1.anonCodeUrl, 'https://anonymous.4open.science/r/vla-1234');
  assert.equal(res1.projectUrl, 'https://vla-test.github.io/');

  const res2 = extractLinks('Official repo: https://github.com/foo/bar.', '');
  assert.equal(res2.codeUrl, 'https://github.com/foo/bar');
  assert.equal(res2.anonCodeUrl, '');
});

test('scorePaper enforces anchor requirement for Inbox >= 4 and penalizes negative keywords', () => {
  const legacySettings = { ...DEFAULT_SETTINGS, topics: undefined };
  const highPaper = scorePaper(
    {
      title: 'Diffusion Policy for Dexterous Manipulation on Franka',
      abstract: 'Real-world bimanual experiments with code at https://github.com/org/repo',
      authors: ['Stanford', 'Alice'],
      codeUrl: 'https://github.com/org/repo'
    },
    legacySettings
  );
  assert.ok(highPaper.score >= 8);
  assert.ok(highPaper.matchedTracks.includes('vla-manip'));
  assert.equal(highPaper.hasRealRobotSignal, true);
  assert.equal(highPaper.hasCode, true);

  const v4HighPaper = scorePaper(
    {
      title: 'Diffusion Policy for Robotic Manipulation on Franka',
      abstract: 'Real-world experiments with code at https://github.com/org/repo',
      authors: ['Stanford', 'Alice'],
      codeUrl: 'https://github.com/org/repo'
    },
    DEFAULT_SETTINGS
  );
  assert.ok(v4HighPaper.score >= 8);
  assert.ok(v4HighPaper.matchedTracks.includes('vla-general'));

  // Paper with method + lab + code but NO track anchor must be capped at <= 3
  const noAnchor = scorePaper(
    {
      title: 'Fast PPO Training on GPU',
      abstract: 'We evaluate PPO in simulation with https://github.com/org/ppo',
      authors: ['MIT'],
      codeUrl: 'https://github.com/org/ppo'
    },
    DEFAULT_SETTINGS
  );
  assert.ok(noAnchor.score <= 3);

  // Paper with negative keyword (drone/uav) gets -5 penalty
  const dronePaper = scorePaper(
    {
      title: 'Reinforcement Learning for Quadrotor Drone',
      abstract: 'Aerial UAV control in wind.',
      authors: ['Bob']
    },
    DEFAULT_SETTINGS
  );
  assert.ok(dronePaper.score < 4);
});

test('scorePaper supports Chinese bilingual aliases', () => {
  const zhPaper = scorePaper(
    {
      title: '基于扩散策略的机械臂灵巧手真机操作研究',
      abstract: '在实机上验证双手操作。',
      authors: ['Tsinghua']
    },
    DEFAULT_SETTINGS
  );
  assert.ok(zhPaper.score >= 4);
  assert.ok(zhPaper.matchedTracks.includes('vla-general'));
});

test('findDuplicateId matches arXiv ID, DOI, and high-Jaccard title + first author', () => {
  const existing = {
    'arxiv:2501.00001': {
      id: 'arxiv:2501.00001',
      arxivId: '2501.00001',
      doi: '',
      title: 'Generalist Vision-Language-Action Policies for Bimanual Manipulation',
      authors: ['Alice Zhang', 'Bob Li']
    }
  };

  assert.equal(
    findDuplicateId({ arxivId: 'https://arxiv.org/abs/2501.00001v2', title: 'Other' }, existing),
    'arxiv:2501.00001'
  );
  assert.equal(
    findDuplicateId(
      {
        title: 'Generalist Vision Language Action Policies for Bimanual Manipulation!',
        authors: ['Zhang, Alice', 'Carol']
      },
      existing
    ),
    'arxiv:2501.00001'
  );
  assert.equal(
    findDuplicateId(
      {
        title: 'Generalist Vision Language Action Policies for Bimanual Manipulation',
        authors: ['Different Author']
      },
      existing
    ),
    null
  );
});

test('mergePaperRecords upgrades arXiv venue to journal and preserves AI fields', () => {
  const merged = mergePaperRecords(
    {
      id: 'arxiv:2501.00001',
      venue: 'arXiv cs.RO',
      venueHistory: ['arXiv cs.RO'],
      abstract: 'Short',
      aiScore: 9,
      aiReason: 'Strong real-robot eval',
      sourceIds: ['arxiv-cs-ro']
    },
    {
      id: 'ieee:123',
      venue: 'IEEE RA-L',
      doi: '10.1109/LRA.2025.123',
      abstract: 'Much longer journal abstract with hardware details.',
      codeUrl: 'https://github.com/a/b',
      sourceIds: ['ieee-ral']
    }
  );

  assert.equal(merged.venue, 'IEEE RA-L');
  assert.deepEqual(merged.venueHistory, ['arXiv cs.RO', 'IEEE RA-L']);
  assert.equal(merged.aiScore, 9);
  assert.equal(merged.codeUrl, 'https://github.com/a/b');
  assert.equal(merged.codeStars, null);
  assert.deepEqual(merged.sourceIds, ['arxiv-cs-ro', 'ieee-ral']);
});

test('isInboxPaper respects threshold, windowDays, and hidden state', () => {
  const now = Date.parse('2025-01-10T00:00:00Z');
  const paper = { id: 'p1', score: 6, publishedAt: '2025-01-08T00:00:00Z' };
  assert.equal(isInboxPaper(paper, {}, DEFAULT_SETTINGS, now), true);
  assert.equal(isInboxPaper(paper, { hidden: true }, DEFAULT_SETTINGS, now), false);
  assert.equal(
    isInboxPaper({ id: 'p2', score: 6, publishedAt: '2024-12-01T00:00:00Z' }, {}, DEFAULT_SETTINGS, now),
    false
  );
  assert.equal(normalizeTitle('Pi-0: A VLA Model!'), 'pi 0 a vla model');
});

test('V2 BUCKETS, classifyPaperBucket, extractPaperDigest, and scorePaper integration', () => {
  assert.deepEqual(
    BUCKETS.map((b) => b.id),
    ['vla-general', 'dexterous-contact', 'loco-wbc', 'sim2real-rl', 'survey-bench']
  );
  assert.equal(DEFAULT_SETTINGS.topPerBucket, 2);
  assert.equal(DEFAULT_SETTINGS.topBriefLimit, 10);
  assert.equal(DEFAULT_SETTINGS.theme, 'system');

  assert.equal(
    classifyPaperBucket({
      title: 'A Comprehensive Survey and Benchmark of Vision-Language-Action Models',
      abstract: 'We review manipulation datasets.'
    }),
    'survey-bench'
  );
  assert.equal(
    classifyPaperBucket({
      title: 'Tactile Dexterous Hand In-Hand Manipulation',
      abstract: 'Bimanual force control for peg-in-hole assembly.'
    }),
    'dexterous-contact'
  );
  assert.equal(
    classifyPaperBucket({
      title: 'Whole-Body Control for Humanoid Loco-Manipulation',
      abstract: 'Unitree G1 bipedal gait.'
    }),
    'loco-wbc'
  );
  assert.equal(
    classifyPaperBucket({
      title: 'Domain Randomization for Sim-to-Real RL in Isaac Lab',
      abstract: 'PPO with reward shaping and system identification.'
    }),
    'sim2real-rl'
  );

  const scored = scorePaper(
    {
      title: 'OpenVLA Policy for Bimanual Robotic Manipulation',
      abstract: 'Real-world Franka experiments with sim-to-real transfer.',
      authors: ['Stanford'],
      codeUrl: 'https://github.com/org/vla'
    },
    DEFAULT_SETTINGS
  );
  assert.equal(scored.bucketId, 'vla-general');
  assert.equal(scored.digest.embodiment, '双臂机械臂');
  assert.equal(scored.digest.experimentTag, '有真机');
  assert.ok(scored.digest.methodTags.includes('VLA'));
  assert.match(scored.digest.reasonLine, /双臂机械臂/);
  assert.match(scored.digest.reasonLine, /有真机/);

  const digest = extractPaperDigest({
    title: 'Humanoid Parkour with Isaac Gym',
    abstract: 'Trained in Isaac Gym simulation.'
  });
  assert.equal(digest.embodiment, '人形机器人');
  assert.equal(digest.experimentTag, '仿真评测');
});

test('mergePaperRecords preserves V2 AI & digest fields and selectTopBriefingPapers caps per bucket & total', () => {
  const merged = mergePaperRecords(
    {
      id: 'arxiv:2501.00001',
      venue: 'arXiv cs.RO',
      abstract: 'Short',
      aiTitleZh: '双臂灵巧操作 VLA',
      aiOneLiner: '提出通用双臂操作策略。',
      aiActionTag: '值得复现',
      bucketId: 'vla-general'
    },
    {
      id: 'ieee:1',
      venue: 'IEEE RA-L',
      abstract: 'Much longer abstract about dexterous hand.',
      bucketId: 'dexterous-contact'
    }
  );
  assert.equal(merged.aiTitleZh, '双臂灵巧操作 VLA');
  assert.equal(merged.aiOneLiner, '提出通用双臂操作策略。');
  assert.equal(merged.aiActionTag, '值得复现');
  assert.equal(merged.bucketId, 'dexterous-contact');

  const now = Date.parse('2025-02-10T00:00:00Z');
  const papersById = {};
  // Create 4 VLA papers (no bucketId cached, testing dynamic V1 compatibility) and 3 Loco papers
  for (let i = 0; i < 4; i++) {
    papersById[`vla-${i}`] = {
      id: `vla-${i}`,
      title: `VLA Manipulation ${i}`,
      score: 5 + i,
      hasCode: i === 3,
      hasRealRobotSignal: i === 3,
      publishedAt: now - i * 3600_000
    };
  }
  for (let i = 0; i < 3; i++) {
    papersById[`loco-${i}`] = {
      id: `loco-${i}`,
      title: `Humanoid Whole-Body Control ${i}`,
      score: 6 + i,
      publishedAt: now - i * 3600_000
    };
  }

  const res = selectTopBriefingPapers(papersById, {}, DEFAULT_SETTINGS, now);
  assert.equal(res.allInboxPapers.length, 7);
  assert.equal(res.topPapers.length, 4);
  assert.equal(res.overflowCount, 3);
  assert.equal(res.groupedTop.length, 2);
  assert.equal(res.groupedTop[0].bucket.id, 'vla-general');
  assert.equal(res.groupedTop[0].papers[0].id, 'vla-3');
  assert.equal(res.groupedTop[0].totalInBucket, 4);
  assert.equal(res.usedExpandedWindow, false);
});

test('V2.1 journalInboxWindowDays (45d) vs arXiv (7d) and selectTopBriefingPapers backfill', () => {
  assert.equal(MSG.SEARCH_ONLINE, 'SEARCH_ONLINE');
  assert.equal(DEFAULT_SETTINGS.journalInboxWindowDays, 45);
  assert.equal(PRESET_SOURCES.find((s) => s.id === 'corl').enabledByDefault, false);

  const now = Date.parse('2025-03-01T00:00:00Z');
  const twentyDaysAgo = new Date(now - 20 * 24 * 60 * 60 * 1000).toISOString();
  const eightyDaysAgo = new Date(now - 80 * 24 * 60 * 60 * 1000).toISOString();

  const ralPaper = { id: 'ral-20d', venue: 'IEEE RA-L', score: 6, publishedAt: twentyDaysAgo };
  const arxivPaper = { id: 'arxiv-20d', venue: 'arXiv cs.RO', score: 6, publishedAt: twentyDaysAgo };

  assert.equal(isInboxPaper(ralPaper, {}, DEFAULT_SETTINGS, now), true);
  assert.equal(isInboxPaper(arxivPaper, {}, DEFAULT_SETTINGS, now), false);

  // When 7-day arXiv inbox is empty, selectTopBriefingPapers backfills from older qualified papers
  const oldArxivOnly = {
    'old-1': {
      id: 'old-1',
      title: 'VLA Manipulation Policy',
      venue: 'arXiv cs.RO',
      score: 7,
      publishedAt: twentyDaysAgo
    },
    'old-2': {
      id: 'old-2',
      title: 'Humanoid Whole-Body Control',
      venue: 'arXiv cs.RO',
      score: 6,
      publishedAt: eightyDaysAgo
    },
    'low-1': {
      id: 'low-1',
      title: 'Low score paper',
      venue: 'arXiv cs.RO',
      score: 2,
      publishedAt: now - 1000
    }
  };

  const backfillRes = selectTopBriefingPapers(oldArxivOnly, {}, DEFAULT_SETTINGS, now);
  assert.equal(backfillRes.usedExpandedWindow, true);
  assert.equal(backfillRes.topPapers.length, 2);
  assert.deepEqual(
    backfillRes.topPapers.map((p) => p.id).sort(),
    ['old-1', 'old-2']
  );
});

test('V4 generic discipline scoring, blank mode, and dynamic topic grouping', () => {
  assert.equal(MSG.SEARCH_JOURNALS, 'SEARCH_JOURNALS');
  assert.equal(ARXIV_CATEGORIES.length, 16);
  assert.equal(Object.keys(READING_MODES).length, 3);
  assert.equal(DOMAIN_PACKS.length, 5);

  const biomedPack = DOMAIN_PACKS.find((p) => p.id === 'biomed');
  const bioSettings = {
    ...DEFAULT_SETTINGS,
    activePackId: biomedPack.id,
    topics: biomedPack.topics,
    negativeKeywords: biomedPack.negativeKeywords,
    labWhitelist: biomedPack.labWhitelist
  };

  const bioScored = scorePaper(
    {
      title: 'De novo protein design with RFdiffusion',
      abstract: 'We evaluate structural biology protein folding benchmarks.',
      authors: ['Broad Institute'],
      venue: 'Nature'
    },
    bioSettings
  );
  assert.ok(bioScored.score >= 6);
  assert.equal(bioScored.bucketId, 'protein-ai');
  assert.equal(bioScored.digest.topicName, '蛋白分子');
  assert.doesNotMatch(bioScored.digest.reasonLine, /具身/);

  // Blank mode (topics: []) gives base score 4 and 'general' bucket
  const blankSettings = { ...DEFAULT_SETTINGS, activePackId: 'blank', topics: [] };
  assert.deepEqual(getEffectiveTopics(blankSettings), []);
  const blankScored = scorePaper(
    {
      title: 'Arbitrary Journal Article on Economics',
      abstract: 'Empirical study.',
      venue: 'Econometrica',
      publishedAt: new Date().toISOString()
    },
    blankSettings
  );
  assert.equal(blankScored.score, 4);
  assert.equal(blankScored.bucketId, 'general');

  const topBlank = selectTopBriefingPapers(
    {
      'econ-1': {
        id: 'econ-1',
        title: 'Arbitrary Journal Article on Economics',
        venue: 'Econometrica',
        score: blankScored.score,
        publishedAt: new Date().toISOString()
      }
    },
    {},
    blankSettings
  );
  assert.equal(topBlank.groupedTop[0].bucket.id, 'general');
  assert.equal(topBlank.topPapers.length, 1);
});

test('V5 constants, unmatched bucket, reading status, journal match, time bucket, signals, and abstract segmentation', () => {
  assert.equal(MSG.FETCH_PAPER_DETAIL, 'FETCH_PAPER_DETAIL');
  assert.equal(MSG.FETCH_ARXIV_HTML, 'FETCH_ARXIV_HTML');
  assert.equal(MSG.FETCH_PAPER_REFS, 'FETCH_PAPER_REFS');
  assert.equal(MSG.ADD_SINGLE_PAPER, 'ADD_SINGLE_PAPER');
  assert.deepEqual(READING_STATUS, { UNREAD: 'unread', TO_READ: 'to-read', DONE: 'done' });
  assert.deepEqual(READING_MODES['academic-research'].actionTags, ['必读精研', '方法参考', '了解即可']);

  // classifyPaperBucket returns 'unmatched' when topics exist but none match
  assert.equal(
    classifyPaperBucket(
      { title: 'Quantum Gravity in Curved Spacetime', abstract: 'Black hole thermodynamics.' },
      DEFAULT_SETTINGS
    ),
    'unmatched'
  );

  assert.equal(normalizeUserReadingStatus({}), 'unread');
  assert.equal(normalizeUserReadingStatus({ read: true }), 'done');
  assert.equal(normalizeUserReadingStatus({ status: 'to-read', read: false }), 'to-read');

  // isSubscribedJournalPaper
  assert.equal(
    isSubscribedJournalPaper({ venue: 'ieee ra-l' }, DEFAULT_SETTINGS),
    true
  );
  assert.equal(
    isSubscribedJournalPaper({ venue: 'Random Workshop' }, DEFAULT_SETTINGS),
    false
  );

  // getTimeBucket
  const now = Date.parse('2025-04-10T12:00:00Z');
  assert.equal(getTimeBucket({ publishedAt: '2025-04-10T06:00:00Z' }, now).id, 'today');
  assert.equal(getTimeBucket({ publishedAt: '2025-04-06T06:00:00Z' }, now).id, 'week');
  assert.equal(getTimeBucket({ publishedAt: '2025-03-01T06:00:00Z' }, now).id, 'earlier');

  // extractPaperSignals (max 4, no numeric score)
  const signals = extractPaperSignals(
    {
      codeStars: 1250,
      citationCount: 42,
      authors: ['Stanford'],
      hasRealRobotSignal: true,
      venue: 'IEEE RA-L'
    },
    DEFAULT_SETTINGS
  );
  assert.equal(signals.length, 4);
  assert.equal(signals[0].label, '★1.3k');
  assert.equal(signals[1].label, '被引 42');

  // segmentAbstractSentences
  assert.deepEqual(segmentAbstractSentences(''), []);
  const segs = segmentAbstractSentences(
    'Robotic manipulation faces generalization challenges. We propose a diffusion policy framework. Experiments demonstrate 92% success rate on real robots. Code is available at https://github.com/org/repo.'
  );
  assert.equal(segs.length, 4);
  assert.equal(segs[0].role, 'background');
  assert.equal(segs[1].role, 'method');
  assert.equal(segs[2].role, 'result');
  assert.equal(segs[3].role, 'code');

  // selectTopBriefingPapers with unreadOnly: true & subscribed journal bypass
  const papers = {
    'j-low': {
      id: 'j-low',
      title: 'Unmatched Topic Journal Paper',
      venue: 'IEEE RA-L',
      score: 1,
      publishedAt: '2025-04-10T08:00:00Z'
    },
    'done-p': {
      id: 'done-p',
      title: 'VLA Manipulation Policy',
      venue: 'arXiv cs.RO',
      score: 8,
      publishedAt: '2025-04-10T09:00:00Z'
    }
  };
  const states = {
    'done-p': { status: 'done', read: true }
  };
  const resUnread = selectTopBriefingPapers(papers, states, DEFAULT_SETTINGS, {
    nowMs: now,
    unreadOnly: true
  });
  assert.deepEqual(resUnread.topIds, ['j-low']);

  // mergePaperRecords preserves V5 enrichment fields
  const mergedV5 = mergePaperRecords(
    {
      id: 'doi:1',
      volume: '10',
      citationCount: 15,
      tldr: 'Short TLDR',
      s2PaperId: 's2-abc',
      s2EnrichedAt: '2025-04-01T00:00:00Z',
      affiliations: ['MIT']
    },
    {
      id: 'doi:1',
      issue: '4',
      citationCount: 20,
      openAccessPdfUrl: 'https://example.org/oa.pdf',
      affiliations: ['Stanford']
    }
  );
  assert.equal(mergedV5.volume, '10');
  assert.equal(mergedV5.issue, '4');
  assert.equal(mergedV5.citationCount, 20);
  assert.equal(mergedV5.tldr, 'Short TLDR');
  assert.equal(mergedV5.s2PaperId, 's2-abc');
  assert.equal(mergedV5.openAccessPdfUrl, 'https://example.org/oa.pdf');
  assert.deepEqual(mergedV5.affiliations, ['MIT', 'Stanford']);
});
