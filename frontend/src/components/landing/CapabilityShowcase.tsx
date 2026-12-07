import { useState } from 'react'
import { CheckOutlined, ColumnWidthOutlined, SwapOutlined } from '@ant-design/icons'

import {
  CANDIDATE_VARIANTS,
  CAPABILITIES,
  DELIVERY_RATIOS,
  EDIT_COMPARE_DEMO,
  INPAINT_DEMO,
} from '@/lib/marketing'

/** 能力 1：文生图 —— 左侧高清预览 + 右侧 2×2 四张候选点选 */
function CandidateGridDemo() {
  const [selectedIdx, setSelectedIdx] = useState(0)
  const current = CANDIDATE_VARIANTS[selectedIdx] ?? CANDIDATE_VARIANTS[0]

  return (
    <div className="landing-stage-dots relative grid h-[288px] grid-cols-[1.08fr_1fr] gap-3 p-4 sm:h-[304px]">
      {/* 左侧主预览 */}
      <div className="border-stage-border relative overflow-hidden rounded-xl border bg-black/30">
        <img
          src={current.image}
          alt={current.alt}
          loading="lazy"
          className="size-full object-cover transition-opacity duration-200"
        />
        <span className="bg-brand/90 absolute top-2.5 left-2.5 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium text-white shadow-sm backdrop-blur-xs">
          <CheckOutlined className="text-[10px]" />
          已选 · {current.tag}
        </span>
      </div>

      {/* 右侧四选一网格 */}
      <div className="grid grid-cols-2 grid-rows-2 gap-2">
        {CANDIDATE_VARIANTS.map((variant, idx) => {
          const isSelected = idx === selectedIdx
          return (
            <button
              key={variant.id}
              type="button"
              onClick={() => setSelectedIdx(idx)}
              aria-pressed={isSelected}
              aria-label={`切换候选图：${variant.tag}`}
              className={`group relative cursor-pointer overflow-hidden rounded-lg border text-left transition-all ${
                isSelected
                  ? 'border-brand-400 ring-brand-400/40 ring-2'
                  : 'border-stage-border hover:border-stage-600'
              }`}
            >
              <img
                src={variant.image}
                alt={variant.alt}
                loading="lazy"
                className="size-full object-cover transition-transform duration-300 group-hover:scale-105"
              />
              <span className="absolute right-1.5 bottom-1.5 rounded bg-black/65 px-1.5 py-0.5 text-[10px] text-white/95 backdrop-blur-xs">
                {variant.tag}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** 能力 2：上传改图 —— 原生 range 滑块驱动的 Before / After 真图对比 */
function BeforeAfterDemo() {
  const [split, setSplit] = useState(48)

  return (
    <div className="bg-stage relative h-[288px] overflow-hidden select-none sm:h-[304px]">
      {/* 底层：改图后商业棚拍大片 */}
      <img
        src={EDIT_COMPARE_DEMO.afterImage}
        alt={EDIT_COMPARE_DEMO.afterAlt}
        loading="lazy"
        className="pointer-events-none absolute inset-0 size-full object-cover"
      />

      {/* 上层：改图前手机随手拍，用 clip-path 精准裁切，避免缩放偏移 */}
      <img
        src={EDIT_COMPARE_DEMO.beforeImage}
        alt={EDIT_COMPARE_DEMO.beforeAlt}
        loading="lazy"
        style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}
        className="pointer-events-none absolute inset-0 size-full object-cover"
      />

      {/* 分割线与中心手柄 */}
      <div
        aria-hidden="true"
        style={{ left: `${split}%` }}
        className="pointer-events-none absolute inset-y-0 z-10 -translate-x-1/2"
      >
        <div className="h-full w-0.5 bg-white/95 shadow-[0_0_12px_rgba(0,0,0,0.55)]" />
        <div className="border-line/80 bg-paper text-ink absolute top-1/2 left-1/2 flex size-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border shadow-md">
          <ColumnWidthOutlined className="text-xs" />
        </div>
      </div>

      {/* 原生 range 滑块：完整保留鼠标拖拽、触摸滑动与键盘左右微调无障碍体验 */}
      <input
        type="range"
        min={12}
        max={88}
        value={split}
        onChange={(e) => setSplit(Number(e.target.value))}
        aria-label="左右拖动对比上传改图前后效果"
        aria-valuetext={`左侧原图占比 ${split}%，右侧精修图占比 ${100 - split}%`}
        className="landing-compare-range absolute inset-0 z-20 size-full"
      />

      {/* 左右状态标签 */}
      <span className="pointer-events-none absolute top-3 left-3 z-10 rounded-full bg-black/60 px-2.5 py-0.5 text-[11px] font-medium text-white backdrop-blur-xs">
        随手拍原图
      </span>
      <span className="bg-brand/90 pointer-events-none absolute top-3 right-3 z-10 rounded-full px-2.5 py-0.5 text-[11px] font-medium text-white backdrop-blur-xs">
        AI 棚拍精修
      </span>

      {/* 底部改图指令条 */}
      <div className="pointer-events-none absolute right-3 bottom-3 left-3 z-10 flex items-center justify-between gap-2 rounded-lg bg-black/65 px-3 py-1.5 text-[11px] text-white/90 backdrop-blur-md">
        <span className="truncate">{EDIT_COMPARE_DEMO.instruction}</span>
        <span className="shrink-0 text-white/70">左右拖动对比</span>
      </div>
    </div>
  )
}

/** 能力 3：局部重绘 —— 像素级对齐局部替换 + 选区高亮切换 */
function InpaintDemo() {
  const [showAfter, setShowAfter] = useState(true)

  return (
    <div className="bg-stage relative h-[288px] overflow-hidden sm:h-[304px]">
      <img
        src={INPAINT_DEMO.beforeImage}
        alt={INPAINT_DEMO.beforeAlt}
        loading="lazy"
        className="absolute inset-0 size-full object-cover"
      />
      <img
        src={INPAINT_DEMO.afterImage}
        alt={INPAINT_DEMO.afterAlt}
        loading="lazy"
        className={`absolute inset-0 size-full object-cover transition-opacity duration-300 ${
          showAfter ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* 右侧精确选区框：框定褶皱餐巾 → 瓷盘牛角包区域 */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-[32%] right-[3%] bottom-[17%] left-[54%] rounded-xl border-2 border-dashed border-brand-300 bg-brand/10 shadow-[0_0_0_1px_rgba(0,0,0,0.28)]"
      >
        <span className="bg-brand/95 absolute -top-3 left-2.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-white shadow-xs">
          局部选区 · 其余像素锁定
        </span>
      </div>

      {/* 右上角原地切换胶囊 */}
      <div className="absolute top-3 right-3 z-20 flex items-center rounded-full border border-white/15 bg-black/65 p-0.5 backdrop-blur-md">
        <button
          type="button"
          onClick={() => setShowAfter(false)}
          aria-pressed={!showAfter}
          className={`cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
            !showAfter ? 'bg-white text-ink' : 'text-white/80 hover:text-white'
          }`}
        >
          重绘前
        </button>
        <button
          type="button"
          onClick={() => setShowAfter(true)}
          aria-pressed={showAfter}
          className={`cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
            showAfter ? 'bg-brand text-white' : 'text-white/80 hover:text-white'
          }`}
        >
          重绘后
        </button>
      </div>

      {/* 底部局部重绘指令 */}
      <div className="absolute right-3 bottom-3 left-3 z-20 flex items-center justify-between gap-2 rounded-lg bg-black/65 px-3 py-1.5 text-[11px] text-white/90 backdrop-blur-md">
        <span className="truncate">{INPAINT_DEMO.instruction}</span>
        <button
          type="button"
          onClick={() => setShowAfter((prev) => !prev)}
          className="text-brand-300 hover:text-brand-200 inline-flex shrink-0 cursor-pointer items-center gap-1 font-medium transition-colors"
        >
          <SwapOutlined className="text-[11px]" />
          切换对比
        </button>
      </div>
    </div>
  )
}

/** 能力 4：多尺寸物料 —— 1:1 / 4:5 / 9:16 同一成品三套投放比例同屏对照 */
function MultiRatioDemo() {
  const [activeRatio, setActiveRatio] = useState<string>('1:1')

  const ratioSpecs: Record<string, { boxClass: string }> = {
    '1:1': { boxClass: 'aspect-square w-[136px] sm:w-[146px]' },
    '4:5': { boxClass: 'aspect-[4/5] w-[116px] sm:w-[126px]' },
    '9:16': { boxClass: 'aspect-[9/16] w-[96px] sm:w-[104px]' },
  }

  return (
    <div className="landing-stage-dots relative flex h-[288px] flex-col justify-between p-4 sm:h-[304px]">
      <div className="flex flex-1 items-end justify-center gap-4 pb-2 sm:gap-5">
        {DELIVERY_RATIOS.map((ratio) => {
          const isActive = ratio.label === activeRatio
          const spec = ratioSpecs[ratio.label] ?? { boxClass: 'aspect-square w-32' }
          return (
            <button
              key={ratio.label}
              type="button"
              onClick={() => setActiveRatio(ratio.label)}
              aria-pressed={isActive}
              className="group flex cursor-pointer flex-col items-center gap-2 focus:outline-none"
            >
              <div
                className={`relative overflow-hidden rounded-lg border transition-all duration-200 ${spec.boxClass} ${
                  isActive
                    ? 'border-brand-400 ring-brand-400/35 -translate-y-1 ring-2 shadow-[0_14px_30px_-8px_rgba(37,99,235,0.45)]'
                    : 'border-stage-border opacity-85 hover:opacity-100'
                }`}
              >
                <img
                  src="/landing/cand-3.webp"
                  alt={`${ratio.label} ${ratio.usage} 物料预览`}
                  loading="lazy"
                  className="size-full object-cover"
                />
                <span
                  className={`absolute top-1.5 left-1.5 rounded px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                    isActive
                      ? 'bg-brand text-white'
                      : 'bg-black/65 text-white/90'
                  }`}
                >
                  {ratio.label}
                </span>
              </div>
              <div className="text-center">
                <p
                  className={`m-0 text-xs font-medium transition-colors ${
                    isActive ? 'text-white' : 'text-stage-muted group-hover:text-stage-200'
                  }`}
                >
                  {ratio.usage}
                </p>
                <p className="text-stage-muted m-0 font-mono text-[10px]">
                  {ratio.resolution}
                </p>
              </div>
            </button>
          )
        })}
      </div>

      <div className="border-stage-border bg-stage-card/90 flex items-center justify-between rounded-lg border px-3 py-1.5 text-[11px]">
        <span className="text-stage-200">
          一次导出全部 3 套投放尺寸，无损构图延展
        </span>
        <span className="text-brand-300 font-mono">{activeRatio} 预览中</span>
      </div>
    </div>
  )
}

function renderDemo(kind: 'generate' | 'edit' | 'local' | 'batch') {
  switch (kind) {
    case 'generate':
      return <CandidateGridDemo />
    case 'edit':
      return <BeforeAfterDemo />
    case 'local':
      return <InpaintDemo />
    case 'batch':
      return <MultiRatioDemo />
  }
}

export default function CapabilityShowcase() {
  return (
    <section
      id="capabilities"
      className="scroll-mt-20 bg-canvas py-16 lg:py-22"
    >
      <div className="mx-auto max-w-[1340px] px-6 lg:px-10">
        <div className="max-w-2xl">
          <p className="text-brand text-xs font-semibold tracking-wider uppercase">
            全链路出图能力
          </p>
          <h2 className="text-ink mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
            从一句话到能上架
          </h2>
          <p className="text-muted mt-2.5 text-sm leading-relaxed sm:text-[15px]">
            生成、改图、局部精修与多尺寸导出都在同一个画布工作台里完成，不在多个工具之间来回倒腾。
          </p>
        </div>

        <div className="mt-10 grid gap-6 lg:grid-cols-2">
          {CAPABILITIES.map((capability) => (
            <article
              key={capability.id}
              className="border-line bg-paper flex flex-col overflow-hidden rounded-2xl border shadow-[0_8px_28px_-14px_rgba(15,23,42,0.10)] transition-shadow hover:shadow-[0_16px_38px_-16px_rgba(15,23,42,0.16)]"
            >
              {/* 交互式商业真图展示区 */}
              <div className="border-line/70 border-b">
                {renderDemo(capability.preview)}
              </div>

              {/* 简洁能力说明区 */}
              <div className="flex flex-1 flex-col justify-between p-5 sm:p-6">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="bg-brand-soft text-brand-strong rounded-control px-2.5 py-0.5 text-xs font-medium">
                      {capability.label}
                    </span>
                    {!capability.ready && (
                      <span className="bg-soft text-muted rounded-control px-2 py-0.5 text-xs">
                        即将上线
                      </span>
                    )}
                  </div>
                  <h3 className="text-ink mt-3 text-lg font-semibold tracking-tight">
                    {capability.title}
                  </h3>
                  <p className="text-muted mt-1.5 text-sm leading-relaxed">
                    {capability.hint}
                  </p>
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}
