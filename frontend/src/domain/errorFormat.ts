/**
 * 把 Agent / 模型报错拆分为面向用户的「中文人话摘要」与可折叠的「技术详情」。
 *
 * 兼容两类来源：
 *   1. 新版后端格式：`友好摘要\n\n[技术详情]\n原始信息`
 *   2. 历史存量记录或原始 SDK 报错（如 `Error code: 403 - {'error': {'code': 'AllocationQuota.FreeTierOnly'...}}`）
 */

export interface FormattedError {
  summary: string
  detail: string | null
}

const DETAIL_MARKER = '\n\n[技术详情]\n'

export function parseAgentError(raw: string): FormattedError {
  const trimmed = raw.trim()
  if (!trimmed) {
    return { summary: '操作失败，请稍后重试。', detail: null }
  }

  const markerIdx = trimmed.indexOf(DETAIL_MARKER)
  if (markerIdx !== -1) {
    const summary = trimmed.slice(0, markerIdx).trim()
    const detail = trimmed.slice(markerIdx + DETAIL_MARKER.length).trim()
    return {
      summary: summary || '操作失败，请稍后重试。',
      detail: detail || null,
    }
  }

  const lower = trimmed.toLowerCase()
  if (lower.includes('freetieronly') || lower.includes('free quota exhausted')) {
    return {
      summary:
        '当前模型的免费额度已用完：请在模型控制台关闭「仅使用免费额度」并充值，或切换其他可用模型后重试。',
      detail: trimmed,
    }
  }
  if (
    lower.includes('arrearage') ||
    lower.includes('insufficient_quota') ||
    lower.includes('insufficient balance') ||
    lower.includes('quota exceeded')
  ) {
    return {
      summary: '模型账户余额或额度不足：请充值或更换模型配置后重试。',
      detail: trimmed,
    }
  }
  if (lower.includes('error code: 401') || lower.includes('authenticationerror')) {
    return {
      summary: '模型鉴权失败（401）：请检查 API Key 配置是否有效或已过期。',
      detail: trimmed,
    }
  }
  if (lower.includes('error code: 429') || lower.includes('ratelimit')) {
    return {
      summary: '模型请求过于频繁（429）：请稍等几秒后重试。',
      detail: trimmed,
    }
  }
  if (lower.includes('error code: 403') || lower.includes('permissiondenied')) {
    return {
      summary: '模型服务拒绝访问（403）：请检查账号权限、额度状态或模型授权。',
      detail: trimmed,
    }
  }
  if (/error code:\s*5\d\d/.test(lower)) {
    return {
      summary: '模型服务暂时不可用：服务端出现波动，请稍后重试。',
      detail: trimmed,
    }
  }

  const looksTechnical =
    trimmed.includes('Error code:') ||
    trimmed.includes("{'error':") ||
    trimmed.includes('{"error":') ||
    trimmed.length > 120

  if (looksTechnical) {
    const firstColon = trimmed.indexOf('：')
    const head =
      firstColon > 0 && firstColon <= 36
        ? `${trimmed.slice(0, firstColon)}，请稍后重试或展开技术详情排查。`
        : '模型调用失败，请稍后重试或展开技术详情排查。'
    return { summary: head, detail: trimmed }
  }

  return { summary: trimmed, detail: null }
}
