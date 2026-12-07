/**
 * 首屏输入区。
 *
 * 提交后的行为分两种情况，目的都是**不让 prompt 白写一遍**：
 *   - 已登录：带着 prompt 直接落到创作页
 *   - 未登录：先去登录，登录页再把 prompt 接力送过去
 *
 * 点击下方示例词时，除了填入 prompt，还会通过 `onSelectShowcase` 同步驱动
 * 右侧深色画布视窗切换成对应的真实商业大片。
 */

import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Input } from 'antd'
import { SendOutlined } from '@ant-design/icons'

import { DELIVERY_RATIOS, HERO_SHOWCASES } from '@/lib/marketing'
import { useAuthStore } from '@/stores/authStore'

interface PromptComposerProps {
  activeIndex?: number
  onSelectShowcase?: (index: number) => void
}

export default function PromptComposer({
  activeIndex = 0,
  onSelectShowcase,
}: PromptComposerProps = {}) {
  const navigate = useNavigate()
  const { user } = useAuthStore()
  const [prompt, setPrompt] = useState('')

  const activeItem = HERO_SHOWCASES[activeIndex] ?? HERO_SHOWCASES[0]

  function submit() {
    const value = prompt.trim() || activeItem.prompt
    if (!value) return
    if (user) {
      navigate('/create', { state: { prompt: value } })
      return
    }
    navigate('/login', { state: { next: '/create', prompt: value } })
  }

  return (
    <div className="bg-paper border-line/90 focus-within:border-brand/70 focus-within:ring-brand/12 rounded-xl border p-4 shadow-[0_12px_32px_-12px_rgba(15,23,42,0.10)] transition-[border-color,box-shadow] focus-within:ring-4">
      <Input.TextArea
        value={prompt}
        aria-label="画面描述"
        variant="borderless"
        onChange={(e) => setPrompt(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault()
            submit()
          }
        }}
        autoSize={{ minRows: 2, maxRows: 4 }}
        className="px-1! text-[15px]! leading-relaxed! text-ink!"
        placeholder={`例如：${activeItem.prompt}`}
      />

      <div className="border-line/80 mt-3 flex flex-wrap items-center justify-between gap-3 border-t pt-3">
        <div className="flex flex-wrap items-center gap-1.5" aria-label="支持导出比例">
          <span className="text-muted mr-1 text-xs">交付尺寸</span>
          {DELIVERY_RATIOS.map((ratio) => {
            const isMatched = ratio.label === activeItem.ratio
            return (
              <span
                key={ratio.label}
                title={`${ratio.label} ${ratio.usage}`}
                className={`rounded-control border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                  isMatched
                    ? 'border-brand-200 bg-brand-soft text-brand-strong font-medium'
                    : 'border-line bg-canvas text-muted'
                }`}
              >
                {ratio.label}
              </span>
            )
          })}
        </div>

        <div className="flex items-center gap-2.5">
          <span className="text-muted hidden text-xs sm:inline">⌘/Ctrl + Enter</span>
          <Button
            type="primary"
            size="middle"
            icon={<SendOutlined />}
            onClick={submit}
          >
            {user ? '去生成' : '登录后生成'}
          </Button>
        </div>
      </div>

      <div className="border-line/70 mt-3.5 border-t pt-3">
        <div className="mb-2 flex items-center justify-between">
          <p className="text-muted m-0 text-xs" id="example-prompts-label">
            点一个示例，右侧画布实时预览成品
          </p>
        </div>

        <div
          className="grid grid-cols-2 gap-2"
          role="group"
          aria-labelledby="example-prompts-label"
        >
          {HERO_SHOWCASES.map((item, idx) => {
            const isActive = idx === activeIndex
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => {
                  onSelectShowcase?.(idx)
                  setPrompt(item.prompt)
                }}
                title={item.prompt}
                className={`group flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition-all ${
                  isActive
                    ? 'border-brand bg-brand-soft/80 text-brand-strong shadow-[0_1px_2px_rgba(37,99,235,0.12)]'
                    : 'border-line bg-canvas/80 text-ink hover:border-brand-300 hover:bg-paper'
                }`}
              >
                <img
                  src={item.image}
                  alt=""
                  aria-hidden="true"
                  width={32}
                  height={32}
                  fetchPriority="low"
                  className="size-8 shrink-0 rounded object-cover"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-medium">{item.category}</span>
                    <span
                      className={`font-mono text-[10px] ${
                        isActive ? 'text-brand' : 'text-muted'
                      }`}
                    >
                      {item.ratio}
                    </span>
                  </div>
                  <p className="text-muted m-0 truncate text-[11px]">{item.shortLabel}</p>
                </div>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
