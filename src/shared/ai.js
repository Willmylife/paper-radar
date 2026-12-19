/**
 * ai.js - OpenAI-compatible LLM client for Paper Radar.
 *
 * IMPORTANT: Runs ONLY in UI pages (Side Panel / Full Tab).
 * NEVER import this module from the MV3 Service Worker (sw.js), because
 * user-configured LLM calls and batch reranking can exceed the 30s SW idle limit.
 */

const DEFAULT_REQUEST_TIMEOUT_MS = 45_000;

/**
 * Normalize a user-supplied OpenAI-compatible Base URL.
 * Trims whitespace, removes trailing slashes and accidental `/chat/completions` suffix.
 * @param {string} baseUrl
 * @returns {string}
 */
export function normalizeBaseUrl(baseUrl) {
  if (typeof baseUrl !== 'string') return '';
  const trimmed = baseUrl.trim();
  if (!trimmed) return '';

  try {
    const parsed = new URL(trimmed);
    let pathname = parsed.pathname.replace(/\/chat\/completions\/?$/i, '').replace(/\/+$/, '');
    parsed.pathname = pathname || '/';
    // Keep clean origin without trailing slash when pathname is '/' and no query/hash
    if (parsed.pathname === '/' && !parsed.search && !parsed.hash) {
      return parsed.origin;
    }
    if (parsed.pathname === '/' && parsed.search) {
      return `${parsed.origin}${parsed.search}${parsed.hash}`;
    }
    return parsed.toString();
  } catch {
    return trimmed.replace(/\/chat\/completions\/?$/i, '').replace(/\/+$/, '');
  }
}

/**
 * Build the full `/chat/completions` URL from a normalized base URL.
 * Handles bare host URLs like `http://localhost:11434` by appending `/v1/chat/completions`
 * and preserves query strings (e.g. `?api-version=...`).
 * @param {string} baseUrl
 * @returns {string}
 */
function buildChatCompletionsUrl(baseUrl) {
  const norm = normalizeBaseUrl(baseUrl);
  if (!norm) {
    throw new Error('请先在设置中填写有效的 LLM Base URL。');
  }
  try {
    const parsed = new URL(norm);
    const pathname = parsed.pathname.replace(/\/chat\/completions\/?$/i, '').replace(/\/+$/, '');
    parsed.pathname = pathname ? `${pathname}/chat/completions` : '/v1/chat/completions';
    return parsed.toString();
  } catch {
    throw new Error(`Base URL 格式无效: ${baseUrl}`);
  }
}

/**
 * Check whether a URL points to a local loopback host (e.g. Ollama).
 * @param {string} baseUrl
 * @returns {boolean}
 */
function isLocalhostUrl(baseUrl) {
  try {
    const parsed = new URL(normalizeBaseUrl(baseUrl));
    const host = parsed.hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '0.0.0.0';
  } catch {
    return /localhost|127\.0\.0\.1/i.test(String(baseUrl || ''));
  }
}

/**
 * Build a clear, actionable Chinese error message for LLM request failures.
 * Detects localhost/127.0.0.1 403 or CORS/network failures and provides exact
 * `OLLAMA_ORIGINS="chrome-extension://*"` instructions.
 * @param {unknown} err
 * @param {string} baseUrl
 * @param {number} [status]
 * @returns {string}
 */
