/**
 * 调色面板 —— 右侧实时预览的滑杆组。
 *
 * 交互契约：
 *   1. 拖动只改**本地预览**（CanvasStage 的 previewAdjustments），不写文档
 *   2. 「应用」才走 adjust_color 工具落文档 + 落撤销栈
 *   3. 「重置」把滑杆归零（仍是预览态，想撤销这次调色按顶栏撤销）
 *
 * 锐化 / 清晰度是邻域运算（unsharp），大图上每帧重算会拖慢滑杆，
 * 所以这两项**松手才预览**；其余参数拖动即见。
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Slider } from 'antd'

import type { Adjustments, Layer } from '@/domain/layerDoc'

const ZERO: Adjustments = {
  brightness: 0,
  contrast: 0,
  highlights: 0,
  shadows: 0,
  temperature: 0,
  tint: 0,
  saturation: 0,
  vibrance: 0,
  sharpness: 0,
  clarity: 0,
  vignette: 0,
}

interface Control {
  key: keyof Adjustments
  label: string
  hint?: string
  min?: number
  max?: number
  /** false = 松手才预览（邻域运算） */
  live?: boolean
}

const BASIC: Control[] = [
  { key: 'brightness', label: '明度', hint: '整体提亮或压暗' },
  { key: 'contrast', label: '对比度', hint: '黑白反差' },
  { key: 'highlights', label: '高光', hint: '只影响亮部' },
  { key: 'shadows', label: '阴影', hint: '只影响暗部' },
  { key: 'temperature', label: '色温', hint: '冷调 / 暖调' },
  { key: 'tint', label: '色调', hint: '品红 / 绿' },
  { key: 'saturation', label: '饱和度', hint: '色彩浓度' },
  { key: 'vibrance', label: '自然饱和度', hint: '灰的像素多改一点' },
]

const DETAIL: Control[] = [
  { key: 'sharpness', label: '锐化', hint: '边缘清晰度，松手预览', live: false },
  { key: 'clarity', label: '清晰度', hint: '局部对比，松手预览', live: false },
  { key: 'vignette', label: '晕影', hint: '四角压暗', min: 0 },
]

export default function AdjustPanel({
  layer,
  onPreview,
  onApply,
  applying = false,
}: {
  layer: Layer
  /** 预览随滑杆实时回调（null = 结束预览，回到文档值） */
  onPreview: (adjustments: Adjustments | null) => void
  onApply: (adjustments: Adjustments) => void
  applying?: boolean
}) {
  // 按值而不是对象引用同步：撤销要更新，同值 refetch 不能吞掉未应用的草稿。
  const persistedKey = JSON.stringify({ ...ZERO, ...layer.adjustments })
  const persisted = useMemo<Adjustments>(() => JSON.parse(persistedKey), [persistedKey])
  const [values, setValues] = useState<Adjustments>(persisted)

  useEffect(() => {
    setValues(persisted)
    onPreview(null)
  }, [layer.id, persisted, onPreview])

  /**
   * 预览回调做 rAF 合并。
   *
   * 一次拖动每帧能产生好几个 mousemove；每个都 setState 的话，React 每次都要
   * 重渲染 CanvasStage 并重跑整条像素链路（adjustedSource），中间那些值用户
   * 一眼都看不到。合并到每帧一次，代价从「事件数」降到「帧数」。
   */
  const pendingPreview = useRef<Adjustments | null>(null)
  const previewFrame = useRef<number | null>(null)

  function flushPreview() {
    previewFrame.current = null
    const next = pendingPreview.current
    if (!next) return
    pendingPreview.current = null
    onPreview(next)
  }

  function schedulePreview(next: Adjustments) {
    pendingPreview.current = next
    if (previewFrame.current !== null) return
    previewFrame.current = requestAnimationFrame(flushPreview)
  }

  // 卸载时取消未执行的帧：否则回调会在组件没了之后打向父级
  useEffect(
    () => () => {
      if (previewFrame.current !== null) cancelAnimationFrame(previewFrame.current)
    },
    [],
  )

  function update(key: keyof Adjustments, value: number) {
    const next = { ...values, [key]: Math.round(value) }
    setValues(next)
    return next
  }

  function commit(key: keyof Adjustments, value: number) {
    schedulePreview(update(key, value))
  }

  const dirty = (Object.keys(ZERO) as (keyof Adjustments)[]).some(
    (key) => values[key] !== persisted[key],
  )

  function renderControl(control: Control) {
    return (
      <div key={control.key}>
        <div className="mb-0.5 flex items-center justify-between">
          {/* hint 渲染成标签下方的可见小字，而不是只挂在 title 上：
              title 是鼠标悬停才出现的原生 tooltip，触屏和键盘用户永远看不到
              「整体提亮或压暗」「冷调/暖调」这类关键解释。 */}
          <span className="text-xs font-medium text-ink-600">
            {control.label}
            {control.hint && (
              <span className="ml-1.5 font-normal text-muted">{control.hint}</span>
            )}
          </span>
          <span className="font-mono text-xs tabular-nums text-muted">
            {values[control.key] > 0 ? '+' : ''}
            {values[control.key]}
          </span>
        </div>
        <Slider
          min={control.min ?? -100}
          max={control.max ?? 100}
          step={1}
          value={values[control.key]}
          // 11 个滑杆各自要有名字，否则读屏只念「slider 50」。
          // 注意是 ariaLabelForHandle 而不是 aria-label：后者会落进 restProps，
          // rc-slider 不把它当 handle 的名字（实测 handle 上没有 aria-label）。
          ariaLabelForHandle={control.label}
          className="m-0! py-1!"
          tooltip={{ open: false }}
          onChange={(value) => {
            const next = update(control.key, value as number)
            // 实时项：拖动即预览；邻域项：等松手
            if (control.live !== false) schedulePreview(next)
          }}
          onChangeComplete={(value) => {
            if (control.live === false) commit(control.key, value as number)
          }}
        />
      </div>
    )
  }

  return (
    <div className="select-none space-y-3 text-xs">
      <p className="m-0 text-xs leading-snug text-muted">
        拖动即可在画布上实时预览，点「应用」写入文档（可撤销）。锐化与清晰度松手后可见。
      </p>

      <div className="space-y-2.5">{BASIC.map(renderControl)}</div>

      <div className="pt-1">
        <p className="m-0 mb-2 text-xs font-medium tracking-wide text-muted">
          细节
        </p>
        <div className="space-y-2.5">{DETAIL.map(renderControl)}</div>
      </div>

      <div className="flex items-center gap-2 pt-0.5">
        <Button
          size="small"
          className="h-7! flex-1 text-xs!"
          onClick={() => {
            setValues(ZERO)
            pendingPreview.current = null
            onPreview(ZERO)
          }}
        >
          重置
        </Button>
        <Button
          size="small"
          type="primary"
          className="h-7! flex-1 text-xs!"
          loading={applying}
          disabled={!dirty}
          onClick={() => onApply(values)}
        >
          应用
        </Button>
      </div>
    </div>
  )
}
