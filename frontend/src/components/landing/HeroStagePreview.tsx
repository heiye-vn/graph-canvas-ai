/**
 * 首屏右侧深色微缩工作台视窗。
 *
 * 与编辑器共享深色画布基因（`#131417` + 极淡点阵纹理），
 * 实时响应左侧示例 Prompt 的点击，呈现「一句话 → 真实商业大片 + 图层就绪」的直觉对照。
 */

import { CheckCircleFilled, DesktopOutlined } from '@ant-design/icons'

import { HERO_SHOWCASES } from '@/lib/marketing'

interface HeroStagePreviewProps {
  activeIndex: number
  onSelect: (index: number) => void
}

export default function HeroStagePreview({
  activeIndex,
  onSelect,
}: HeroStagePreviewProps) {
  const activeItem = HERO_SHOWCASES[activeIndex] ?? HERO_SHOWCASES[0]

  return (
    <div className="border-stage-border bg-stage relative overflow-hidden rounded-2xl border shadow-[0_24px_60px_-20px_rgba(15,23,42,0.45)]">
      {/* 顶部微缩工作台栏 */}
      <div className="border-stage-border bg-stage-card/90 flex items-center justify-between gap-3 border-b px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex items-center gap-1.5" aria-hidden="true">
            <span className="bg-stage-700 size-2.5 rounded-full" />
            <span className="bg-stage-700 size-2.5 rounded-full" />
            <span className="bg-stage-700 size-2.5 rounded-full" />
          </div>
          <span className="text-stage-200 truncate text-xs font-medium">
            {activeItem.category}
          </span>
          <span className="border-stage-border bg-stage text-stage-muted rounded border px-1.5 py-0.5 font-mono text-[11px]">
            {activeItem.ratio}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          <span className="text-stage-muted hidden font-mono text-[11px] sm:inline">
            {activeItem.resolution}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
            <CheckCircleFilled className="text-[10px]" />
            可直接上架
          </span>
        </div>
      </div>

      {/* 主画布区：固定高度防止切换比例时布局抖动（CLS = 0） */}
      <div className="landing-stage-dots relative h-[350px] overflow-hidden p-5 sm:h-[390px] xl:h-[420px]">
        {/* 左上角轻量提示词角标 */}
        <div className="bg-stage/85 border-stage-border/90 pointer-events-none absolute top-4 left-4 z-20 flex max-w-[78%] items-center gap-2 rounded-lg border px-3 py-1.5 backdrop-blur-md">
          <DesktopOutlined className="text-brand-400 shrink-0 text-xs" />
          <p className="text-stage-200 m-0 truncate text-xs">
            {activeItem.prompt}
          </p>
        </div>

        {/* 商业成品图叠层：仅首图高优 LCP，其余低优避免抢占首屏带宽 */}
        <div className="relative flex size-full items-center justify-center pt-11 pb-12">
          <div className="relative flex h-full w-full items-center justify-center">
            {HERO_SHOWCASES.map((item, idx) => {
              const isCurrent = idx === activeIndex
              return (
                <div
                  key={item.id}
                  aria-hidden={!isCurrent}
                  className={`absolute inset-0 flex items-center justify-center transition-all duration-300 ease-out ${
                    isCurrent
                      ? 'z-10 scale-100 opacity-100'
                      : 'pointer-events-none z-0 scale-[0.97] opacity-0'
                  }`}
                >
                  <div className="relative inline-flex max-h-full max-w-full overflow-hidden rounded-xl border border-white/15 shadow-[0_20px_48px_-12px_rgba(0,0,0,0.65)]">
                    <img
                      src={item.image}
                      alt={item.alt}
                      fetchPriority={idx === 0 ? 'high' : 'low'}
                      decoding={idx === 0 ? 'sync' : 'async'}
                      className="block max-h-[240px] w-auto max-w-full object-contain sm:max-h-[272px] xl:max-h-[296px]"
                    />

                    {/* 仅大促海报在右侧留白区域叠加克制的画布文案安全区示意 */}
                    {item.copySafeZone && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute top-[14%] right-[7%] bottom-[14%] left-[56%] flex flex-col justify-between rounded-lg border border-dashed border-white/75 bg-white/8 p-3 backdrop-blur-[1px]"
                      >
                        <span className="self-start rounded bg-black/55 px-1.5 py-0.5 text-[10px] font-medium text-white/95">
                          文案安全留白区
                        </span>
                        <div className="space-y-1.5">
                          <span className="block h-2 w-4/5 rounded-full bg-white/75" />
                          <span className="block h-1.5 w-3/5 rounded-full bg-white/45" />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* 画布底部图层栈信息条 */}
        <div className="border-stage-border/80 bg-stage/85 absolute right-4 bottom-3.5 left-4 z-20 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 backdrop-blur-md">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-stage-muted mr-1 text-[11px]">图层就绪</span>
            {activeItem.layers.map((layer) => (
              <span
                key={layer}
                className="bg-stage-800/90 text-stage-200 rounded px-2 py-0.5 text-[11px]"
              >
                {layer}
              </span>
            ))}
          </div>
          <span className="text-brand-300 text-[11px] font-medium">
            {activeItem.sceneTag}
          </span>
        </div>
      </div>

      {/* 底部快速切换胶片条 */}
      <div className="border-stage-border bg-stage-card flex items-center justify-between gap-2 border-t px-4 py-2.5">
        <span className="text-stage-muted hidden text-[11px] sm:inline">
          示例成品预览
        </span>
        <div className="flex flex-1 items-center justify-end gap-2">
          {HERO_SHOWCASES.map((item, idx) => {
            const isCurrent = idx === activeIndex
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelect(idx)}
                aria-label={`预览 ${item.category}`}
                aria-pressed={isCurrent}
                className={`flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] transition-all ${
                  isCurrent
                    ? 'border-brand-400 bg-brand/20 text-white'
                    : 'border-stage-border bg-stage text-stage-muted hover:border-stage-600 hover:text-stage-200'
                }`}
              >
                <img
                  src={item.image}
                  alt=""
                  aria-hidden="true"
                  width={20}
                  height={20}
                  fetchPriority="low"
                  className="size-5 rounded-xs object-cover"
                />
                <span className="hidden sm:inline">{item.category}</span>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