export function buildLlmErrorMessage(err, baseUrl, status) {
  const rawMsg = err instanceof Error ? err.message : String(err || '');
  const code = typeof status === 'number' ? status : (err && typeof err.status === 'number' ? err.status : 0);
  const isLocal = isLocalhostUrl(baseUrl);

  if (err && err.name === 'AbortError') {
    return 'LLM 请求已取消或超时。';
  }

  const looksLikeCorsOrNetwork =
    err instanceof TypeError ||
    /failed to fetch|networkerror|cors|fetch failed|econnrefused|load failed/i.test(rawMsg);

  if (isLocal && (code === 403 || looksLikeCorsOrNetwork)) {
    const reason = code === 403
      ? '本地 Ollama 返回 403 拒绝跨域请求（浏览器扩展 Origin 被拦截）。'
      : '无法连接本地 LLM 服务（未启动或被 CORS 跨域拦截）。';
    return (
      `${reason}\n` +
      '若使用 Ollama，请配置环境变量并重启 Ollama：\n' +
      '  OLLAMA_ORIGINS="chrome-extension://*"\n' +
      '（Windows PowerShell 示例：$env:OLLAMA_ORIGINS="chrome-extension://*"; ollama serve）'
    );
  }

  if (code === 401) {
    return 'API Key 无效或未授权 (401)，请检查设置中的 API Key。';
  }
  if (code === 403) {
    return `访问被拒绝 (403)：${rawMsg || '请检查接口权限或跨域配置。'}`;
  }
  if (code === 404) {
    return '接口地址不存在 (404)，请确认 Base URL（通常需包含 /v1）及模型名称是否正确。';
  }
  if (code === 429) {
    return '请求过于频繁或账户额度不足 (429)，请稍后再试或调小批量精排上限。';
  }
  if (code >= 500) {
    return `LLM 服务端异常 (${code})，请稍后重试。`;
  }

  return rawMsg || 'LLM 请求失败，请检查网络与模型配置。';
}

/**
 * Extract JSON object from an LLM text response.
 * Handles multiple fenced code blocks, nested backticks inside JSON strings,
 * and prose surrounding a balanced JSON object.
 * @param {string} text
 * @returns {Record<string, unknown>}
 */
function parseJsonFromLlmText(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) {
    throw new Error('模型返回内容为空。');
  }

  // 1. Collect all fenced code blocks, prioritizing ```json blocks
  const jsonFences = [];
  const otherFences = [];
  const fenceRegex = /```([^\n]*)\n([\s\S]*?)```/g;
  for (const match of trimmed.matchAll(fenceRegex)) {
    const lang = (match[1] || '').trim().toLowerCase();
    const body = (match[2] || '').trim();
    if (!body) continue;
    if (lang === 'json') {
      jsonFences.push(body);
    } else {
      otherFences.push(body);
    }
  }

  for (const candidate of [...jsonFences, ...otherFences, trimmed]) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object') {
        return parsed;
      }
    } catch {
      // try next candidate
    }
  }

  // 2. Scan for balanced {...} JSON objects in trimmed text (respecting string escapes)
  for (let i = 0; i < trimmed.length; i += 1) {
    if (trimmed[i] !== '{') continue;
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let j = i; j < trimmed.length; j += 1) {
      const ch = trimmed[j];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
      } else {
        if (ch === '"') {
          inString = true;
        } else if (ch === '{') {
          depth += 1;
        } else if (ch === '}') {
          depth -= 1;
          if (depth === 0) {
            const slice = trimmed.slice(i, j + 1);
            try {
              const parsed = JSON.parse(slice);
              if (parsed && typeof parsed === 'object') {
                return parsed;
              }
            } catch {
              // continue scanning
            }
            break;
          }
        }
      }
    }
  }

  throw new Error(`模型返回了非 JSON 格式内容: ${trimmed.slice(0, 120)}`);
}

/**
 * Call an OpenAI-compatible `/chat/completions` endpoint with timeout & AbortSignal support.
 * @param {object} llmConfig
 * @param {Array<{role: string, content: string}>} messages
 * @param {{ signal?: AbortSignal, fetchFn?: typeof fetch, maxTokens?: number, temperature?: number, timeoutMs?: number }} [opts]
 * @returns {Promise<{ content: string, model: string }>}
 */
