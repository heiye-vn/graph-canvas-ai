/**
 * 首屏输入区。
 *
 * 提交后的行为分两种情况，目的都是**不让 prompt 白写一遍**：
 *   - 已登录：带着 prompt 直接落到创作页
 *   - 未登录：先去登录，登录页再把 prompt 接力送过去
 */

import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Input } from 'antd'
import { SendOutlined } from '@ant-design/icons'

import { EXAMPLE_PROMPTS } from '@/lib/marketing'
import { useAuthStore } from '@/stores/authStore'

export default function PromptComposer() {
  const navigate = useNavigate()
  const { user } = useAuthStore()
  const [prompt, setPrompt] = useState('')

  function submit() {
    const value = prompt.trim()
    if (!value) return
    if (user) {
      navigate('/create', { state: { prompt: value } })
      return
    }
    navigate('/login', { state: { next: '/create', prompt: value } })
  }

  return (
    <div className="bg-paper border-line rounded-card border p-4 shadow-card">
      <Input.TextArea
        value={prompt}
        aria-label="画面描述"
        onChange={(e) => setPrompt(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault()
            submit()
          }
        }}
        rows={3}
        placeholder="描述你要的画面，例如：磨砂玻璃精华瓶立在亚克力台上，柔和顶光，白底电商主图"
      />

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button
          type="primary"
          icon={<SendOutlined />}
          disabled={prompt.trim().length === 0}
          onClick={submit}
        >
          {user ? '去生成' : '登录后生成'}
        </Button>
        <span className="text-muted text-xs">⌘/Ctrl + Enter 提交</span>
      </div>

      <div className="border-line mt-4 border-t pt-3">
        <p className="text-muted mb-2 text-xs" id="example-prompts-label">
          试试这些
        </p>
        {/* 用原生 button 而不是给 Tag 加 role="button"：
            原来的写法没有 tabIndex，键盘用户根本 Tab 不到这些示例（实测 tabIndex = -1）。
            按钮语义、焦点顺序、Enter/Space 激活都由浏览器保证。 */}
        <div className="flex flex-wrap gap-2" role="group" aria-labelledby="example-prompts-label">
          {EXAMPLE_PROMPTS.map((example) => (
            <button
              key={example}
              type="button"
              onClick={() => setPrompt(example)}
              title={example}
              className="border-line bg-soft text-muted hover:border-brand hover:text-brand cursor-pointer rounded-control border px-2.5 py-1 text-xs transition-colors"
            >
              {example.length > 22 ? `${example.slice(0, 22)}…` : example}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
