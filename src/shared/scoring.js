import {
  BUCKETS,
  TRACKS,
  DOMAIN_PACKS,
  READING_STATUS,
  DEFAULT_NEGATIVE_KEYWORDS,
  DEFAULT_LAB_WHITELIST
} from './constants.js';

export function getEffectiveTopics(settings) {
  if (Array.isArray(settings?.topics)) {
    return settings.topics;
  }
  return DOMAIN_PACKS[0].topics;
}

export function normalizeArxivId(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const idPattern =
    '(\\d{4}\\.\\d{4,5}|(?:cs|math|stat|physics|quant-ph|hep-[a-z]+|cond-mat|astro-ph|gr-qc|nucl-[a-z]+|q-bio|q-fin|nlin)(?:\\.[a-z-]+)?\\/\\d{7})';

  if (/^https?:\/\//i.test(trimmed)) {
    const urlMatch = trimmed.match(
      new RegExp(`^https?:\\/\\/(?:export\\.)?arxiv\\.org\\/(?:abs|pdf)\\/${idPattern}(?:v\\d+)?(?:\\.pdf)?(?:[?#].*)?$`, 'i')
    );
    return urlMatch ? urlMatch[1].toLowerCase() : '';
  }

  const bareMatch = trimmed.match(
    new RegExp(`^(?:arxiv:)?${idPattern}(?:v\\d+)?(?:\\.pdf)?$`, 'i')
  );
  return bareMatch ? bareMatch[1].toLowerCase() : '';
}

export function normalizeDoi(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let s = raw.trim();
  s = s.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '');
  s = s.replace(/^doi:\s*/i, '');
  s = s.replace(/[.,;)\]]+$/, '');
  if (!/^10\.\d{4,9}\/\S+$/i.test(s)) return '';
  return s.toLowerCase();
}

