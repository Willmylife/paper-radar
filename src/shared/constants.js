export const STORAGE_KEYS = {
  PAPERS: 'papersById',
  USER_STATE: 'userStateById',
  SETTINGS: 'settings',
  SYNC_META: 'syncMeta'
};

export const ALARM_NAME = 'paper-radar-periodic-sync';

export const MSG = {
  SYNC_NOW: 'SYNC_NOW',
  UPDATE_BADGE: 'UPDATE_BADGE',
  UPDATE_ALARM: 'UPDATE_ALARM',
  GET_SYNC_STATUS: 'GET_SYNC_STATUS',
  SEARCH_ONLINE: 'SEARCH_ONLINE',
  SEARCH_JOURNALS: 'SEARCH_JOURNALS',
  FETCH_PAPER_DETAIL: 'FETCH_PAPER_DETAIL',
  FETCH_ARXIV_HTML: 'FETCH_ARXIV_HTML',
  FETCH_PAPER_REFS: 'FETCH_PAPER_REFS',
  ADD_SINGLE_PAPER: 'ADD_SINGLE_PAPER'
};

export const READING_STATUS = {
  UNREAD: 'unread',
  TO_READ: 'to-read',
  DONE: 'done'
};

export const READING_MODES = {
  'job-engineering': {
    id: 'job-engineering',
    name: '求职工程',
    label: '求职 / 工程落地视角',
    cardTitle: 'AI 面试与工程速读',
    actionTags: ['值得复现', '面试谈资', '了解即可'],
    labels: {
      baselineGap: '核心痛点与改进',
      architectureIO: '架构与输入输出',
      hardwareBenchmarks: '实验平台与基准',
      codeCritique: '复现门槛与面试追问'
    }
  },
  'academic-research': {
    id: 'academic-research',
    name: '科研读论文',
    label: '科研读论文视角',
    cardTitle: 'AI 科研精读卡',
    actionTags: ['必读精研', '方法参考', '了解即可'],
    labels: {
      baselineGap: '研究问题与动机',
      architectureIO: '核心方法与创新',
      hardwareBenchmarks: '实验设计与主要结论',
      codeCritique: '局限性与后续研究思路'
    }
  },
  'industry-brief': {
    id: 'industry-brief',
    name: '行业速扫',
    label: '行业趋势速扫视角',
    cardTitle: 'AI 行业速扫卡',
    actionTags: ['重点跟进', '趋势参考', '了解即可'],
    labels: {
      baselineGap: '一句话讲清在干嘛',
      architectureIO: '技术路线与关键突破',
      hardwareBenchmarks: '落地场景与效果证据',
      codeCritique: '成熟度与投入建议'
    }
  }
};

export const ARXIV_CATEGORIES = [
  { code: 'cs.AI', name: '人工智能 (cs.AI)' },
  { code: 'cs.CL', name: '自然语言处理 (cs.CL)' },
  { code: 'cs.CV', name: '计算机视觉 (cs.CV)' },
  { code: 'cs.LG', name: '机器学习 (cs.LG)' },
  { code: 'cs.RO', name: '机器人 (cs.RO)' },
  { code: 'cs.SE', name: '软件工程 (cs.SE)' },
  { code: 'cs.SY', name: '系统与控制 (cs.SY)' },
  { code: 'stat.ML', name: '统计机器学习 (stat.ML)' },
  { code: 'eess.SY', name: '系统与控制 (eess.SY)' },
  { code: 'eess.IV', name: '图像与视频处理 (eess.IV)' },
  { code: 'q-bio.BM', name: '生物分子 (q-bio.BM)' },
  { code: 'q-bio.NC', name: '神经与认知 (q-bio.NC)' },
  { code: 'physics.comp-ph', name: '计算物理 (physics.comp-ph)' },
  { code: 'cond-mat.mtrl-sci', name: '材料科学 (cond-mat.mtrl-sci)' },
  { code: 'math.OC', name: '优化与控制 (math.OC)' },
  { code: 'q-fin.ST', name: '统计金融 (q-fin.ST)' }
];

