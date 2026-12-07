/**
 * 落地页文案与展示素材数据。
 *
 * 集中在这里是为了让「改一句 slogan / 换一组示例图」不用翻八个组件文件。
 * 文案一律面向**电商运营与内容创作者**，交付物统一叫「可上架的商品物料」。
 *
 * ⚠️ `ready: false` 的能力会在页面上打「即将上线」标记 —— 落地页不该宣称
 * 还没做出来的功能，演示时被追问会很尴尬。
 */

export interface Capability {
  id: string
  label: string
  title: string
  hint: string
  preview: 'generate' | 'edit' | 'local' | 'batch'
  ready: boolean
}

export const CAPABILITIES: Capability[] = [
  {
    id: 'generate',
    label: '文生图',
    title: '一句话，先出四张候选',
    hint: '描述画面要点，一次性给到多张不同构图与光影的候选。不满意就换一组，不用在参数里试半天。',
    preview: 'generate',
    ready: true,
  },
  {
    id: 'edit',
    label: '上传改图',
    title: '已有的图，接着改',
    hint: '随手拍的白底图或已有素材直接上传，一句话换场景、调光影、补质感，主体结构稳稳保住。',
    preview: 'edit',
    ready: true,
  },
  {
    id: 'local',
    label: '局部重绘',
    title: '只改该改的那块',
    hint: '圈出要动的区域，其余像素保持原样 —— 换道具、去杂物、补细节，不动整体构图。',
    preview: 'local',
    ready: true,
  },
  {
    id: 'batch',
    label: '多尺寸物料',
    title: '一套图铺满所有坑位',
    hint: '商品主图、详情页、信息流各要一份尺寸，一次导出三套比例，不用手动裁四遍。',
    preview: 'batch',
    ready: true,
  },
]

export interface HeroShowcaseItem {
  id: string
  category: string
  shortLabel: string
  prompt: string
  image: string
  alt: string
  ratio: '1:1' | '4:5' | '9:16'
  resolution: string
  sceneTag: string
  layers: string[]
  /** 仅大促海报展示右侧文案安全留白框，呼应「右侧留白放文案」 */
  copySafeZone?: boolean
}

export const HERO_SHOWCASES: HeroShowcaseItem[] = [
  {
    id: 'serum',
    category: '美妆主图',
    shortLabel: '磨砂精华瓶 · 白底主图',
    prompt: '磨砂玻璃精华瓶立在亚克力台上，柔和顶光，白底电商主图',
    image: '/landing/hero-serum.webp',
    alt: '磨砂玻璃精华瓶立在透明亚克力台上的白底电商主图',
    ratio: '1:1',
    resolution: '1000 × 1000',
    sceneTag: '商品主图',
    layers: ['影棚纯净底', '柔和顶光层', '精华瓶主体'],
  },
  {
    id: 'breakfast',
    category: '餐饮氛围',
    shortLabel: '木质桌面 · 中式早餐',
    prompt: '木质桌面的中式早餐，自然侧逆光，浅景深氛围图',
    image: '/landing/hero-breakfast.webp',
    alt: '核桃木桌面的热气中式早餐与小笼包自然窗光氛围图',
    ratio: '4:5',
    resolution: '1080 × 1350',
    sceneTag: '详情页氛围',
    layers: ['窗影自然光', '浅景深背景', '中式早餐主体'],
  },
  {
    id: 'thermos',
    category: '户外穿搭',
    shortLabel: '户外阳光 · 保温杯展示',
    prompt: '模特手持保温杯站在户外阳光下，穿搭展示',
    image: '/landing/hero-thermos.webp',
    alt: '暖阳户外场景下模特手持豆绿保温杯的穿搭展示图',
    ratio: '4:5',
    resolution: '1080 × 1350',
    sceneTag: '种草展示',
    layers: ['午后光斑背景', '暖金逆光调色', '人物与单品'],
  },
  {
    id: 'campaign',
    category: '大促海报',
    shortLabel: '暖橙渐变 · 618 海报',
    prompt: '暖橙渐变背景的 618 大促海报，右侧留白放文案',
    image: '/landing/hero-campaign.webp',
    alt: '暖橙丝绸渐变背景、左侧商品陈列且右侧留白的 618 大促主视觉',
    ratio: '9:16',
    resolution: '1080 × 1920',
    sceneTag: '大促主视觉',
    layers: ['右侧文案区', '暖橙丝绸背景', '展台商品组合'],
    copySafeZone: true,
  },
]

export const EXAMPLE_PROMPTS = HERO_SHOWCASES.map((item) => item.prompt)

export interface CandidateVariant {
  id: string
  tag: string
  image: string
  alt: string
}

export const CANDIDATE_VARIANTS: CandidateVariant[] = [
  {
    id: 'c1',
    tag: '纯净白底',
    image: '/landing/hero-serum.webp',
    alt: '候选一：纯净白底亚克力台精华瓶',
  },
  {
    id: 'c2',
    tag: '水波大理石',
    image: '/landing/cand-2.webp',
    alt: '候选二：大理石水波纹与植物光影精华瓶',
  },
  {
    id: 'c3',
    tag: '暖阳洞石',
    image: '/landing/cand-3.webp',
    alt: '候选三：暖阳建筑光影洞石台面精华瓶',
  },
  {
    id: 'c4',
    tag: '冰蓝水珠',
    image: '/landing/cand-4.webp',
    alt: '候选四：冰蓝镜面与悬浮水珠精华瓶',
  },
]

export const EDIT_COMPARE_DEMO = {
  beforeImage: '/landing/edit-before.webp',
  beforeAlt: '改图前：日常杂乱书桌随手拍的哑光白香水瓶',
  afterImage: '/landing/edit-after.webp',
  afterAlt: '改图后：同角度香水瓶置身暖沙洞石展台与棕榈叶光影棚拍大片',
  instruction: '「换成暖沙洞石展台，加午后棕榈叶光影」',
}

export const INPAINT_DEMO = {
  beforeImage: '/landing/inpaint-before.webp',
  beforeAlt: '局部重绘前：木桌上的黑咖啡杯与右侧褶皱白餐巾',
  afterImage: '/landing/inpaint-after.webp',
  afterAlt: '局部重绘后：左侧咖啡杯原封不动，右侧替换为瓷盘牛角包与迷迭香',
  instruction: '「将右侧圈选区域换成瓷盘牛角包与迷迭香」',
}

export interface DeliveryStep {
  index: string
  title: string
  hint: string
}

export const DELIVERY_STEPS: DeliveryStep[] = [
  { index: '01', title: '描述画面', hint: '把想要的成品说清楚，越具体越准' },
  { index: '02', title: '挑一张候选', hint: '四张候选同屏对比，不满意随时再换一组' },
  { index: '03', title: '精修到能上架', hint: '换场景、去杂物、局部重绘与图层调整一站完成' },
  { index: '04', title: '导出多尺寸', hint: '一次导出主图 / 详情页 / 信息流三套投放尺寸' },
]

export const DELIVERY_RATIOS = [
  { label: '1:1', usage: '商品主图', resolution: '1000 × 1000' },
  { label: '4:5', usage: '详情页竖图', resolution: '1080 × 1350' },
  { label: '9:16', usage: '信息流竖版', resolution: '1080 × 1920' },
] as const