export function normalizeTitle(title) {
  if (!title || typeof title !== 'string') return '';
  return title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\u4e00-\u9fff\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractLinks(text, extraComment = '') {
  const combined = `${text || ''} ${extraComment || ''}`;
  const urlRe = /https?:\/\/[^\s<>"')\]\}]+/gi;
  const rawUrls = combined.match(urlRe) || [];

  let codeUrl = '';
  let anonCodeUrl = '';
  let projectUrl = '';

  const skipProjectHosts = new Set([
    'arxiv.org',
    'export.arxiv.org',
    'doi.org',
    'dx.doi.org',
    'ieeexplore.ieee.org',
    'www.science.org',
    'science.org',
    'openreview.net',
    'api.openalex.org',
    'openalex.org',
    'api.semanticscholar.org',
    'www.semanticscholar.org',
    'semanticscholar.org'
  ]);

  for (const raw of rawUrls) {
    const url = raw.replace(/[.,;:!?]+$/, '');
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      continue;
    }
    const host = parsed.hostname.toLowerCase();

    if (host === 'anonymous.4open.science' || host.endsWith('.4open.science')) {
      if (!anonCodeUrl) anonCodeUrl = url;
      continue;
    }

    if (
      host === 'github.com' ||
      host === 'www.github.com' ||
      host === 'gitlab.com' ||
      host === 'gitee.com'
    ) {
      if (!codeUrl) codeUrl = url;
      continue;
    }

    if (host.endsWith('.github.io') || host === 'sites.google.com') {
      if (!projectUrl) projectUrl = url;
      continue;
    }

    if (host === 'huggingface.co' && (parsed.pathname.startsWith('/spaces/') || parsed.pathname.startsWith('/datasets/'))) {
      if (!projectUrl) projectUrl = url;
      continue;
    }

    if (!skipProjectHosts.has(host) && !projectUrl) {
      // Only treat generic URLs as projectUrl if explicitly near project/website/homepage cue
      const idx = combined.indexOf(raw);
      const prefix = combined.slice(Math.max(0, idx - 32), idx).toLowerCase();
      if (/(project|website|homepage|page|demo|video)/.test(prefix)) {
        projectUrl = url;
      }
    }
  }

  return { codeUrl, anonCodeUrl, projectUrl };
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesKeyword(haystack, keyword) {
  if (!keyword) return false;
  const kw = keyword.trim().toLowerCase();
  if (!kw) return false;
  // Use word boundaries for short ASCII tokens to avoid false positives like 'act' in 'interaction'
  if (/^[a-z0-9-]+$/i.test(kw) && kw.length <= 5) {
    const re = new RegExp(`(^|[^a-z0-9])${escapeRegex(kw)}([^a-z0-9]|$)`, 'i');
    return re.test(haystack);
  }
  return haystack.includes(kw);
}

const REAL_ROBOT_SIGNALS = [
  'real robot',
  'real-world',
  'real world',
  'hardware experiment',
  'physical robot',
  'franka',
  'panda arm',
  'ur5',
  'ur10',
  'xarm',
  'kuka',
  'aloha',
  'unitree',
  'g1',
  'h1',
  'go2',
  'anymal',
  'allegro hand',
  'shadow hand',
  'leap hand',
  '真机',
  '实机'
];

const BUCKET_KEYWORDS = {
  'survey-bench': [
    'survey',
    'benchmark',
    'dataset',
    'review',
    'taxonomy',
    'leaderboard',
    'evaluation suite',
    '综述',
    '基准',
    '数据集'
  ],
  'dexterous-contact': [
    'dexterous hand',
    'dexterous manipulation',
    'in-hand manipulation',
    'bimanual',
    'dual-arm',
    'tactile',
    'force control',
    'impedance control',
    'compliant control',
    'contact-rich',
    'peg-in-hole',
    'assembly',
    'insertion',
    'deformable',
    'cloth manipulation',
    'allegro hand',
    'shadow hand',
    'leap hand',
    '灵巧手',
    '双臂',
    '触觉',
    '力控',
    '装配',
    '柔性体'
  ],
  'vla-general': [
    'vision-language-action',
    'vla',
    'diffusion policy',
    'flow matching',
    'action chunking',
    'imitation learning',
    'behavior cloning',
    'robotic manipulation',
    'mobile manipulation',
    'visuomotor',
    'generalist robot',
    'robot foundation model',
    'grasp',
    'grasping',
    'pick-and-place',
    'teleoperation',
    'openvla',
    'octo',
    'pi0',
    'pi-0',
    'aloha',
    'umi',
    '具身智能',
    '机械臂',
    '模仿学习',
    '视觉语言动作'
  ],
  'loco-wbc': [
    'humanoid',
    'quadruped',
    'bipedal',
    'legged locomotion',
    'locomotion',
    'whole-body control',
    'wbc',
    'loco-manipulation',
    'gait',
    'parkour',
    'agile locomotion',
    'unitree',
    'g1',
    'h1',
    'go2',
    'anymal',
    '人形机器人',
    '四足机器人',
    '双足',
    '全身控制',
    '运动控制',
    '步态'
  ],
  'sim2real-rl': [
    'sim-to-real',
    'sim2real',
    'domain randomization',
    'system identification',
    'reinforcement learning',
    'reward shaping',
    'reward design',
    'privileged learning',
    'teacher-student',
    'ppo',
    'sac',
    'mpc',
    'model predictive control',
    'isaac gym',
    'isaac lab',
    'mujoco',
    'brax',
    'genesis',
    '虚实迁移',
    '强化学习',
    '仿真'
  ]
};

const SURVEY_TITLE_STRONG = ['survey', 'benchmark', 'dataset', 'review', '综述', '基准', '数据集'];

export function classifyPaperBucket(paper, settings = {}) {
  const titleText = String(paper?.title || '').toLowerCase();
  const abstractText = String(paper?.abstract || '').toLowerCase();

  if (Array.isArray(settings?.topics)) {
    if (settings.topics.length === 0) return 'general';
    let bestId = 'unmatched';
    let bestScore = 0;
    for (const topic of settings.topics) {
      const kws = [
        ...(Array.isArray(topic.anchors) ? topic.anchors : []),
        ...(Array.isArray(topic.chineseAliases) ? topic.chineseAliases : []),
        ...(Array.isArray(topic.methods) ? topic.methods : [])
      ];
      let score = 0;
      for (const kw of kws) {
        if (matchesKeyword(titleText, kw)) score += 3;
        if (matchesKeyword(abstractText, kw)) score += 1;
      }
      if (score > bestScore) {
        bestScore = score;
        bestId = topic.id;
      }
    }
    return bestScore > 0 ? bestId : 'unmatched';
  }

  // Legacy V2/V3 fallback when settings.topics is not provided
  if (SURVEY_TITLE_STRONG.some((kw) => matchesKeyword(titleText, kw))) {
    return 'survey-bench';
  }

  let bestBucket = 'vla-general';
  let bestScore = 0;

  for (const bucket of BUCKETS) {
    const kws = BUCKET_KEYWORDS[bucket.id] || [];
    let score = 0;
    for (const kw of kws) {
      if (matchesKeyword(titleText, kw)) score += 3;
      if (matchesKeyword(abstractText, kw)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestBucket = bucket.id;
    }
  }

  return bestBucket;
}

const EMBODIMENT_RULES = [
  { label: '双臂机械臂', keywords: ['bimanual', 'dual-arm', 'aloha', '双手操作', '双臂'] },
  { label: '灵巧手', keywords: ['dexterous hand', 'in-hand', 'allegro', 'shadow hand', 'leap hand', '灵巧手'] },
  { label: '人形机器人', keywords: ['humanoid', 'bipedal', 'g1', 'h1', '人形机器人', '双足'] },
  { label: '四足机器人', keywords: ['quadruped', 'go2', 'anymal', 'spot', '四足机器人'] },
  { label: '移动操作', keywords: ['mobile manipulation', 'loco-manipulation', '移动操作'] },
  { label: '机械臂', keywords: ['franka', 'panda arm', 'ur5', 'ur10', 'xarm', 'kuka', 'robotic arm', 'manipulator', 'manipulation', 'grasp', '机械臂', '抓取'] }
];

const METHOD_TAG_RULES = [
  { tag: 'VLA', keywords: ['vision-language-action', 'vla', 'openvla', 'octo', 'pi0', 'pi-0', 'rt-2', 'spatialvla', '视觉语言动作'] },
  { tag: '扩散/流策略', keywords: ['diffusion policy', 'flow matching', 'dp3', '3d diffusion', '扩散策略'] },
  { tag: '模仿学习', keywords: ['imitation learning', 'behavior cloning', 'action chunking', 'act', 'teleoperation', '模仿学习', '遥操作'] },
  { tag: '强化学习', keywords: ['reinforcement learning', 'ppo', 'sac', 'teacher-student', 'privileged learning', '强化学习'] },
  { tag: 'Sim2Real', keywords: ['sim-to-real', 'sim2real', 'domain randomization', 'isaac gym', 'isaac lab', 'mujoco', '虚实迁移'] },
  { tag: '力控/触觉', keywords: ['tactile', 'force control', 'impedance control', 'compliant control', 'contact-rich', '触觉', '力控', '阻抗控制'] },
  { tag: 'WBC/MPC', keywords: ['whole-body control', 'wbc', 'model predictive control', 'mpc', 'trajectory optimization', '全身控制'] },
  { tag: '世界模型', keywords: ['world model', 'video generation', 'dynamics model', '世界模型'] },
  { tag: '综述/基准', keywords: ['survey', 'benchmark', 'dataset', 'review', '综述', '基准', '数据集'] }
];

const SIM_EVAL_SIGNALS = ['isaac', 'mujoco', 'robosuite', 'libero', 'calvin', 'rlbench', 'maniskill', 'simplerenv', 'simulation', 'gazebo', 'brax', 'genesis', '仿真'];

export function extractPaperDigest(paper, settings = {}) {
  const titleText = String(paper?.title || '').toLowerCase();
  const abstractText = String(paper?.abstract || '').toLowerCase();
  const fullText = `${titleText} ${abstractText}`;

  const bucketId = classifyPaperBucket(paper, settings);
  const topics = Array.isArray(settings?.topics) ? settings.topics : null;
  const matchedTopic = topics?.find((t) => t.id === bucketId);
  const topicName = matchedTopic?.shortName || matchedTopic?.name || (bucketId === 'general' ? '订阅论文' : bucketId);

  const hits = [];
  for (const kw of Array.isArray(paper?.matchedKeywords) ? paper.matchedKeywords : []) {
    if (kw && !hits.includes(kw)) hits.push(kw);
    if (hits.length >= 3) break;
  }

  const isEmbodiedMode = !topics || settings?.activePackId === 'embodied-ai';
  if (!isEmbodiedMode) {
    const hasCodeSignal = Boolean(
      paper?.codeUrl ||
        paper?.hasCode ||
        /github\.com\/|code is available|open[- ]source|开源/i.test(fullText)
    );
    const isSurvey = SURVEY_TITLE_STRONG.some((kw) => matchesKeyword(titleText, kw));
    const tags = [];
    if (hasCodeSignal) tags.push('开源代码');
    if (isSurvey) tags.push('综述/基准');
    if (paper?.venue) tags.push(paper.venue);

    const parts = [topicName];
    if (tags.length > 0) parts.push(tags.slice(0, 2).join(' · '));
    if (hits.length > 0) parts.push(`命中: ${hits.join(', ')}`);

    return {
      bucketId,
      topicName,
      embodiment: topicName,
      methodTags: tags.slice(0, 2),
      experimentTag: hasCodeSignal ? '有代码' : isSurvey ? '综述/基准' : '期刊/预印本',
      reasonLine: parts.join(' · ')
    };
  }

  let embodiment = '通用具身';
  for (const rule of EMBODIMENT_RULES) {
    if (rule.keywords.some((kw) => matchesKeyword(fullText, kw))) {
      embodiment = rule.label;
      break;
    }
  }

  const methodTags = [];
  for (const rule of METHOD_TAG_RULES) {
    if (rule.keywords.some((kw) => matchesKeyword(fullText, kw))) {
      methodTags.push(rule.tag);
      if (methodTags.length >= 2) break;
    }
  }

  const hasRealRobot = Boolean(
    paper?.hasRealRobotSignal || REAL_ROBOT_SIGNALS.some((sig) => matchesKeyword(fullText, sig))
  );
  const hasSim = SIM_EVAL_SIGNALS.some((sig) => matchesKeyword(fullText, sig));

  let experimentTag = '方法/综述';
  if (hasRealRobot) {
    experimentTag = '有真机';
  } else if (hasSim) {
    experimentTag = '仿真评测';
  }

  const parts = [embodiment];
  if (methodTags.length > 0) parts.push(methodTags.join(' / '));
  parts.push(experimentTag);
  if (hits.length > 0) parts.push(`命中: ${hits.join(', ')}`);

  return {
    bucketId,
    topicName: matchedTopic?.shortName || matchedTopic?.name || embodiment,
    embodiment,
    methodTags,
    experimentTag,
    reasonLine: parts.join(' · ')
  };
}

export function scorePaper(paper, settings = {}) {
  const hasExplicitTopics = Array.isArray(settings?.topics);
  const tracks = hasExplicitTopics
    ? settings.topics
    : Array.isArray(settings?.tracks) && settings.tracks.length > 0
      ? settings.tracks
      : TRACKS;
  const negativeKeywords = Array.isArray(settings?.negativeKeywords)
    ? settings.negativeKeywords
    : DEFAULT_NEGATIVE_KEYWORDS;
  const labWhitelist = Array.isArray(settings?.labWhitelist)
    ? settings.labWhitelist
    : DEFAULT_LAB_WHITELIST;

  const titleText = String(paper?.title || '').toLowerCase();
  const abstractText = String(paper?.abstract || '').toLowerCase();
  const fullText = `${titleText} ${abstractText}`;
  const authorText = [
    ...(Array.isArray(paper?.authors) ? paper.authors : []),
    ...(Array.isArray(paper?.affiliations) ? paper.affiliations : []),
    paper?.comment || ''
  ]
    .join(' ')
    .toLowerCase();

  let score = 0;
  let totalAnchorHits = 0;
  const matchedTracks = [];
  const matchedKeywords = [];

  if (hasExplicitTopics && tracks.length === 0) {
    // Blank pure-journal subscription mode: give base score 4 so subscribed journals enter Inbox
    score = 4;
    totalAnchorHits = 1;
  } else {
    for (const track of tracks) {
      const anchors = [
        ...(Array.isArray(track.anchors) ? track.anchors : []),
        ...(Array.isArray(track.chineseAliases) ? track.chineseAliases : [])
      ];
      const methods = Array.isArray(track.methods) ? track.methods : [];

      let trackAnchorHits = 0;
      let trackTitleAnchor = false;
      for (const kw of anchors) {
        if (matchesKeyword(titleText, kw)) {
          trackAnchorHits += 1;
          trackTitleAnchor = true;
          if (!matchedKeywords.includes(kw)) matchedKeywords.push(kw);
        } else if (matchesKeyword(abstractText, kw)) {
          trackAnchorHits += 1;
          if (!matchedKeywords.includes(kw)) matchedKeywords.push(kw);
        }
      }

      let trackMethodHits = 0;
      for (const kw of methods) {
        if (matchesKeyword(fullText, kw)) {
          trackMethodHits += 1;
          if (!matchedKeywords.includes(kw)) matchedKeywords.push(kw);
        }
      }

      if (trackAnchorHits > 0) {
        totalAnchorHits += trackAnchorHits;
        matchedTracks.push(track.id);
        score += trackTitleAnchor ? 4 : 3;
        if (trackAnchorHits >= 2) {
          score += 3;
        }
      }

      if (trackMethodHits > 0) {
        score += 2;
      }
    }
  }

  const hasCode = Boolean(
    paper?.codeUrl ||
      paper?.hasCode ||
      /github\.com\/|code is available|open[- ]source|开源代码/i.test(fullText)
  );
  const hasRealRobotSignal = Boolean(
    paper?.hasRealRobotSignal ||
      REAL_ROBOT_SIGNALS.some((sig) => matchesKeyword(fullText, sig))
  );

  if (hasCode || hasRealRobotSignal) {
    score += 2;
  }

  const labHit = labWhitelist.find((lab) => {
    const l = String(lab || '').trim().toLowerCase();
    return l && (authorText.includes(l) || fullText.includes(l));
  });
  if (labHit) {
    score += 2;
    matchedKeywords.push(labHit);
  }

  const negHit = negativeKeywords.find((neg) => matchesKeyword(fullText, neg));
  if (negHit) {
    score -= 5;
  }

  // At least 1 anchor is required to reach Inbox score >= 4
  if (totalAnchorHits === 0) {
    score = Math.min(score, 3);
  }

  const finalScore = Number.isFinite(score) ? score : 0;
  const digest = extractPaperDigest({ ...paper, matchedKeywords, hasRealRobotSignal }, settings);

  return {
    score: finalScore,
    matchedTracks,
    matchedKeywords,
    hasRealRobotSignal,
    hasCode,
    bucketId: digest.bucketId,
    digest
  };
}

function titleTokenSet(title) {
  const norm = normalizeTitle(title);
  if (!norm) return new Set();
  return new Set(norm.split(' ').filter((t) => t.length > 0));
}

function jaccardSimilarity(setA, setB) {
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const item of setA) {
    if (setB.has(item)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function extractFirstAuthorSurname(authors) {
  if (!Array.isArray(authors) || authors.length === 0) return '';
  const first = String(authors[0] || '').trim();
  if (!first) return '';
  if (first.includes(',')) {
    return first.split(',')[0].trim().toLowerCase();
  }
  const parts = first.split(/\s+/).filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1].toLowerCase() : '';
}

export function findDuplicateId(incoming, existingPapersMap) {
  if (!incoming || !existingPapersMap) return null;
  const entries =
    existingPapersMap instanceof Map
      ? Array.from(existingPapersMap.entries())
      : Object.entries(existingPapersMap);

  const inArxiv = normalizeArxivId(incoming.arxivId || incoming.paperUrl || incoming.id);
  const inDoi = normalizeDoi(incoming.doi);
  const inTokens = titleTokenSet(incoming.title);
  const inSurname = extractFirstAuthorSurname(incoming.authors);

  for (const [id, existing] of entries) {
    if (!existing) continue;

    if (inArxiv) {
      const exArxiv = normalizeArxivId(existing.arxivId || existing.paperUrl || existing.id);
      if (exArxiv && exArxiv === inArxiv) return id;
    }

    if (inDoi) {
      const exDoi = normalizeDoi(existing.doi);
      if (exDoi && exDoi === inDoi) return id;
    }

    if (inTokens.size > 0) {
      const exTokens = titleTokenSet(existing.title);
      const jaccard = jaccardSimilarity(inTokens, exTokens);
      if (jaccard >= 0.92) {
        const exSurname = extractFirstAuthorSurname(existing.authors);
        if (inSurname && exSurname) {
          if (inSurname === exSurname) return id;
        } else if (jaccard >= 0.96) {
          return id;
        }
      }
    }
  }

  return null;
}

function isArxivVenue(venue) {
  return typeof venue === 'string' && /^arxiv/i.test(venue.trim());
}

export function mergePaperRecords(existing, incoming) {
  const exVenue = existing.venue || '';
  const inVenue = incoming.venue || '';

  let venue = exVenue || inVenue;
  if (isArxivVenue(exVenue) && inVenue && !isArxivVenue(inVenue)) {
    venue = inVenue;
  }

  const venueHistorySet = new Set([
    ...(Array.isArray(existing.venueHistory) ? existing.venueHistory : exVenue ? [exVenue] : []),
    ...(Array.isArray(incoming.venueHistory) ? incoming.venueHistory : inVenue ? [inVenue] : [])
  ].filter(Boolean));

  const exAbs = String(existing.abstract || '').trim();
  const inAbs = String(incoming.abstract || '').trim();
  const abstract = inAbs.length > exAbs.length ? inAbs : exAbs;

  const sourceIds = Array.from(
    new Set([
      ...(Array.isArray(existing.sourceIds) ? existing.sourceIds : []),
      ...(Array.isArray(incoming.sourceIds) ? incoming.sourceIds : [])
    ].filter(Boolean))
  );

  const matchedTracks = Array.from(
    new Set([
      ...(Array.isArray(existing.matchedTracks) ? existing.matchedTracks : []),
      ...(Array.isArray(incoming.matchedTracks) ? incoming.matchedTracks : [])
    ])
  );

  const matchedKeywords = Array.from(
    new Set([
      ...(Array.isArray(existing.matchedKeywords) ? existing.matchedKeywords : []),
      ...(Array.isArray(incoming.matchedKeywords) ? incoming.matchedKeywords : [])
    ])
  );

  const exStars =
    typeof existing.codeStars === 'number' && Number.isFinite(existing.codeStars)
      ? existing.codeStars
      : null;
  const inStars =
    typeof incoming.codeStars === 'number' && Number.isFinite(incoming.codeStars)
      ? incoming.codeStars
      : null;
  const codeStars =
    exStars !== null && inStars !== null ? Math.max(exStars, inStars) : (exStars ?? inStars);

  const exAff = Array.isArray(existing.affiliations) ? existing.affiliations : [];
  const inAff = Array.isArray(incoming.affiliations) ? incoming.affiliations : [];
  const affiliations = Array.from(new Set([...exAff, ...inAff].filter(Boolean))).slice(0, 4);

  const exCit = typeof existing.citationCount === 'number' && Number.isFinite(existing.citationCount) ? existing.citationCount : null;
  const inCit = typeof incoming.citationCount === 'number' && Number.isFinite(incoming.citationCount) ? incoming.citationCount : null;
  const citationCount = exCit !== null && inCit !== null ? Math.max(exCit, inCit) : (exCit ?? inCit);

  const exInfCit = typeof existing.influentialCitationCount === 'number' && Number.isFinite(existing.influentialCitationCount) ? existing.influentialCitationCount : null;
  const inInfCit = typeof incoming.influentialCitationCount === 'number' && Number.isFinite(incoming.influentialCitationCount) ? incoming.influentialCitationCount : null;
  const influentialCitationCount = exInfCit !== null && inInfCit !== null ? Math.max(exInfCit, inInfCit) : (exInfCit ?? inInfCit);

  return {
    ...existing,
    arxivId: existing.arxivId || incoming.arxivId || '',
    doi: existing.doi || incoming.doi || '',
    title: existing.title || incoming.title || '',
    abstract,
    authors:
      Array.isArray(existing.authors) && existing.authors.length >= (incoming.authors?.length || 0)
        ? existing.authors
        : incoming.authors || [],
    affiliations,
    volume: existing.volume || incoming.volume || '',
    issue: existing.issue || incoming.issue || '',
    publishedAt: existing.publishedAt || incoming.publishedAt || incoming.fetchedAt || Date.now(),
    fetchedAt: Math.max(Number(existing.fetchedAt || 0), Number(incoming.fetchedAt || 0)) || Date.now(),
    venue,
    venueHistory: Array.from(venueHistorySet),
    sourceIds,
    paperUrl: !isArxivVenue(venue) && incoming.paperUrl ? incoming.paperUrl : existing.paperUrl || incoming.paperUrl || '',
    pdfUrl: existing.pdfUrl || incoming.pdfUrl || '',
    openAccessPdfUrl: existing.openAccessPdfUrl || incoming.openAccessPdfUrl || '',
    codeUrl: existing.codeUrl || incoming.codeUrl || '',
    codeStars,
    anonCodeUrl: existing.anonCodeUrl || incoming.anonCodeUrl || '',
    projectUrl: existing.projectUrl || incoming.projectUrl || '',
    citationCount,
    influentialCitationCount,
    tldr: existing.tldr || incoming.tldr || '',
    s2PaperId: existing.s2PaperId || incoming.s2PaperId || '',
    s2EnrichedAt: existing.s2EnrichedAt || incoming.s2EnrichedAt || '',
    score: Math.max(Number(existing.score ?? 0), Number(incoming.score ?? 0)),
    aiScore: existing.aiScore ?? incoming.aiScore ?? null,
    aiReason: existing.aiReason || incoming.aiReason || '',
    aiTitleZh: existing.aiTitleZh || incoming.aiTitleZh || '',
    aiOneLiner: existing.aiOneLiner || incoming.aiOneLiner || '',
    aiActionTag: existing.aiActionTag || incoming.aiActionTag || '',
    aiSummary: existing.aiSummary || incoming.aiSummary || null,
    bucketId: inAbs.length > exAbs.length && incoming.bucketId ? incoming.bucketId : existing.bucketId || incoming.bucketId || '',
    digest: inAbs.length > exAbs.length && incoming.digest ? incoming.digest : existing.digest || incoming.digest || null,
    matchedTracks,
    matchedKeywords,
    hasRealRobotSignal: Boolean(existing.hasRealRobotSignal || incoming.hasRealRobotSignal),
    hasCode: Boolean(existing.hasCode || incoming.hasCode || existing.codeUrl || incoming.codeUrl)
  };
}

export function normalizeUserReadingStatus(userState) {
  const s = userState?.status;
  if (s === READING_STATUS.TO_READ || s === READING_STATUS.DONE || s === READING_STATUS.UNREAD) {
    return s;
  }
  return userState?.read ? READING_STATUS.DONE : READING_STATUS.UNREAD;
}

export function isSubscribedJournalPaper(paper, settings = {}) {
  if (!paper) return false;
  const journals = Array.isArray(settings?.journals) ? settings.journals : [];
  if (journals.length === 0) return false;

  const paperSourceIds = new Set(
    [
      paper.sourceId,
      ...(Array.isArray(paper.sourceIds) ? paper.sourceIds : [])
    ]
      .filter(Boolean)
      .map((s) => String(s).trim().toLowerCase())
  );
  const paperVenue = String(paper.venue || '').trim().toLowerCase();

  for (const j of journals) {
    if (!j || j.enabled === false) continue;
    const jIds = [j.id, j.openAlexId, j.issn]
      .filter(Boolean)
      .map((s) => String(s).trim().toLowerCase());
    if (jIds.some((id) => paperSourceIds.has(id))) {
      return true;
    }
    const jNames = [j.name, j.venue]
      .filter(Boolean)
      .map((s) => String(s).trim().toLowerCase());
    if (paperVenue && jNames.some((n) => paperVenue === n)) {
      return true;
    }
  }
  return false;
}

export function getTimeBucket(paper, nowMs = Date.now()) {
  const ts = new Date(paper?.publishedAt || paper?.fetchedAt || 0).getTime();
  if (!Number.isFinite(ts) || ts <= 0) {
    return { id: 'earlier', label: '更早' };
  }
  const ageMs = nowMs - ts;
  if (ageMs <= 24 * 60 * 60 * 1000) {
    return { id: 'today', label: '今天' };
  }
  if (ageMs <= 7 * 24 * 60 * 60 * 1000) {
    return { id: 'week', label: '本周' };
  }
  return { id: 'earlier', label: '更早' };
}

function formatCompactCount(n) {
  if (n >= 1000) {
    return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  }
  return String(n);
}

export function extractPaperSignals(paper, settings = {}) {
  if (!paper) return [];
  const signals = [];

  if (typeof paper.codeStars === 'number' && paper.codeStars > 0) {
    signals.push({ kind: 'code', label: `★${formatCompactCount(paper.codeStars)}` });
  } else if (paper.hasCode || paper.codeUrl) {
    signals.push({ kind: 'code', label: '有代码' });
  }

  if (typeof paper.citationCount === 'number' && paper.citationCount > 0) {
    signals.push({ kind: 'citation', label: `被引 ${formatCompactCount(paper.citationCount)}` });
  }

  const labWhitelist = Array.isArray(settings?.labWhitelist)
    ? settings.labWhitelist
    : DEFAULT_LAB_WHITELIST;
  const authorBlob = [
    ...(Array.isArray(paper.authors) ? paper.authors : []),
    ...(Array.isArray(paper.affiliations) ? paper.affiliations : []),
    paper.comment || ''
  ]
    .join(' ')
    .toLowerCase();
  const matchedLab = labWhitelist.find((lab) => {
    const l = String(lab || '').trim().toLowerCase();
    return l && authorBlob.includes(l);
  });
  if (matchedLab) {
    signals.push({ kind: 'lab', label: matchedLab });
  } else if (Array.isArray(paper.affiliations) && paper.affiliations[0]) {
    signals.push({ kind: 'lab', label: String(paper.affiliations[0]).slice(0, 24) });
  }

  if (paper.hasRealRobotSignal) {
    signals.push({ kind: 'hardware', label: '真机验证' });
  }

  if (isSubscribedJournalPaper(paper, settings)) {
    signals.push({ kind: 'venue', label: '订阅期刊' });
  }

  return signals.slice(0, 4);
}

const SENTENCE_ROLE_RULES = [
  {
    role: 'code',
    roleLabel: '开源',
    patterns: [/github\.com\//i, /code is available/i, /open[- ]source/i, /project page/i, /开源/, /代码地址/]
  },
  {
    role: 'result',
    roleLabel: '实验/结论',
    patterns: [
      /\b(outperform|achieve|demonstrate|experiment|evaluate|results show|accuracy|success rate|state-of-the-art|sota)\b/i,
      /实验表明|结果表明|准确率|成功率/
    ]
  },
  {
    role: 'method',
    roleLabel: '方法',
    patterns: [
      /\b(we propose|we present|we introduce|we develop|in this paper|our method|our approach|framework|architecture|algorithm)\b/i,
      /本文提出|我们提出|设计了/
    ]
  },
  {
    role: 'background',
    roleLabel: '背景',
    patterns: [
      /\b(challenge|limitation|however|despite|crucial|fundamental)\b/i,
      /背景|挑战|局限|然而/
    ]
  }
];

export function segmentAbstractSentences(abstract) {
  if (!abstract || typeof abstract !== 'string') return [];
  const cleaned = abstract.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  const rawSentences = cleaned
    .split(/(?<=[.!?。！？])\s+(?=[A-Z0-9\u4e00-\u9fff])|(?<=[。！？])/)
    .map((s) => s.trim())
    .filter(Boolean);

  return rawSentences.map((text, idx) => {
    for (const rule of SENTENCE_ROLE_RULES) {
      if (rule.patterns.some((re) => re.test(text))) {
        return { role: rule.role, roleLabel: rule.roleLabel, text };
      }
    }
    if (idx === 0) {
      return { role: 'background', roleLabel: '背景', text };
    }
    return { role: 'general', roleLabel: '', text };
  });
}

export function isInboxPaper(paper, userState, settings = {}, nowMs = Date.now()) {
  if (!paper) return false;
  if (userState?.hidden) return false;

  const threshold = Number(settings?.inboxScoreThreshold ?? 4);
  const isJournal = Boolean(paper.venue && !isArxivVenue(paper.venue));
  const isSubscribed = isSubscribedJournalPaper(paper, settings);
  const windowDays = isJournal
    ? Number(settings?.journalInboxWindowDays ?? 45)
    : Number(settings?.inboxWindowDays ?? 7);
  const score = Number(paper.score ?? 0);
  if (score < threshold && !isSubscribed) return false;

  const ts = new Date(paper.publishedAt || paper.fetchedAt || 0).getTime();
  if (!Number.isFinite(ts) || ts <= 0) return false;

  const maxAgeMs = windowDays * 24 * 60 * 60 * 1000;
  return nowMs - ts <= maxAgeMs;
}

function computePriorityScore(paper) {
  const aiPart = paper.aiScore != null ? Number(paper.aiScore) * 3 : 0;
  const localPart = Number(paper.score || 0);
  const codePart = paper.hasCode || paper.codeUrl ? 4 : 0;
  const realPart = paper.hasRealRobotSignal ? 3 : 0;
  return aiPart + localPart + codePart + realPart;
}

export function selectTopBriefingPapers(papersById, userStateById, settings = {}, options = {}) {
  const opts = typeof options === 'number' ? { nowMs: options } : options || {};
  const nowMs = opts.nowMs ?? Date.now();
  const unreadOnly = Boolean(opts.unreadOnly);

  const papers = papersById || {};
  const states = userStateById || {};
  const threshold = Number(settings?.inboxScoreThreshold ?? 4);
  const topPerBucket = Math.max(1, Number(settings?.topPerBucket ?? 2));
  const topBriefLimit = Math.max(1, Number(settings?.topBriefLimit ?? 10));

  const effectiveTopics = getEffectiveTopics(settings);
  const activeBuckets =
    effectiveTopics.length > 0
      ? effectiveTopics
      : [{ id: 'general', name: '订阅论文', shortName: '全部' }];

  const allInboxByBucket = {};
  for (const bucket of activeBuckets) {
    allInboxByBucket[bucket.id] = [];
  }

  const isUnreadAllowed = (id) =>
    !unreadOnly || normalizeUserReadingStatus(states[id]) === READING_STATUS.UNREAD;

  const allInboxPapers = [];
  const seenIds = new Set();
  for (const [id, paper] of Object.entries(papers)) {
    if (!isUnreadAllowed(id)) continue;
    if (!isInboxPaper(paper, states[id], settings, nowMs)) continue;
    const bucketId = classifyPaperBucket(paper, settings);
    const enriched = paper.bucketId === bucketId ? paper : { ...paper, bucketId };
    allInboxPapers.push(enriched);
    seenIds.add(id);
    if (!allInboxByBucket[bucketId]) {
      allInboxByBucket[bucketId] = [];
    }
    allInboxByBucket[bucketId].push(enriched);
  }

  const sortByPriority = (a, b) => {
    const diff = computePriorityScore(b) - computePriorityScore(a);
    if (diff !== 0) return diff;
    return new Date(b.publishedAt || b.fetchedAt || 0).getTime() - new Date(a.publishedAt || a.fetchedAt || 0).getTime();
  };

  let usedExpandedWindow = false;
  if (allInboxPapers.length < topBriefLimit) {
    const recent60 = [];
    const older = [];
    const sixtyDaysMs = 60 * 24 * 60 * 60 * 1000;

    for (const [id, paper] of Object.entries(papers)) {
      if (!paper || seenIds.has(id)) continue;
      if (!isUnreadAllowed(id)) continue;
      if (states[id]?.hidden) continue;
      if (Number(paper.score ?? 0) < threshold && !isSubscribedJournalPaper(paper, settings)) continue;

      const bucketId = classifyPaperBucket(paper, settings);
      const enriched = paper.bucketId === bucketId ? paper : { ...paper, bucketId };
      const ts = new Date(paper.publishedAt || paper.fetchedAt || 0).getTime();
      if (Number.isFinite(ts) && ts > 0 && nowMs - ts <= sixtyDaysMs) {
        recent60.push(enriched);
      } else {
        older.push(enriched);
      }
    }

    recent60.sort(sortByPriority);
    older.sort(sortByPriority);
    const needed = topBriefLimit - allInboxPapers.length;
    const backfill = [...recent60, ...older].slice(0, needed);

    if (backfill.length > 0) {
      usedExpandedWindow = true;
      for (const enriched of backfill) {
        allInboxPapers.push(enriched);
        if (!allInboxByBucket[enriched.bucketId]) {
          allInboxByBucket[enriched.bucketId] = [];
        }
        allInboxByBucket[enriched.bucketId].push(enriched);
      }
    }
  }

  allInboxPapers.sort(sortByPriority);
  for (const list of Object.values(allInboxByBucket)) {
    list.sort(sortByPriority);
  }

  const topPapers = [];
  const topIds = [];
  const groupedTop = [];

  const bucketsToIterate =
    allInboxByBucket.unmatched && allInboxByBucket.unmatched.length > 0
      ? [...activeBuckets, { id: 'unmatched', name: '订阅期刊 / 其他', shortName: '其他' }]
      : activeBuckets;

  for (const bucket of bucketsToIterate) {
    const bucketPapers = allInboxByBucket[bucket.id] || [];
    if (bucketPapers.length === 0) continue;

    const remaining = Math.max(0, topBriefLimit - topPapers.length);
    const picked = remaining > 0 ? bucketPapers.slice(0, Math.min(topPerBucket, remaining)) : [];

    for (const p of picked) {
      topPapers.push(p);
      topIds.push(p.id);
    }

    if (picked.length > 0) {
      groupedTop.push({
        bucket,
        papers: picked,
        totalInBucket: bucketPapers.length
      });
    }
  }

  return {
    topPapers,
    topIds,
    groupedTop,
    allInboxByBucket,
    allInboxPapers,
    overflowCount: Math.max(0, allInboxPapers.length - topPapers.length),
    usedExpandedWindow
  };
}