async function callChatCompletion(llmConfig, messages, opts = {}) {
  const {
    signal,
    fetchFn = globalThis.fetch,
    maxTokens = 800,
    temperature = 0.2,
    timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
  } = opts;

  if (typeof fetchFn !== 'function') {
    throw new Error('当前环境不支持 fetch。');
  }

  const baseUrl = normalizeBaseUrl(llmConfig?.baseUrl || '');
  const endpoint = buildChatCompletionsUrl(baseUrl);
  const model = String(llmConfig?.model || '').trim();
  if (!model) {
    throw new Error('请先在设置中填写模型名称（Model）。');
  }

  const headers = {
    'Content-Type': 'application/json',
  };
  const apiKey = String(llmConfig?.apiKey || '').trim();
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const timeoutController = new AbortController();
  const onExternalAbort = () => timeoutController.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) {
      timeoutController.abort(signal.reason);
    } else {
      signal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const timer = setTimeout(() => timeoutController.abort(new Error('timeout')), timeoutMs);

  let status = 0;
  try {
    const response = await fetchFn(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        messages,
        temperature,
        max_tokens: maxTokens,
      }),
      signal: timeoutController.signal,
    });
    status = response.status;

    if (!response.ok) {
      let errBody = '';
      try {
        errBody = await response.text();
      } catch {
        // ignore body read failure
      }
      const err = new Error(errBody ? errBody.slice(0, 240) : response.statusText || `HTTP ${status}`);
      err.status = status;
      throw err;
    }

    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== 'string') {
      throw new Error('LLM 响应缺少 choices[0].message.content 字段。');
    }
    return {
      content,
      model: data?.model || model,
    };
  } catch (err) {
    const friendly = buildLlmErrorMessage(err, baseUrl, status);
    const wrapped = new Error(friendly);
    if (err && err.name === 'AbortError') {
      wrapped.name = 'AbortError';
    }
    if (status) {
      wrapped.status = status;
    }
    throw wrapped;
  } finally {
    clearTimeout(timer);
    if (signal) {
      signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

/**
 * Test connectivity and credentials against the configured OpenAI-compatible LLM endpoint.
 * @param {object} llmConfig
 * @param {AbortSignal} [signal]
 * @param {typeof fetch} [fetchFn]
 * @returns {Promise<{ ok: true, model: string, reply: string }>}
 */
export async function testLlmConnection(llmConfig, signal, fetchFn = globalThis.fetch) {
  const { content, model } = await callChatCompletion(
    llmConfig,
    [
      { role: 'system', content: 'You are a connectivity test assistant. Reply briefly.' },
      { role: 'user', content: 'Reply with OK.' },
    ],
    { signal, fetchFn, maxTokens: 16, temperature: 0, timeoutMs: 20_000 }
  );
  return {
    ok: true,
    model,
    reply: content.trim(),
  };
}

const READING_MODE_PROMPTS = {
  'job-engineering': {
    role: '资深技术算法面试官与工程架构专家',
    actionTags: ['值得复现', '面试谈资', '了解即可'],
    fields:
      '1. "baselineGap": 核心痛点与相比 Baseline 的改进（解决什么现有瓶颈，切勿虚构未提及的数据）；\n' +
      '2. "architectureIO": 架构与输入输出（核心模型/模块设计、输入模态与输出形式）；\n' +
      '3. "hardwareBenchmarks": 实验平台与基准对比（所用硬件/算力/数据集与核心对比指标，未提及请标注“摘要未提及”）；\n' +
      '4. "codeCritique": 复现门槛、开源评估与面试追问（代码/数据可得性、工程落地难点及面试官可能深挖的边界条件）。',
  },
  'academic-research': {
    role: '资深学术科研同行与审稿专家',
    actionTags: ['必读精研', '方法参考', '了解即可'],
    fields:
      '1. "baselineGap": 研究问题与动机（针对什么科学或技术问题，现有工作的核心不足是什么）；\n' +
      '2. "architectureIO": 核心方法与创新（提出的关键理论、算法或实验范式及其新颖性）；\n' +
      '3. "hardwareBenchmarks": 实验设计与主要结论（实验设置、对照组、关键定量/定性结论，未提及请标注“摘要未提及”）；\n' +
      '4. "codeCritique": 局限性与后续研究思路（方法假设与边界、可复现性以及值得延伸的科研方向）。',
  },
  'industry-brief': {
    role: '前沿科技产业分析师与技术战略顾问',
    actionTags: ['重点跟进', '趋势参考', '了解即可'],
    fields:
      '1. "baselineGap": 一句话讲清在干嘛（用通俗语言说明核心产出与解决的业务痛点）；\n' +
      '2. "architectureIO": 技术路线与关键突破（采用什么技术路径，相比上一代方案有何关键跨越）；\n' +
      '3. "hardwareBenchmarks": 落地场景与效果证据（适用行业/场景、实测效果或性能指标，未提及请标注“摘要未提及”）；\n' +
      '4. "codeCritique": 成熟度与投入建议（当前处于早期研究还是可工程化阶段，是否值得跟进投入或复现）。',
  },
};

/**
 * Generate a 4-point structured Chinese summary card for a single paper,
 * adapted to the user's selected reading mode (`job-engineering`, `academic-research`, `industry-brief`).
 * @param {object} paper
 * @param {object} llmConfig
 * @param {AbortSignal} [signal]
 * @param {typeof fetch} [fetchFn]
 * @param {string} [readingMode]
 * @param {string} [extraContext]
 * @returns {Promise<{ baselineGap: string, architectureIO: string, hardwareBenchmarks: string, codeCritique: string, readingMode: string, generatedAt: string, model: string }>}
 */
export async function generateInterviewSummary(
  paper,
  llmConfig,
  signal,
  fetchFn = globalThis.fetch,
  readingMode = 'job-engineering',
  extraContext = ''
) {
  const effectiveMode = READING_MODE_PROMPTS[readingMode] ? readingMode : 'job-engineering';
  const modeSpec = READING_MODE_PROMPTS[effectiveMode];
  const title = paper?.title || 'Untitled';
  const venue = paper?.venue || 'Unknown';
  const abstract = paper?.abstract || '（无摘要，请仅基于标题与元信息谨慎分析，切勿编造实验数据）';
  const codeInfo = paper?.codeUrl
    ? `开源代码: ${paper.codeUrl}${paper.codeStars ? ` (★${paper.codeStars})` : ''}`
    : '暂未发现公开代码';
  const clippedExtra = typeof extraContext === 'string' && extraContext.trim()
    ? `\n正文摘录（引言/结论）：\n${extraContext.trim().slice(0, 2500)}`
    : '';

  const systemPrompt =
    `你是${modeSpec.role}。` +
    '请严格基于提供的论文标题、会议/期刊、摘要、正文摘录与开源信息，输出严格合法的 JSON 对象（不要输出额外 Markdown 说明），包含以下 4 个中文字符串字段：\n' +
    modeSpec.fields;

  const userPrompt =
    `论文标题: ${title}\n` +
    `发表/来源: ${venue}\n` +
    `${codeInfo}\n` +
    `摘要: ${abstract}${clippedExtra}\n\n` +
    '请输出严格 JSON：{"baselineGap":"...","architectureIO":"...","hardwareBenchmarks":"...","codeCritique":"..."}';

  const { content, model } = await callChatCompletion(
    llmConfig,
    [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    { signal, fetchFn, maxTokens: 900, temperature: 0.2 }
  );

  const parsed = parseJsonFromLlmText(content);
  return {
    baselineGap: String(parsed.baselineGap || '摘要未明确说明。').trim(),
    architectureIO: String(parsed.architectureIO || '摘要未明确说明。').trim(),
    hardwareBenchmarks: String(parsed.hardwareBenchmarks || '摘要未明确说明。').trim(),
    codeCritique: String(parsed.codeCritique || '摘要未明确说明。').trim(),
    readingMode: effectiveMode,
    generatedAt: new Date().toISOString(),
    model,
  };
}

/**
 * Batch rerank papers using the user's configured LLM inside the UI page.
 * Caps strictly at `settings.llm.batchLimit`, processes sequentially, and invokes
 * `onItemDone({ paperId, aiScore, aiReason })` immediately after each paper so the
 * UI can persist progress per item even if the panel is closed or cancelled.
 *
 * @param {Array<object>} papers
 * @param {object} settings
 * @param {{ signal?: AbortSignal, onItemDone?: (item: { paperId: string, aiScore: number, aiReason: string, aiTitleZh: string, aiOneLiner: string, aiActionTag: string }) => Promise<void> | void, fetchFn?: typeof fetch }} [options]
 * @returns {Promise<{ results: Array<{ paperId: string, aiScore: number, aiReason: string, aiTitleZh: string, aiOneLiner: string, aiActionTag: string }>, completed: number, total: number, cancelled: boolean }>}
 */
export async function batchRerankPapers(papers, settings, options = {}) {
  const { signal, onItemDone, fetchFn = globalThis.fetch } = options;
  const llmConfig = settings?.llm || {};
  const rawLimit = Number(llmConfig.batchLimit);
  const batchLimit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.floor(rawLimit) : 20;

  const list = Array.isArray(papers) ? papers.slice(0, batchLimit) : [];
  const results = [];
  let cancelled = false;

  let focusDesc = '';
  if (Array.isArray(settings?.topics) && settings.topics.length > 0) {
    focusDesc = settings.topics
      .map((t) => `${t.name}: ${(t.anchors || t.keywords || []).slice(0, 6).join(', ')}`)
      .join('；');
  } else if (Array.isArray(settings?.tracks) && settings.tracks.length > 0) {
    focusDesc = settings.tracks
      .map((t) => `${t.name}: ${(t.anchors || []).slice(0, 6).join(', ')}`)
      .join('；');
  } else {
    focusDesc = '用户已订阅的学术期刊与学科最新高价值论文';
  }

  const readingMode = settings?.readingMode || 'job-engineering';
  const modeSpec = READING_MODE_PROMPTS[readingMode] || READING_MODE_PROMPTS['job-engineering'];
  const actionTags = modeSpec.actionTags;
  const actionTagChoices = actionTags.map((t) => `"${t}"`).join(' | ');
  const modeHint =
    readingMode === 'academic-research'
      ? '侧重科研创新性、实验严谨性与学术延伸价值'
      : readingMode === 'industry-brief'
        ? '侧重技术突破、落地可行性与产业影响'
        : '侧重方法扎实度、工程落地/开源复现价值与面试参考价值';

  const systemPrompt =
    `你是学术论文精排与中文简报助手。用户关注专题：${focusDesc}。评估视角：${modeHint}。\n` +
    '请评估每篇论文对用户的参考价值（0-10分，8-10分为高度契合且方法扎实/有实验或开源证据，5-7分为一般相关，0-4分为偏离关注方向的论文）。\n' +
    `请只输出严格 JSON：{"aiScore": 数字(0到10), "aiTitleZh": "20字以内精准中文标题", "aiOneLiner": "45字以内人话说明(解决啥问题/用啥方法/核心亮点)", "aiActionTag": ${actionTagChoices}, "aiReason": "20字以内简短理由"}`;

  const VALID_ACTION_TAGS = new Set(actionTags);

  for (const paper of list) {
    if (signal?.aborted) {
      cancelled = true;
      break;
    }

    const userPrompt =
      `标题: ${paper.title || ''}\n` +
      `来源: ${paper.venue || ''}\n` +
      `开源: ${paper.codeUrl ? '有代码' : '未知'}\n` +
      `摘要: ${(paper.abstract || '').slice(0, 1200)}`;

    try {
      const { content } = await callChatCompletion(
        llmConfig,
        [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        { signal, fetchFn, maxTokens: 240, temperature: 0.1 }
      );

      const parsed = parseJsonFromLlmText(content);
      const rawScore = Number(parsed.aiScore);
      const aiScore = Number.isFinite(rawScore)
        ? Math.round(Math.max(0, Math.min(10, rawScore)) * 10) / 10
        : 0;
      const aiReason = String(parsed.aiReason || '已完成 AI 评估').trim().slice(0, 100);
      const aiTitleZh = String(parsed.aiTitleZh || '').trim().slice(0, 60);
      const aiOneLiner = String(parsed.aiOneLiner || aiReason).trim().slice(0, 140);
      const rawActionTag = String(parsed.aiActionTag || '').trim();
      const aiActionTag = VALID_ACTION_TAGS.has(rawActionTag)
        ? rawActionTag
        : aiScore >= 8
          ? actionTags[0]
          : aiScore >= 5
            ? actionTags[1]
            : actionTags[2];

      const item = { paperId: paper.id, aiScore, aiReason, aiTitleZh, aiOneLiner, aiActionTag };
      results.push(item);
      if (typeof onItemDone === 'function') {
        await onItemDone(item);
      }
    } catch (err) {
      if (err && err.name === 'AbortError' || signal?.aborted) {
        cancelled = true;
        break;
      }
      throw err;
    }
  }

  return {
    results,
    completed: results.length,
    total: list.length,
    cancelled,
  };
}
