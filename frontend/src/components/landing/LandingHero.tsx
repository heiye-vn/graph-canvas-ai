import { useState } from 'react'

import { APP_NAME } from '@/lib/brand'
import HeroStagePreview from './HeroStagePreview'
import PromptComposer from './PromptComposer'

export default function LandingHero() {
  const [activeIndex, setActiveIndex] = useState(0)

  return (
    <section className="landing-hero-ambient border-line/70 relative overflow-hidden border-b bg-paper">
      <div className="mx-auto max-w-[1340px] px-6 pt-9 pb-12 lg:px-10 lg:pt-12 lg:pb-16 xl:pt-14 xl:pb-20">
        <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,0.96fr)_minmax(0,1.08fr)] lg:gap-10 xl:gap-14">
          {/* 左栏：强主张标题 + 一体化 Prompt 创作框 */}
          <div className="min-w-0">
            <p className="border-brand-200 bg-brand-soft text-brand-strong inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium">
              <span className="bg-brand size-1.5 rounded-full" />
              面向电商运营与内容创作者
            </p>

            <h1 className="text-ink mt-4 text-[34px] leading-[1.18] font-semibold tracking-tight sm:text-[40px] xl:text-[48px]">
              <span className="block">一句话，</span>
              <span className="block">
                交付
                <span className="from-brand to-brand-indigo bg-gradient-to-r bg-clip-text text-transparent">
                  可上架
                </span>
                的商品物料
              </span>
            </h1>

            <p className="text-muted mt-4 max-w-lg text-[15px] leading-relaxed">
              不用在参数面板里试半天。把想要的画面说清楚，剩下的交给 {APP_NAME}：
              出候选、挑图、画布精修，一次导出多尺寸投放物料。
            </p>

            <div className="mt-6">
              <PromptComposer
                activeIndex={activeIndex}
                onSelectShowcase={setActiveIndex}
              />
            </div>
          </div>

          {/* 右栏：深色微缩工作台实时画布视窗 */}
          <div className="min-w-0">
            <HeroStagePreview
              activeIndex={activeIndex}
              onSelect={setActiveIndex}
            />
          </div>
        </div>
      </div>
    </section>
  )
}
