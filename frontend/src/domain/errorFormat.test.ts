import { describe, expect, it } from 'vitest'

import { parseAgentError } from '@/domain/errorFormat'

describe('parseAgentError', () => {
  it('按 [技术详情] 拆分新版后端友好错误', () => {
    const raw =
      '当前模型的免费额度已用完：请关闭仅免费额度开关。\n\n[技术详情]\nHTTP 403 · code=AllocationQuota.FreeTierOnly'
    const parsed = parseAgentError(raw)
    expect(parsed.summary).toBe('当前模型的免费额度已用完：请关闭仅免费额度开关。')
    expect(parsed.detail).toBe('HTTP 403 · code=AllocationQuota.FreeTierOnly')
  })

  it('将历史 403 FreeTierOnly 原始报错转换为友好中文并保留技术详情', () => {
    const raw =
      "规划模型调用失败（HTTP 403）：Error code: 403 - {'error': {'message': 'Free quota exhausted.', 'code': 'AllocationQuota.FreeTierOnly'}}"
    const parsed = parseAgentError(raw)
    expect(parsed.summary).toContain('免费额度已用完')
    expect(parsed.summary).not.toContain('Error code: 403')
    expect(parsed.detail).toBe(raw)
  })

  it('简短中文业务提示直接展示，不额外折叠技术详情', () => {
    const parsed = parseAgentError('找不到图层「标题」')
    expect(parsed.summary).toBe('找不到图层「标题」')
    expect(parsed.detail).toBeNull()
  })
})
