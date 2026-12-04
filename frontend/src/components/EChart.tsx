/**
 * 极薄的 ECharts 封装。
 *
 * 为什么不用 echarts-for-react：这里只需要「option 变了就 setOption」，
 * 多一个依赖不划算。按需注册图表与组件，避免把整包 1MB 打进 bundle。
 *
 * 两个生命周期细节：
 *   1. init 只跑一次（依赖 []）—— 每次 option 变化都重建实例会掉帧
 *   2. ResizeObserver 负责 resize —— 侧栏收起/窗口拉伸时图表不能保持旧宽度
 */

import { useEffect, useRef } from 'react'
import * as echarts from 'echarts/core'
import { BarChart, LineChart, PieChart } from 'echarts/charts'
import {
  AriaComponent,
  GridComponent,
  LegendComponent,
  TooltipComponent,
} from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import type { EChartsOption } from 'echarts'

echarts.use([
  BarChart,
  LineChart,
  PieChart,
  AriaComponent,
  GridComponent,
  LegendComponent,
  TooltipComponent,
  CanvasRenderer,
])

export default function EChart({
  option,
  height = 240,
  label,
}: {
  option: EChartsOption
  height?: number
  /** 这张图画的是什么 —— 读屏用户唯一能拿到的文字信息 */
  label: string
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<echarts.ECharts | null>(null)

  useEffect(() => {
    const element = containerRef.current
    if (!element) return

    const chart = echarts.init(element)
    chartRef.current = chart

    const observer = new ResizeObserver(() => chart.resize())
    observer.observe(element)

    return () => {
      observer.disconnect()
      chart.dispose()
      chartRef.current = null
    }
  }, [])

  useEffect(() => {
    // notMerge = true：数据从 7 天切到 30 天时，旧 series 不能残留
    //
    // aria：ECharts 会在 canvas 之外生成一份可读描述，但它的默认文本有两个问题：
    //   1. 堆叠柱状图里 echarts 6.1.0 会给最底层系列多报一个 undefined 维度，读屏会
    //      念出「NaN」——实测 series 0 是「0，2，2，NaN」。
    //   2. 它逐点重复坐标轴序号与累计值，一屏十几个点，对读屏用户是噪音。
    // 所以这里用 `aria.description` 接管：echarts 读到 description 就直接把它当
    // 整个 aria-label（见 lib/visual/aria.js:134），不再拼逐点数据。
    // 注意 `aria.data.show` 在 6.1.0 里**根本没被读取**，设它没有任何效果。
    chartRef.current?.setOption(
      {
        ...option,
        aria: { enabled: true, decal: { show: false }, description: label, ...option.aria },
      },
      true,
    )
  }, [option, label])

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label={label}
      style={{ height, width: '100%' }}
    />
  )
}
