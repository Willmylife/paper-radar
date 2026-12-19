import test from 'node:test';
import assert from 'node:assert/strict';

import {
  normalizeBaseUrl,
  buildLlmErrorMessage,
  testLlmConnection,
  generateInterviewSummary,
  batchRerankPapers,
} from '../src/shared/ai.js';

test('normalizeBaseUrl trims whitespace and strips trailing slashes and /chat/completions', () => {
  assert.equal(normalizeBaseUrl('  https://api.deepseek.com/v1/  '), 'https://api.deepseek.com/v1');
  assert.equal(normalizeBaseUrl('http://localhost:11434///'), 'http://localhost:11434');
  assert.equal(
    normalizeBaseUrl('https://api.openai.com/v1/chat/completions/'),
    'https://api.openai.com/v1'
  );
  assert.equal(normalizeBaseUrl(''), '');
});

test('buildLlmErrorMessage detects localhost/127.0.0.1 403 and CORS failures with OLLAMA_ORIGINS hint', () => {
  const msg403Localhost = buildLlmErrorMessage(new Error('Forbidden'), 'http://localhost:11434/v1', 403);
  assert.match(msg403Localhost, /403/);
  assert.ok(
    msg403Localhost.includes('OLLAMA_ORIGINS="chrome-extension://*"'),
    'Should include exact OLLAMA_ORIGINS instruction'
  );

  const msgCors127 = buildLlmErrorMessage(new TypeError('Failed to fetch'), 'http://127.0.0.1:11434', 0);
  assert.ok(
    msgCors127.includes('OLLAMA_ORIGINS="chrome-extension://*"'),
    'Should include OLLAMA_ORIGINS instruction on 127.0.0.1 network/CORS error'
  );

  const msg401 = buildLlmErrorMessage(new Error('Unauthorized'), 'https://api.deepseek.com/v1', 401);
  assert.match(msg401, /401/);

  const abortErr = new Error('Aborted');
  abortErr.name = 'AbortError';
  assert.match(buildLlmErrorMessage(abortErr, 'https://api.deepseek.com/v1'), /取消|超时/);
});

test('testLlmConnection verifies endpoint and returns model & reply', async () => {
  let calledUrl = '';
  const mockFetch = async (url, init) => {
    calledUrl = url;
    const body = JSON.parse(init.body);
    assert.equal(body.model, 'deepseek-chat');
    return {
      ok: true,
      status: 200,
      json: async () => ({
        model: 'deepseek-chat',
        choices: [{ message: { content: 'OK' } }],
      }),
    };
  };

  const res = await testLlmConnection(
    { baseUrl: 'https://api.deepseek.com/v1/', apiKey: 'sk-test', model: 'deepseek-chat' },
    undefined,
    mockFetch
  );

  assert.equal(calledUrl, 'https://api.deepseek.com/v1/chat/completions');
  assert.equal(res.ok, true);
  assert.equal(res.model, 'deepseek-chat');
  assert.equal(res.reply, 'OK');
});

test('generateInterviewSummary parses 4-point Chinese interview prep card from fenced JSON', async () => {
  const mockFetch = async (url) => {
    assert.equal(url, 'http://localhost:11434/v1/chat/completions');
    return {
      ok: true,
      status: 200,
      json: async () => ({
        model: 'qwen2.5:7b',
        choices: [
          {
            message: {
              content: '```json\n' + JSON.stringify({
                baselineGap: '解决传统 Diffusion Policy 推理延迟高的问题',
                architectureIO: '输入多视角 RGB + 本体状态，输出 7-DoF 末端增量动作',
                hardwareBenchmarks: 'Franka Emika 真机抓取成功率提升 18%',
                codeCritique: '已开源训练代码，面试可能追问双臂协调与高频控制抖动',
              }) + '\n```',
            },
          },
        ],
      }),
    };
  };

  const paper = {
    id: 'arxiv:2601.00001',
    title: 'Fast VLA for Dexterous Manipulation',
    venue: 'arXiv cs.RO',
    abstract: 'We propose a fast vision-language-action policy on Franka.',
    codeUrl: 'https://github.com/example/fast-vla',
    codeStars: 120,
  };

  const summary = await generateInterviewSummary(
    paper,
    { baseUrl: 'http://localhost:11434', apiKey: '', model: 'qwen2.5:7b' },
    undefined,
    mockFetch
  );

  assert.equal(summary.baselineGap, '解决传统 Diffusion Policy 推理延迟高的问题');
  assert.equal(summary.architectureIO, '输入多视角 RGB + 本体状态，输出 7-DoF 末端增量动作');
  assert.equal(summary.hardwareBenchmarks, 'Franka Emika 真机抓取成功率提升 18%');
  assert.equal(summary.codeCritique, '已开源训练代码，面试可能追问双臂协调与高频控制抖动');
  assert.equal(summary.model, 'qwen2.5:7b');
  assert.ok(Date.parse(summary.generatedAt) > 0);
});