export const BUCKETS = [
  {
    id: 'vla-general',
    name: 'VLA 与通用操作',
    shortName: 'VLA操作',
    icon: '🦾',
    description: '视觉-语言-动作大模型、模仿学习、扩散/流匹配策略与通用操作'
  },
  {
    id: 'dexterous-contact',
    name: '灵巧手与精细接触',
    shortName: '灵巧接触',
    icon: '🤏',
    description: '灵巧手、双臂协同、触觉/力控、装配与柔性体精细操作'
  },
  {
    id: 'loco-wbc',
    name: '人形/足式与全身运控',
    shortName: '运控WBC',
    icon: '🦿',
    description: '人形/四足运动控制、全身控制 (WBC)、步态与高动态运动'
  },
  {
    id: 'sim2real-rl',
    name: 'Sim2Real 与仿真训练',
    shortName: 'Sim2Real',
    icon: '🔁',
    description: '仿真到真机迁移、域随机化、奖励设计、强化学习与系统辨识'
  },
  {
    id: 'survey-bench',
    name: '综述与基准数据集',
    shortName: '综述基准',
    icon: '📚',
    description: '领域综述 (Survey)、评测基准 (Benchmark) 与大规模机器人数据集'
  }
];

export const TRACKS = [
  {
    id: 'vla-manip',
    name: '机械臂操作 / VLA 算法',
    shortLabel: 'VLA/操作',
    anchors: [
      'vision-language-action',
      'vla',
      'robotic manipulation',
      'dexterous manipulation',
      'bimanual',
      'mobile manipulation',
      'teleoperation',
      'visuomotor',
      'grasp',
      'grasping',
      'pick-and-place',
      'in-hand manipulation',
      'cloth manipulation',
      'deformable object',
      'tactile manipulation',
      'embodied ai',
      'embodied agent',
      'robot foundation model',
      'generalist robot policy'
    ],
    methods: [
      'diffusion policy',
      'action chunking',
      'act',
      'flow matching',
      'imitation learning',
      'behavior cloning',
      'openvla',
      'octo',
      'pi0',
      'pi-0',
      'rt-2',
      'rt-x',
      'aloha',
      'umi',
      'dp3',
      '3d diffusion',
      'keypoint',
      'affordance',
      'spatialvla',
      'cogact',
      'rdt',
      'gr00t',
      'libero',
      'robosuite',
      'calvin',
      'rlbench',
      'simplerenv',
      'maniskill',
      'droid',
      'oxe',
      'open x-embodiment',
      'bridgedata'
    ],
    chineseAliases: [
      '具身智能',
      '机械臂',
      '灵巧手',
      '双手操作',
      '视觉语言动作',
      '模仿学习',
      '遥操作',
      '扩散策略',
      '抓取',
      '移动操作'
    ]
  },
  {
    id: 'loco-rl',
    name: '运动控制 / 强化学习',
    shortLabel: '运控/RL',
    anchors: [
      'humanoid',
      'quadruped',
      'bipedal',
      'legged locomotion',
      'whole-body control',
      'wbc',
      'loco-manipulation',
      'locomotion',
      'parkour',
      'agile locomotion',
      'sim-to-real',
      'sim2real',
      'reinforcement learning',
      'model predictive control',
      'mpc',
      'trajectory optimization',
      'contact-rich',
      'force control',
      'impedance control',
      'compliant control'
    ],
    methods: [
      'ppo',
      'sac',
      'teacher-student',
      'privileged learning',
      'rma',
      'domain randomization',
      'isaac gym',
      'isaac lab',
      'mujoco',
      'brax',
      'genesis',
      'unitree',
      'g1',
      'h1',
      'go2',
      'anymal',
      'spot',
      'amp',
      'adversarial motion priors',
      'motion tracking',
      'humanoid-gym',
      'asap',
      'exbody',
      'hover',
      'h2o',
      'omnih2o',
      'cbf',
      'control barrier function',
      'operational space control'
    ],
    chineseAliases: [
      '人形机器人',
      '四足机器人',
      '双足',
      '全身控制',
      '运动控制',
      '强化学习',
      '虚实迁移',
      '力控',
      '阻抗控制',
      '跑酷'
    ]
  }
];

