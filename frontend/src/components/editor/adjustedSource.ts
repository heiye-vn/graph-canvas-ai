/**
 * 把调整后的像素变成 Konva 能画的对象。
 *
 * 「为什么不直接用 Konva 的 filters」：见 domain/pixels.ts 的模块注释。
 * 一句话总结 —— Konva 自定义 filter 依赖 `this` 绑定读节点属性，
 * 一旦失效是「调色没反应」这种很难联想到 filter 的表现；而离屏 canvas
 * 的路径在 vitest 里能一行断言钉住。
 */

import type { Adjustments } from '@/domain/layerDoc'
import {
  adjustPixels,
  hasAdjustments,
  sharpenPixels,
  vignettePixels,
} from '@/domain/pixels'

export type DrawableSource = HTMLImageElement | HTMLCanvasElement

/**
 * 按 adjustments 生成显示用图像。
 *
 * 没有调整时**直接返回原图**：每次操作都拷一张 bitmap 的话，
 * 拖一次明度滑块就等于排了一串等值但不同地址的 bitmap，内存悄悄涨上去。
 *
 * @param displayScale 这张图在屏幕上实际占的像素 ÷ 原图像素（Stage 倍率 × DPR）。
 *   **不传就是 1（导出用原图分辨率）**。预览时必须传：
 *   3000×3000 的原图每帧要分配 36MB 并遍历 900 万像素，而 Stage 通常只按
 *   0.3–1 倍显示 —— 算出来的 900 万像素里有 90% 会被浏览器缩掉，纯属白算。
 *   按显示尺寸算，单帧成本降到 1/10 以下，拖滑杆才跟得上手。
 */
export function adjustedSource(
  source: HTMLImageElement,
  adjustments: Adjustments | undefined,
  displayScale = 1,
): DrawableSource {
  if (!hasAdjustments(adjustments)) return source
  if (!adjustments) return source

  // 夹在 (0, 1]：只缩小不放大。放大插值出来的像素调色是浪费，而且放大了
  // 也看不出更多细节；传 0 / 负数 / NaN 一律回退到 1（按原图算）。
  const ratio =
    Number.isFinite(displayScale) && displayScale > 0
      ? Math.min(1, displayScale)
      : 1
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(source.naturalWidth * ratio))
  canvas.height = Math.max(1, Math.round(source.naturalHeight * ratio))

  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return source

  try {
    // 缩放交给 drawImage 的高质量插值：这一步只发生一次，之后整条像素链路
    // 都在小图上跑
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
    // 与后端 _adjust_numpy 同序：颜色 → 锐化/清晰度 → 晕影
    const colored = adjustPixels(imageData.data, adjustments)
    const sharpened = sharpenPixels(
      colored,
      canvas.width,
      canvas.height,
      adjustments,
    )
    // set() 而非替换引用：ImageData.data 是只读的那块内存
    imageData.data.set(
      vignettePixels(
        sharpened,
        canvas.width,
        canvas.height,
        adjustments.vignette,
      ),
    )
    ctx.putImageData(imageData, 0, 0)
    return canvas
  } catch {
    // 跨域或取不到像素：宁可显示**没调色**的原图，也不要整块画布变空白。
    // 真到了这里多半是对象存储的 CORS 没配对，控制台会有浏览器自己的告警。
    return source
  }
}