test('batchRerankPapers caps at settings.llm.batchLimit and invokes onItemDone per paper', async () => {
  const papers = [
    { id: 'p1', title: 'Paper 1', venue: 'RA-L', abstract: 'VLA manipulation' },
    { id: 'p2', title: 'Paper 2', venue: 'CoRL', abstract: 'Humanoid locomotion RL' },
    { id: 'p3', title: 'Paper 3', venue: 'arXiv', abstract: 'Drone SLAM' },
  ];

  const persisted = [];
  let fetchCalls = 0;

  const mockFetch = async () => {
    fetchCalls += 1;
    if (fetchCalls === 1) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  aiScore: 9.5,
                  aiTitleZh: '高速灵巧手 VLA 策略',
                  aiOneLiner: '用流匹配加速双臂灵巧手操作，Franka 真机成功率 92%。',
                  aiActionTag: '值得复现',
                  aiReason: '理由 1',
                }),
              },
            },
          ],
        }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                aiScore: 6.5,
                aiReason: '理由 2',
                aiActionTag: '无效标签',
              }),
            },
          },
        ],
      }),
    };
  };

  const result = await batchRerankPapers(
    papers,
    {
      llm: {
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: 'sk-test',
        model: 'deepseek-chat',
        batchLimit: 2,
      },
    },
    {
      fetchFn: mockFetch,
      onItemDone: async (item) => {
        persisted.push(item);
      },
    }
  );

  assert.equal(fetchCalls, 2);
  assert.equal(result.completed, 2);
  assert.equal(result.total, 2);
  assert.equal(result.cancelled, false);
  assert.deepEqual(persisted, [
    {
      paperId: 'p1',
      aiScore: 9.5,
      aiReason: '理由 1',
      aiTitleZh: '高速灵巧手 VLA 策略',
      aiOneLiner: '用流匹配加速双臂灵巧手操作，Franka 真机成功率 92%。',
      aiActionTag: '值得复现',
    },
    {
      paperId: 'p2',
      aiScore: 6.5,
      aiReason: '理由 2',
      aiTitleZh: '',
      aiOneLiner: '理由 2',
      aiActionTag: '面试谈资',
    },
  ]);
});

test('batchRerankPapers stops cleanly on AbortSignal cancellation and preserves completed items', async () => {
  const papers = [
    { id: 'p1', title: 'Paper 1', venue: 'RA-L', abstract: 'VLA' },
    { id: 'p2', title: 'Paper 2', venue: 'CoRL', abstract: 'RL' },
    { id: 'p3', title: 'Paper 3', venue: 'RSS', abstract: 'Sim2Real' },
  ];

  const controller = new AbortController();
  const persisted = [];

  const mockFetch = async (_url, init) => {
    if (init.signal?.aborted) {
      const err = new Error('Aborted');
      err.name = 'AbortError';
      throw err;
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({ aiScore: 9, aiReason: '强相关' }),
            },
          },
        ],
      }),
    };
  };

  const result = await batchRerankPapers(
    papers,
    {
      llm: {
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: 'sk-test',
        model: 'deepseek-chat',
        batchLimit: 10,
      },
    },
    {
      signal: controller.signal,
      fetchFn: mockFetch,
      onItemDone: async (item) => {
        persisted.push(item);
        // Cancel immediately after the first item is persisted
        controller.abort();
      },
    }
  );

  assert.equal(result.cancelled, true);
  assert.equal(result.completed, 1);
  assert.equal(persisted.length, 1);
  assert.equal(persisted[0].paperId, 'p1');
  assert.equal(persisted[0].aiActionTag, '值得复现');
});

