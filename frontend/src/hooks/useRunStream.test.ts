import { describe, expect, it } from 'vitest'

import { foldRestRun, isStreamInterrupted, reduceRunStream } from '@/hooks/useRunStream'
import type { RunStreamState } from '@/hooks/useRunStream'
import type { StreamEvent } from '@/domain/events'
import type { RunOut } from '@/api/runs'

const base = (): RunStreamState => ({
  status: null,
  progress: 0,
  stage: null,
  candidates: [],
  error: null,
  closed: false,
  restored: [],
})

const at = (event: Record<string, unknown>) =>
  ({ run_id: 'run-1', ts: 1, ...event }) as unknown as StreamEvent

const run = (over: Partial<RunOut> = {}): RunOut => ({
  id: 'run-1',
  tool: 'text_to_image',
  status: 'running',
  progress: 47,
  stage: '生成中',
  params: {},
  result: null,
  error: null,
  ...over,
})

describe('reduceRunStream', () => {
  it('快照带回的 asset_ids 会被记住（重连/重开后补图用）', () => {
    const next = reduceRunStream(
      base(),
      at({
        type: 'snapshot',
        status: 'running',
        progress: 40,
        stage: '生成中',
        result: { asset_ids: ['a', 'b'] },
        error: null,
      }),
    )
    expect(next.restored).toEqual(['a', 'b'])
    expect(next.status).toBe('running')
    expect(next.progress).toBe(40)
  })

  it('快照的 asset_ids 会去重并累加，不会覆盖实时 result 已收到的图', () => {
    const withCandidate = {
      ...base(),
      candidates: [{ assetId: 'a', url: 'https://x/a.png' }],
      restored: ['a'],
    }
    const next = reduceRunStream(
      withCandidate,
      at({
        type: 'snapshot',
        status: 'running',
        progress: 60,
        stage: null,
        result: { asset_ids: ['a', 'b'] },
        error: null,
      }),
    )
    expect(next.restored).toEqual(['a', 'b'])
    expect(next.candidates).toHaveLength(1)
  })

  it('error 帧把状态落成 failed —— 否则进度卡永远停在「生成中」', () => {
    const next = reduceRunStream(
      { ...base(), status: 'running', progress: 70 },
      at({
        type: 'error',
        step_id: null,
        code: 'provider_error',
        message: '模型返回失败',
        recoverable: true,
      }),
    )
    expect(next.status).toBe('failed')
    expect(next.closed).toBe(true)
    expect(next.error).toBe('模型返回失败')
  })

  it('同一张图重复下发只保留一条', () => {
    const first = reduceRunStream(
      base(),
      at({ type: 'result', asset_id: 'a', url: 'https://x/a.png', wall_only: false }),
    )
    const second = reduceRunStream(
      first,
      at({ type: 'result', asset_id: 'a', url: 'https://x/a.png', wall_only: false }),
    )
    expect(second.candidates).toEqual([
      { assetId: 'a', url: 'https://x/a.png' },
    ])
  })
})

describe('断流后的 REST 兜底', () => {
  it('熔断后把 REST 查到的终态并进来 —— 否则进度卡永远停在「生成中」', () => {
    const interrupted = { ...base(), closed: true, error: '事件流连接不稳定，已停止自动重试' }
    expect(isStreamInterrupted(interrupted)).toBe(true)

    const next = foldRestRun(
      interrupted,
      run({ status: 'succeeded', progress: 100, stage: null, result: { asset_ids: ['a'] } }),
    )
    expect(next.status).toBe('succeeded')
    expect(next.progress).toBe(100)
    expect(next.restored).toEqual(['a'])
    expect(isStreamInterrupted(next)).toBe(false)
  })

  it('REST 说任务真失败了，显示任务的失败原因而不是「连接不稳定」', () => {
    const next = foldRestRun(
      { ...base(), closed: true, error: '事件流连接不稳定，已停止自动重试' },
      run({ status: 'failed', error: { message: '模型返回失败' } }),
    )
    expect(next.status).toBe('failed')
    expect(next.error).toBe('模型返回失败')
    expect(isStreamInterrupted(next)).toBe(false)
  })

  it('REST 说还在跑：保持「连接中断」状态，由界面给重试入口', () => {
    const next = foldRestRun({ ...base(), closed: true }, run())
    expect(next.status).toBe('running')
    expect(next.progress).toBe(47)
    expect(isStreamInterrupted(next)).toBe(true)
  })

  it('已经拿到终态帧时不用 REST 覆盖 —— 终态帧比 REST 更即时', () => {
    const done = { ...base(), status: 'succeeded' as const, progress: 100, closed: true }
    expect(foldRestRun(done, run({ status: 'running', progress: 47 }))).toBe(done)
  })

  it('正常关闭（done 帧）不算断流', () => {
    const done = reduceRunStream(
      { ...base(), status: 'running', progress: 90 },
      at({ type: 'done', status: 'succeeded' }),
    )
    expect(isStreamInterrupted(done)).toBe(false)
  })
})