export const DEFAULT_NEGATIVE_KEYWORDS = [
  'uav',
  'quadrotor',
  'drone',
  'aerial',
  'underwater',
  'auv',
  'autonomous driving',
  'self-driving',
  'traffic',
  'lane',
  'surgical',
  'catheter',
  'endoscope',
  'slam',
  'odometry',
  'swarm',
  'consensus',
  'exoskeleton',
  'prosthetic'
];

export const DEFAULT_LAB_WHITELIST = [
  'Physical Intelligence',
  'Stanford',
  'Berkeley',
  'ETH Zurich',
  'MIT',
  'CMU',
  'Unitree',
  'NVIDIA',
  'DeepMind',
  'Toyota Research',
  'Agibot',
  'Galbot',
  'Shanghai AI Lab',
  'Tsinghua',
  'Peking University'
];

export const PRESET_SOURCES = [
  {
    id: 'arxiv-cs-ro',
    name: 'arXiv cs.RO (Robotics)',
    kind: 'arxiv',
    venue: 'arXiv cs.RO',
    query: 'cat:cs.RO',
    rssFallbackUrl: 'https://rss.arxiv.org/rss/cs.RO',
    lookbackDays: 3,
    maxResults: 50,
    enabledByDefault: true
  },
  {
    id: 'arxiv-ml-robotics',
    name: 'arXiv cs.LG / cs.CV (Embodied AI)',
    kind: 'arxiv',
    venue: 'arXiv ML/CV',
    query: '(cat:cs.LG OR cat:cs.CV) AND (all:"robotic manipulation" OR all:"vision-language-action" OR all:"humanoid" OR all:"legged locomotion" OR all:"embodied ai" OR all:"sim-to-real")',
    rssFallbackUrl: 'https://rss.arxiv.org/rss/cs.LG+cs.CV',
    lookbackDays: 3,
    maxResults: 40,
    enabledByDefault: true
  },
  {
    id: 'ieee-ral',
    name: 'IEEE RA-L',
    kind: 'rss',
    venue: 'IEEE RA-L',
    rssUrl: 'https://ieeexplore.ieee.org/rss/TOC7083369.XML',
    openAlexId: 'S4210169774',
    enabledByDefault: true
  },
  {
    id: 'ieee-tro',
    name: 'IEEE T-RO',
    kind: 'rss',
    venue: 'IEEE T-RO',
    rssUrl: 'https://ieeexplore.ieee.org/rss/TOC8860.XML',
    openAlexId: 'S144620930',
    enabledByDefault: true
  },
  {
    id: 'science-robotics',
    name: 'Science Robotics',
    kind: 'rss',
    venue: 'Science Robotics',
    rssUrl: 'https://www.science.org/action/showFeed?type=etoc&feed=rss&jc=scirobotics',
    openAlexId: 'S4210196297',
    enabledByDefault: true
  },
  {
    id: 'ijrr',
    name: 'IJRR',
    kind: 'openalex',
    venue: 'IJRR',
    issn: '0278-3649|1741-3176',
    lookbackDays: 45,
    enabledByDefault: true
  },
  {
    id: 'corl',
    name: 'CoRL (OpenReview)',
    kind: 'openreview',
    venue: 'CoRL',
    invitationPrefix: 'robot-learning.org/CoRL',
    openAlexSearch: 'Conference on Robot Learning',
    enabledByDefault: false
  },
  {
    id: 'rss-icra',
    name: 'RSS / ICRA (OpenAlex)',
    kind: 'openalex',
    venue: 'RSS / ICRA',
    doiPrefix: '10.15607',
    searchQuery: 'robotics manipulation locomotion',
    lookbackDays: 60,
    enabledByDefault: false
  },
  {
    id: 'hf-daily',
    name: 'HuggingFace Daily Papers',
    kind: 'hf-daily',
    venue: 'HF Daily',
    apiUrl: 'https://huggingface.co/api/daily_papers',
    enabledByDefault: true
  }
];

