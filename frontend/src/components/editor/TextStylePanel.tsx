/**
 * 文字样式面板 —— 选中文字层时在右侧检查器直接展示。
 *
 * 文案改完失焦或点「应用」写库（避免每敲一个字都进一次撤销栈）；
 * 字号与颜色松手/点选即写，配合画布手柄缩放构成完整的所见即所得文字编辑体验。
 */

import { useEffect, useState } from 'react'
import { Button, ColorPicker, Input, Slider } from 'antd'

import type { Layer } from '@/domain/layerDoc'

const COLOR_PRESETS = [
  { label: '纯白', value: '#ffffff' },
  { label: '曜石黑', value: '#171917' },
  { label: '香槟金', value: '#f5e6c8' },
  { label: '品牌蓝', value: '#2563eb' },
  { label: '暖橙', value: '#f97316' },
  { label: '警示红', value: '#ef4444' },
]

function normalizeHex(raw: string): string | null {
  const cleaned = raw.trim()
  if (/^#[0-9a-fA-F]{6}$/.test(cleaned)) return cleaned.toLowerCase()
  if (/^#[0-9a-fA-F]{3}$/.test(cleaned)) {
    const [, r, g, b] = cleaned
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase()
  }
  return null
}

export default function TextStylePanel({
  layer,
  onInvoke,
  busy = false,
}: {
  layer: Layer
  onInvoke: (name: string, params: Record<string, unknown>) => void
  busy?: boolean
}) {
  const content = layer.text
  const docText = content?.text ?? ''
  const docFontSize = content?.font_size ?? 48
  const docFill = (content?.fill ?? '#ffffff').toLowerCase()

  const [draftText, setDraftText] = useState(docText)
  const [fontSize, setFontSize] = useState(docFontSize)

  useEffect(() => {
    setDraftText(docText)
  }, [docText, layer.id])

  useEffect(() => {
    setFontSize(docFontSize)
  }, [docFontSize, layer.id])

  if (!content) return null

  const textDirty = draftText.trim().length > 0 && draftText !== docText

  function commitText() {
    const next = draftText.trim()
    if (!next || next === docText || busy) return
    onInvoke('set_layer_text', {
      layer: layer.id,
      text: next,
    })
  }

  function commitFontSize(next: number) {
    const clamped = Math.min(512, Math.max(8, Math.round(next)))
    setFontSize(clamped)
    if (clamped === docFontSize || busy) return
    onInvoke('set_layer_text', {
      layer: layer.id,
      text: docText,
      font_size: clamped,
    })
  }

  function commitFill(hex: string) {
    const normalized = normalizeHex(hex)
    if (!normalized || normalized === docFill || busy) return
    onInvoke('set_layer_text', {
      layer: layer.id,
      text: docText,
      fill: normalized,
    })
  }

  return (
    <div className="space-y-3 rounded-lg border border-brand-200/80 bg-brand-soft/20 p-2.5 text-xs">
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="font-medium text-ink-700">文案内容</span>
          {textDirty && (
            <Button
              size="small"
              type="primary"
              disabled={busy}
              onClick={commitText}
              className="h-5! px-2! text-[11px]!"
            >
              应用
            </Button>
          )}
        </div>
        <Input.TextArea
          value={draftText}
          disabled={busy}
          autoSize={{ minRows: 2, maxRows: 4 }}
          placeholder="输入文字内容"
          onChange={(e) => setDraftText(e.target.value)}
          onBlur={commitText}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
              e.preventDefault()
              commitText()
            }
          }}
          className="text-xs!"
        />
        <p className="m-0 text-[11px] text-muted">
          拖四角手柄可等比缩放字号，拖左右边可调整换行宽度。
        </p>
      </div>

      <div>
        <div className="mb-1 flex items-center justify-between text-ink-600">
          <span className="font-medium">字号</span>
          <span className="flex items-center gap-0.5 font-mono text-xs tabular-nums">
            <input
              value={fontSize}
              type="number"
              min={8}
              max={512}
              disabled={busy}
              aria-label="字号"
              onChange={(e) => {
                const parsed = Number.parseInt(e.target.value, 10)
                if (Number.isFinite(parsed)) setFontSize(parsed)
              }}
              onBlur={() => commitFontSize(fontSize)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
                if (e.key === 'Enter') e.currentTarget.blur()
              }}
              className="w-12 rounded border border-transparent bg-transparent px-1 text-right font-mono text-xs text-ink-700 hover:border-line focus:border-brand-400 focus:bg-paper focus:outline-none"
            />
            <span className="text-muted">px</span>
          </span>
        </div>
        <Slider
          min={12}
          max={160}
          value={Math.min(160, Math.max(12, fontSize))}
          disabled={busy}
          tooltip={{ open: false }}
          className="m-0! py-1!"
          onChange={(value) => setFontSize(value as number)}
          onChangeComplete={(value) => commitFontSize(value as number)}
        />
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-ink-600">
          <span className="font-medium">文字颜色</span>
          <div className="flex items-center gap-1.5">
            <ColorPicker
              size="small"
              disabled={busy}
              disabledAlpha
              value={docFill}
              onChangeComplete={(color) => commitFill(color.toHexString())}
            />
            <span className="font-mono text-xs text-ink-600 uppercase">{docFill}</span>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {COLOR_PRESETS.map((preset) => {
            const active = docFill === preset.value
            return (
              <button
                key={preset.value}
                type="button"
                disabled={busy}
                title={`${preset.label} (${preset.value})`}
                aria-label={`设为${preset.label}`}
                onClick={() => commitFill(preset.value)}
                className={`h-5 w-5 cursor-pointer rounded-full border transition-transform hover:scale-110 disabled:cursor-not-allowed disabled:opacity-40 ${
                  active ? 'ring-2 ring-brand ring-offset-1 border-brand-400' : 'border-line-strong'
                }`}
                style={{ backgroundColor: preset.value }}
              />
            )
          })}
        </div>
      </div>
    </div>
  )
}