test('batchRerankPapers normalizes aiActionTag fallback for low scores', async () => {
  const mockFetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      choices: [
        {
          message: {
            content: JSON.stringify({ aiScore: 3.5, aiReason: '偏无人机方向' }),
          },
        },
      ],
    }),
  });

  const persisted = [];
  await batchRerankPapers(
    [{ id: 'p-low', title: 'Drone Nav', venue: 'arXiv', abstract: 'UAV' }],
    { llm: { baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk', model: 'deepseek-chat', batchLimit: 5 } },
    { fetchFn: mockFetch, onItemDone: async (item) => persisted.push(item) }
  );

  assert.equal(persisted[0].aiActionTag, '了解即可');
  assert.equal(persisted[0].aiOneLiner, '偏无人机方向');
});

test('testLlmConnection preserves query strings when building /chat/completions URL', async () => {
  let calledUrl = '';
  const mockFetch = async (url) => {
    calledUrl = url;
    return {
      ok: true,
      status: 200,
      json: async () => ({
        model: 'gpt-4o',
        choices: [{ message: { content: 'OK' } }],
      }),
    };
  };

  await testLlmConnection(
    {
      baseUrl: 'https://example.openai.azure.com/openai/deployments/gpt4o/?api-version=2024-06-01',
      apiKey: 'az-key',
      model: 'gpt-4o',
    },
    undefined,
    mockFetch
  );

  assert.equal(
    calledUrl,
    'https://example.openai.azure.com/openai/deployments/gpt4o/chat/completions?api-version=2024-06-01'
  );
});

test('generateInterviewSummary handles multi-fence responses and backticks inside JSON values', async () => {
  const mockFetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      model: 'deepseek-chat',
      choices: [
        {
          message: {
            content:
              '思考过程：\n```text\n先分析摘要\n```\n最终结果：\n```json\n' +
              JSON.stringify({
                baselineGap: '改进了 `DiffusionPolicy` 的多步推理耗时',
                architectureIO: 'RGB-D + 本体状态 -> 7-DoF 关节位置',
                hardwareBenchmarks: 'UR5e 真机成功率 85%',
                codeCritique: '仓库含 `train.py` 但缺少标定脚本',
              }) +
              '\n```',
          },
        },
      ],
    }),
  });

  const summary = await generateInterviewSummary(
    { id: 'p-fence', title: 'Test Fence', venue: 'CoRL', abstract: 'Test' },
    { baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk-test', model: 'deepseek-chat' },
    undefined,
    mockFetch
  );

  assert.equal(summary.baselineGap, '改进了 `DiffusionPolicy` 的多步推理耗时');
  assert.equal(summary.codeCritique, '仓库含 `train.py` 但缺少标定脚本');
});

test('generateInterviewSummary adapts system prompt and returns readingMode for all 3 modes', async () => {
  const capturedPrompts = [];
  const mockFetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    capturedPrompts.push(body.messages[0].content);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        model: 'deepseek-chat',
        choices: [
          {
            message: {
              content: JSON.stringify({
                baselineGap: '问题背景',
                architectureIO: '核心方法',
                hardwareBenchmarks: '实验结论',
                codeCritique: '局限性',
              }),
            },
          },
        ],
      }),
    };
  };

  const paper = { id: 'bio-1', title: 'CRISPR-Cas9 Delivery', venue: 'Nature', abstract: 'Gene editing' };
  const llm = { baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk', model: 'deepseek-chat' };

  const resAcademic = await generateInterviewSummary(paper, llm, undefined, mockFetch, 'academic-research');
  const resIndustry = await generateInterviewSummary(paper, llm, undefined, mockFetch, 'industry-brief');
  const resJob = await generateInterviewSummary(paper, llm, undefined, mockFetch, 'job-engineering');

  assert.equal(resAcademic.readingMode, 'academic-research');
  assert.equal(resIndustry.readingMode, 'industry-brief');
  assert.equal(resJob.readingMode, 'job-engineering');
  assert.match(capturedPrompts[0], /学术科研同行/);
  assert.match(capturedPrompts[1], /产业分析师/);
  assert.match(capturedPrompts[2], /算法面试官/);
});