export const DOMAIN_PACKS = [
  {
    id: 'embodied-ai',
    name: '具身智能与机器人',
    description: '覆盖 VLA 操作、灵巧手、人形/足式运控与 Sim2Real，附带 IEEE RA-L/T-RO、Science Robotics 与 IJRR。',
    readingMode: 'job-engineering',
    journals: [
      {
        id: 'ieee-ral',
        name: 'IEEE RA-L',
        issn: '2377-3766',
        rssUrl: 'https://ieeexplore.ieee.org/rss/TOC7083369.XML',
        openAlexId: 'S4210169774',
        enabled: true
      },
      {
        id: 'ieee-tro',
        name: 'IEEE T-RO',
        issn: '1552-3098',
        rssUrl: 'https://ieeexplore.ieee.org/rss/TOC8860.XML',
        openAlexId: 'S144620930',
        enabled: true
      },
      {
        id: 'science-robotics',
        name: 'Science Robotics',
        issn: '2470-9476',
        rssUrl: 'https://www.science.org/action/showFeed?type=etoc&feed=rss&jc=scirobotics',
        openAlexId: 'S4210196297',
        enabled: true
      },
      {
        id: 'ijrr',
        name: 'IJRR',
        issn: '0278-3649|1741-3176',
        enabled: true
      }
    ],
    arxivCategories: ['cs.RO'],
    enableHfDaily: true,
    topics: [
      {
        id: 'vla-general',
        name: 'VLA 与通用操作',
        shortName: 'VLA操作',
        anchors: ['vision-language-action', 'vla', 'robotic manipulation', 'mobile manipulation', 'visuomotor', 'generalist robot', 'robot foundation model', 'grasp', 'grasping', 'pick-and-place', 'teleoperation', 'embodied ai'],
        methods: ['diffusion policy', 'flow matching', 'action chunking', 'imitation learning', 'behavior cloning', 'openvla', 'octo', 'pi0', 'pi-0', 'aloha', 'umi', 'libero', 'robosuite', 'calvin'],
        chineseAliases: ['具身智能', '机械臂', '模仿学习', '视觉语言动作']
      },
      {
        id: 'dexterous-contact',
        name: '灵巧手与精细接触',
        shortName: '灵巧接触',
        anchors: ['dexterous hand', 'dexterous manipulation', 'in-hand manipulation', 'bimanual', 'dual-arm', 'tactile', 'force control', 'impedance control', 'compliant control', 'contact-rich', 'peg-in-hole', 'assembly', 'deformable'],
        methods: ['allegro hand', 'shadow hand', 'leap hand', 'operational space control'],
        chineseAliases: ['灵巧手', '双臂', '触觉', '力控', '装配', '柔性体']
      },
      {
        id: 'loco-wbc',
        name: '人形/足式与全身运控',
        shortName: '运控WBC',
        anchors: ['humanoid', 'quadruped', 'bipedal', 'legged locomotion', 'locomotion', 'whole-body control', 'wbc', 'loco-manipulation', 'gait', 'parkour', 'agile locomotion'],
        methods: ['unitree', 'g1', 'h1', 'go2', 'anymal', 'amp', 'adversarial motion priors', 'motion tracking', 'asap', 'exbody', 'h2o'],
        chineseAliases: ['人形机器人', '四足机器人', '双足', '全身控制', '运动控制', '步态']
      },
      {
        id: 'sim2real-rl',
        name: 'Sim2Real 与仿真训练',
        shortName: 'Sim2Real',
        anchors: ['sim-to-real', 'sim2real', 'domain randomization', 'system identification', 'reinforcement learning', 'reward shaping', 'privileged learning', 'teacher-student'],
        methods: ['ppo', 'sac', 'mpc', 'model predictive control', 'isaac gym', 'isaac lab', 'mujoco', 'brax', 'genesis', 'rma'],
        chineseAliases: ['虚实迁移', '强化学习', '仿真']
      },
      {
        id: 'survey-bench',
        name: '综述与基准数据集',
        shortName: '综述基准',
        anchors: ['survey', 'benchmark', 'dataset', 'review', 'taxonomy', 'leaderboard', 'evaluation suite'],
        methods: ['oxe', 'open x-embodiment', 'bridgedata', 'droid', 'maniskill', 'simplerenv'],
        chineseAliases: ['综述', '基准', '数据集']
      }
    ],
    negativeKeywords: DEFAULT_NEGATIVE_KEYWORDS,
    labWhitelist: DEFAULT_LAB_WHITELIST
  },
  {
    id: 'llm-nlp',
    name: '大模型与 NLP',
    description: '聚焦 LLM 预训练、后训练对齐、Agent 推理、RAG 与评测安全，订阅 TACL、CL 与 JMLR。',
    readingMode: 'job-engineering',
    journals: [
      { id: 'tacl', name: 'TACL', issn: '2307-387X', enabled: true },
      { id: 'comp-ling', name: 'Computational Linguistics', issn: '0891-2017', enabled: true },
      { id: 'jmlr', name: 'JMLR', issn: '1532-4435', enabled: true }
    ],
    arxivCategories: ['cs.CL', 'cs.AI', 'cs.LG'],
    enableHfDaily: true,
    topics: [
      {
        id: 'pretrain-arch',
        name: '预训练与架构',
        shortName: '预训练架构',
        anchors: ['large language model', 'llm', 'foundation model', 'pre-training', 'pretraining', 'transformer', 'mixture of experts', 'moe', 'long context', 'state space model', 'mamba'],
        methods: ['flashattention', 'rotary position', 'rope', 'kv cache', 'speculative decoding', 'scaling law', 'sparse attention'],
        chineseAliases: ['大语言模型', '预训练', '长上下文']
      },
      {
        id: 'posttrain-align',
        name: '后训练与对齐',
        shortName: '后训练对齐',
        anchors: ['rlhf', 'dpo', 'alignment', 'instruction tuning', 'fine-tuning', 'reinforcement learning from', 'reward model', 'synthetic data'],
        methods: ['ppo', 'grpo', 'lora', 'qlora', 'direct preference optimization', 'constitutional ai'],
        chineseAliases: ['对齐', '微调', '奖励模型']
      },
      {
        id: 'agent-reasoning',
        name: 'Agent 与推理',
        shortName: 'Agent推理',
        anchors: ['reasoning', 'chain-of-thought', 'llm agent', 'autonomous agent', 'tool use', 'function calling', 'planning', 'multi-agent', 'code generation'],
        methods: ['cot', 'mcts', 'tree of thoughts', 'react', 'swe-bench', 'math'],
        chineseAliases: ['智能体', '推理', '代码生成']
      },
      {
        id: 'rag-multimodal',
        name: '检索与多模态',
        shortName: '检索多模态',
        anchors: ['retrieval-augmented', 'rag', 'multimodal', 'vision-language', 'vlm', 'knowledge graph', 'embedding'],
        methods: ['dense retrieval', 'reranker', 'clip', 'llava', 'qwen-vl'],
        chineseAliases: ['检索增强', '多模态']
      },
      {
        id: 'eval-safety',
        name: '评测与安全',
        shortName: '评测安全',
        anchors: ['benchmark', 'evaluation', 'hallucination', 'jailbreak', 'safety', 'red teaming', 'watermarking', 'survey'],
        methods: ['mmlu', 'humaneval', 'arena', 'mechanistic interpretability'],
        chineseAliases: ['幻觉', '安全', '评测', '综述']
      }
    ],
    negativeKeywords: ['uav', 'quadrotor', 'surgical', 'catheter', 'underwater'],
    labWhitelist: ['OpenAI', 'Anthropic', 'DeepMind', 'Meta AI', 'Stanford', 'Berkeley', 'MIT', 'CMU', 'Tsinghua', 'Peking University', 'Qwen', 'DeepSeek'],
  },
  {
    id: 'cv-multimodal',
    name: '计算机视觉与多模态',
    description: '聚焦多模态理解、视频生成、3D 空间感知与检测分割，订阅 IEEE TPAMI、IJCV 与 IEEE TIP。',
    readingMode: 'academic-research',
    journals: [
      { id: 'ieee-tpami', name: 'IEEE TPAMI', issn: '0162-8828', enabled: true },
      { id: 'ijcv', name: 'IJCV', issn: '0920-5691', enabled: true },
      { id: 'ieee-tip', name: 'IEEE TIP', issn: '1057-7149', enabled: true }
    ],
    arxivCategories: ['cs.CV'],
    enableHfDaily: true,
    topics: [
      {
        id: 'vlm-multimodal',
        name: '多模态理解',
        shortName: '多模态理解',
        anchors: ['vision-language', 'multimodal', 'vlm', 'visual question answering', 'image-text', 'video understanding', 'ocr'],
        methods: ['clip', 'siglip', 'vit', 'vision transformer', 'llava'],
        chineseAliases: ['多模态', '视觉语言']
      },
      {
        id: 'gen-video',
        name: '生成与视频',
        shortName: '生成视频',
        anchors: ['diffusion model', 'text-to-image', 'text-to-video', 'video generation', 'image editing', 'flow matching', 'world model'],
        methods: ['dit', 'latent diffusion', 'controlnet', 'lora', 'consistency model'],
        chineseAliases: ['扩散模型', '视频生成', '图像生成']
      },
      {
        id: '3d-spatial',
        name: '3D 与空间感知',
        shortName: '3D感知',
        anchors: ['3d reconstruction', 'gaussian splatting', 'nerf', 'point cloud', 'depth estimation', 'pose estimation', 'novel view synthesis'],
        methods: ['3dgs', 'dust3r', 'slam', 'mesh'],
        chineseAliases: ['三维重建', '高斯泼溅', '深度估计']
      },
      {
        id: 'det-seg',
        name: '检测与分割',
        shortName: '检测分割',
        anchors: ['object detection', 'semantic segmentation', 'instance segmentation', 'panoptic', 'tracking', 'open-vocabulary'],
        methods: ['sam', 'segment anything', 'detr', 'yolo', 'dinov2'],
        chineseAliases: ['目标检测', '语义分割']
      },
      {
        id: 'cv-bench',
        name: '综述与基准',
        shortName: '综述基准',
        anchors: ['survey', 'benchmark', 'dataset', 'review'],
        methods: ['imagenet', 'coco', 'eval'],
        chineseAliases: ['综述', '基准', '数据集']
      }
    ],
    negativeKeywords: ['clinical trial', 'patient cohort', 'catheter'],
    labWhitelist: ['Stanford', 'Berkeley', 'MIT', 'CMU', 'ETH Zurich', 'DeepMind', 'NVIDIA', 'Meta', 'Tsinghua', 'Peking University', 'Shanghai AI Lab']
  },
  {
    id: 'biomed',
    name: '生物医学与生命科学',
    description: '聚焦蛋白质与分子设计、基因组与单细胞、临床影像与药物发现，订阅 Nature、Science、Cell 等顶刊。',
    readingMode: 'academic-research',
    journals: [
      { id: 'nature', name: 'Nature', issn: '0028-0836', enabled: true },
      { id: 'science', name: 'Science', issn: '0036-8075', enabled: true },
      { id: 'cell', name: 'Cell', issn: '0092-8674', enabled: true },
      { id: 'nature-medicine', name: 'Nature Medicine', issn: '1078-8956', enabled: true },
      { id: 'nature-biotech', name: 'Nature Biotechnology', issn: '1087-0156', enabled: true }
    ],
    arxivCategories: ['q-bio.BM'],
    enableHfDaily: false,
    topics: [
      {
        id: 'protein-ai',
        name: '蛋白质与分子设计',
        shortName: '蛋白分子',
        anchors: ['protein', 'protein folding', 'protein design', 'molecular', 'antibody', 'structural biology', 'cryo-em'],
        methods: ['alphafold', 'esm', 'rfdiffusion', 'equivariant', 'graph neural network'],
        chineseAliases: ['蛋白质', '分子设计', '结构生物学']
      },
      {
        id: 'genomics-singlecell',
        name: '基因组与单细胞',
        shortName: '基因单细胞',
        anchors: ['single-cell', 'genomics', 'transcriptomics', 'rna-seq', 'spatial transcriptomics', 'crispr', 'epigenetics'],
        methods: ['scgpt', 'geneformer', 'foundation model', 'atac-seq'],
        chineseAliases: ['单细胞', '基因组', '转录组']
      },
      {
        id: 'clinical-ai',
        name: '临床与医学影像',
        shortName: '临床影像',
        anchors: ['clinical', 'medical imaging', 'radiology', 'pathology', 'diagnosis', 'ehr', 'electronic health record', 'biomedical'],
        methods: ['ct', 'mri', 'whole slide image', 'survival analysis'],
        chineseAliases: ['临床', '医学影像', '病理']
      },
      {
        id: 'drug-discovery',
        name: '药物发现',
        shortName: '药物发现',
        anchors: ['drug discovery', 'drug design', 'binding affinity', 'molecular docking', 'small molecule', 'pharmacokinetics'],
        methods: ['admet', 'qsar', 'virtual screening', 'generative chemistry'],
        chineseAliases: ['药物发现', '分子对接']
      },
      {
        id: 'bio-review',
        name: '综述与资源',
        shortName: '综述资源',
        anchors: ['survey', 'review', 'benchmark', 'database', 'atlas', 'dataset'],
        methods: ['biobank', 'uk biobank', 'benchmarking'],
        chineseAliases: ['综述', '数据库', '图谱']
      }
    ],
    negativeKeywords: ['quadrotor', 'autonomous driving', 'cryptocurrency'],
    labWhitelist: ['Broad Institute', 'Harvard', 'Stanford', 'MIT', 'DeepMind', 'EMBL', 'Max Planck', 'Tsinghua', 'Peking University']
  },
  {
    id: 'blank',
    name: '空白自定义',
    description: '从零开始自由搜索并订阅任意期刊、arXiv 分类与自定义专题。',
    readingMode: 'academic-research',
    journals: [],
    arxivCategories: [],
    enableHfDaily: false,
    topics: [],
    negativeKeywords: [],
    labWhitelist: []
  }
];

export const DEFAULT_SETTINGS = {
  activePackId: 'embodied-ai',
  onboardingCompleted: false,
  readingMode: 'job-engineering',
  refreshHours: 6,
  inboxScoreThreshold: 4,
  inboxWindowDays: 7,
  journalInboxWindowDays: 45,
  topPerBucket: 2,
  topBriefLimit: 10,
  theme: 'system',
  maxUnstarredPapers: 1500,
  pruneDays: 90,
  journals: DOMAIN_PACKS[0].journals,
  arxivCategories: DOMAIN_PACKS[0].arxivCategories,
  enableHfDaily: true,
  topics: DOMAIN_PACKS[0].topics,
  enabledSourceIds: PRESET_SOURCES.filter((s) => s.enabledByDefault).map((s) => s.id),
  customRssUrls: [],
  tracks: TRACKS,
  negativeKeywords: DEFAULT_NEGATIVE_KEYWORDS,
  labWhitelist: DEFAULT_LAB_WHITELIST,
  openAlexApiKey: '',
  llm: {
    enabled: false,
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: '',
    model: 'deepseek-chat',
    batchLimit: 20
  }
};