test('batchRerankPapers uses dynamic settings.topics and readingMode in prompt', async () => {
  let sysPrompt = '';
  const mockFetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    sysPrompt = body.messages[0].content;
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                aiScore: 9,
                aiTitleZh: '基因编辑新载体',
                aiOneLiner: '提出高效脂质纳米颗粒递送方案。',
                aiActionTag: '值得复现',
                aiReason: '契合生医专题',
              }),
            },
          },
        ],
      }),
    };
  };

  const persisted = [];
  await batchRerankPapers(
    [{ id: 'nat-1', title: 'LNP Delivery', venue: 'Nature', abstract: 'mRNA' }],
    {
      readingMode: 'academic-research',
      topics: [{ id: 'gene-edit', name: '基因编辑与递送', anchors: ['CRISPR', 'LNP'] }],
      llm: { baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk', model: 'deepseek-chat', batchLimit: 5 },
    },
    { fetchFn: mockFetch, onItemDone: async (item) => persisted.push(item) }
  );

  assert.match(sysPrompt, /基因编辑与递送/);
  assert.match(sysPrompt, /科研创新性/);
  assert.equal(persisted[0].aiTitleZh, '基因编辑新载体');
  assert.equal(persisted[0].aiActionTag, '必读精研');
});

test('batchRerankPapers uses readingMode-specific actionTags for academic-research and industry-brief', async () => {
  const prompts = [];
  let callIdx = 0;
  const mockFetch = async (_url, init) => {
    callIdx += 1;
    const body = JSON.parse(init.body);
    prompts.push(body.messages[0].content);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                aiScore: 6.5,
                aiTitleZh: '测试标题',
                aiOneLiner: '测试一句话',
                aiReason: '测试理由',
              }),
            },
          },
        ],
      }),
    };
  };

  const r1 = [];
  await batchRerankPapers(
    [{ id: 'p1', title: 'T1', venue: 'Nature', abstract: 'A1' }],
    {
      readingMode: 'academic-research',
      llm: { baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk', model: 'deepseek-chat', batchLimit: 5 },
    },
    { fetchFn: mockFetch, onItemDone: async (item) => r1.push(item) }
  );
  assert.match(prompts[0], /必读精研/);
  assert.equal(r1[0].aiActionTag, '方法参考');

  const r2 = [];
  await batchRerankPapers(
    [{ id: 'p2', title: 'T2', venue: 'Nature', abstract: 'A2' }],
    {
      readingMode: 'industry-brief',
      llm: { baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk', model: 'deepseek-chat', batchLimit: 5 },
    },
    { fetchFn: mockFetch, onItemDone: async (item) => r2.push(item) }
  );
  assert.match(prompts[1], /重点跟进/);
  assert.equal(r2[0].aiActionTag, '趋势参考');
});

test('generateInterviewSummary includes extraContext truncated to 2500 chars', async () => {
  let userPrompt = '';
  const mockFetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    userPrompt = body.messages[1].content;
    return {
      ok: true,
      status: 200,
      json: async () => ({
        model: 'deepseek-chat',
        choices: [
          {
            message: {
              content: JSON.stringify({
                baselineGap: 'A',
                architectureIO: 'B',
                hardwareBenchmarks: 'C',
                codeCritique: 'D',
              }),
            },
          },
        ],
      }),
    };
  };

  const longExtra = 'Z'.repeat(3000);
  await generateInterviewSummary(
    { id: 'p-extra', title: 'Paper', venue: 'arXiv', abstract: 'Short abstract' },
    { baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk', model: 'deepseek-chat' },
    undefined,
    mockFetch,
    'academic-research',
    longExtra
  );

  assert.match(userPrompt, /正文摘录（引言\/结论）/);
  const zCount = (userPrompt.match(/Z/g) || []).length;
  assert.equal(zCount, 2500);
});
