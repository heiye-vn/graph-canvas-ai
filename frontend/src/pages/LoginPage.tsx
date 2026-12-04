/**
 * 登录 / 注册页。
 *
 * 布局是**左右两栏**：左栏品牌区（logo、slogan、能力清单、三档交付尺寸），
 * 右栏表单。两页都保留但职责不同 —— 落地页是给未登录访客的销售页，这里是
 * 「已经决定要进来了」的人看的入口：不需要再讲一遍流程，但得让人确认
 * 「我进的是那个产品」而不是一张孤零零的表单卡片。
 *
 * 窄屏（<1024px）下左栏收起，只留表单：品牌区是加分项，不是登录的必要条件，
 * 不该在小屏上把表单挤到首屏以下。
 *
 * 表单校验交给 antd Form 而不是原生 required：原生气泡是浏览器自绘的，
 * 样式不受主题控制，报错位置和文案也和组件库的其余部分对不齐。
 */

import { useEffect, useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { App as AntdApp, Button, Form, Input } from 'antd'
import { ArrowLeftOutlined, CheckOutlined, LockOutlined, MailOutlined } from '@ant-design/icons'

import { ApiError } from '@/api/client'
import BrandMark, { BrandLogoIcon } from '@/components/BrandMark'
import { APP_NAME, APP_TAGLINE } from '@/lib/brand'
import { CAPABILITIES, DELIVERY_RATIOS } from '@/lib/marketing'
import { useAuthStore } from '@/stores/authStore'


interface LoginLocationState {
  /** 从落地页输入完 prompt 被拦到登录页时，记下要去哪、带什么 */
  next?: string
  prompt?: string
  nextState?: unknown
}

interface LoginForm {
  email: string
  password: string
}

/** 后端 `schemas/auth.py` 的密码上限：前端先拦住，别让用户撞 422 才知道 */
const PASSWORD_MAX = 128

/** 友好化错误提示文案，避免向用户直接暴露 500 等晦涩的技术状态码 */
function formatAuthError(err: unknown, mode: 'login' | 'register'): string {
  if (err instanceof ApiError) {
    if (err.status === 401 || err.status === 403) {
      return mode === 'login' ? '账号或密码错误，请核对后重试' : '注册认证失败，请稍后重试'
    }
    if (err.status === 409) {
      return '该邮箱已被注册，请直接登录'
    }
    if (err.status === 422) {
      // FastAPI 的 422 detail 是数组，client.ts 取不到可读文案，落到这里统一兜住
      return mode === 'register'
        ? `请检查邮箱格式，密码需 8–${PASSWORD_MAX} 位`
        : '请检查邮箱格式和密码长度后重试'
    }
    if (err.status === 429) {
      return '尝试过于频繁，请稍后再试'
    }
    if (err.status >= 500) {
      return '服务器开小差了，请稍后重试'
    }
    if (err.message && !err.message.includes('请求失败（500）') && !err.message.includes('请求失败 (500)')) {
      return err.message
    }
  }
  if (err instanceof Error) {
    if (err.message.includes('500')) {
      return '服务器开小差了，请稍后重试'
    }
    if (err.message.toLowerCase().includes('network') || err.message.includes('Failed to fetch')) {
      return '网络连接异常，请检查网络后重试'
    }
    return err.message
  }
  return mode === 'login' ? '登录失败，请稍后重试' : '注册失败，请稍后重试'
}

/** 左栏品牌区：只讲「是什么 / 能干什么」，不重复落地页的流程与示意图。 */
function BrandPanel() {
  return (
    <aside
      aria-label="产品介绍"
      className="bg-dark relative hidden overflow-hidden px-14 py-12 text-paper lg:flex lg:w-[46%] lg:shrink-0 lg:flex-col lg:justify-between xl:px-20"
    >
      {/* 品牌柔光：深色底上给一层方向感，避免整块死黑 */}
      <div
        aria-hidden
        className="pointer-events-none absolute -top-32 -left-24 size-[520px] rounded-full opacity-30"
        style={{ background: 'radial-gradient(circle, #2563eb 0%, transparent 70%)' }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -right-32 -bottom-40 size-[460px] rounded-full opacity-20"
        style={{ background: 'radial-gradient(circle, #ec4899 0%, transparent 70%)' }}
      />

      {/* 上下两块由 justify-between 推到两端：logo 贴顶、能力清单贴底，
          中间的留白是有意的编辑式排版，不塞内容进去凑满。 */}
      <div className="relative">
        <BrandMark className="[&_span]:text-paper" />
        <p className="mt-10 max-w-md text-3xl leading-snug font-medium tracking-tight xl:text-4xl">
          {APP_TAGLINE}
        </p>
        <p className="mt-4 max-w-md text-sm leading-relaxed text-paper/70">
          不用在参数面板里试半天。把想要的效果说清楚，剩下的交给 {APP_NAME}：出候选、挑图、精修，一直到导出能直接上架的物料。
        </p>
      </div>

      <div className="relative">
        <ul className="m-0 max-w-md list-none space-y-3 p-0">
          {CAPABILITIES.map((capability) => (
            <li key={capability.id} className="flex items-start gap-3">
              <span
                aria-hidden
                className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-paper/10 text-paper"
              >
                <CheckOutlined className="text-[10px]" />
              </span>
              <span className="text-sm leading-relaxed text-paper/85">
                <strong className="font-medium text-paper">{capability.label}</strong>
                <span className="text-paper/60"> · </span>
                {capability.title}
              </span>
            </li>
          ))}
        </ul>

        <dl className="mt-10 flex flex-wrap gap-x-8 gap-y-3">
          {DELIVERY_RATIOS.map((ratio) => (
            <div key={ratio.label} className="border-l-2 border-paper/20 pl-3">
              <dt className="font-mono text-sm text-paper">{ratio.label}</dt>
              <dd className="m-0 text-xs text-paper/60">{ratio.usage}</dd>
            </div>
          ))}
        </dl>
      </div>
    </aside>
  )
}

/** 窄屏顶部的品牌条：左栏收起后仍要让人一眼认得出是哪个产品。 */
function CompactBrand() {
  return (
    <div className="mb-6 flex flex-col items-center lg:hidden">
      <BrandLogoIcon size={40} />
      <p className="text-muted mt-2.5 mb-0 text-xs">{APP_TAGLINE}</p>
    </div>
  )
}

export default function LoginPage() {
  const location = useLocation()
  const { user, loading, signIn, signUp } = useAuthStore()
  const { message } = AntdApp.useApp()

  const state = location.state as LoginLocationState | null
  const requestedNext = state?.next
  const next = typeof requestedNext === 'string'
    && /^\/(create|assets|candidates|editor|metrics)(?:[/?#]|$)/.test(requestedNext)
    && !requestedNext.includes('\\')
    ? requestedNext : '/create'
  const nextState = state?.nextState ?? (typeof state?.prompt === 'string' ? { prompt: state.prompt } : undefined)

  // hooks 必须全部在任何提前 return 之前调用
  const [form] = Form.useForm<LoginForm>()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    document.title = `${mode === 'login' ? '登录' : '注册'} · ${APP_NAME} AI`
  }, [mode])

  // bootstrap 还没跑完先不渲染表单，避免已登录用户看到登录页闪一下
  if (loading) {
    return (
      <div className="bg-canvas flex min-h-full items-center justify-center">
        <span className="text-muted text-sm">加载中…</span>
      </div>
    )
  }

  // 登录成功后 user 变化同样会走到这里 —— 导航只发生在这一处，prompt 不会丢。
  if (user) {
    return (
      <Navigate to={next} replace state={nextState} />
    )
  }

  async function onSubmit(values: LoginForm) {
    setSubmitting(true)
    try {
      if (mode === 'login') await signIn(values.email, values.password)
      else await signUp(values.email, values.password)
      // 不在这里 navigate：登录成功会让上面的 user 判定接管跳转（含 prompt 接力）
    } catch (err) {
      message.error(formatAuthError(err, mode))
    } finally {
      setSubmitting(false)
    }
  }

  /**
   * 切换登录/注册时清掉上一模式留下的校验报错。
   *
   * 不清的话：登录态空提交留下的「请输入密码」会跟着进注册态，而注册态的
   * 「至少 8 位」规则要等下次输入才生效 —— 用户看到的报错和当前模式对不上。
   */
  function toggleMode() {
    form.resetFields()
    setMode(mode === 'login' ? 'register' : 'login')
  }

  return (
    <div className="bg-canvas relative flex min-h-full">
      <BrandPanel />

      <main className="relative flex min-w-0 flex-1 flex-col justify-center px-6 py-12 sm:px-10">
        <div className="mx-auto w-full max-w-sm">
          <div className="mb-6">
            {/* 只用 Link，不用 <Link><Button/></Link>：那会让一个控件占两个 Tab 停靠点
                （a 和 button 都可聚焦），键盘用户要按两次才能到邮箱框。 */}
            <Link
              to="/"
              className="text-muted hover:text-ink focus-visible:outline-brand inline-flex items-center gap-1.5 rounded-control text-sm no-underline transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <ArrowLeftOutlined className="text-xs" aria-hidden />
              返回首页
            </Link>
          </div>

          <CompactBrand />

          <h1 className="text-ink m-0 text-center text-xl font-bold tracking-tight lg:text-left">
            {mode === 'login' ? '登录工作台' : '开启创作之旅'}
          </h1>
          <p className="text-muted mt-1 mb-6 text-center text-xs lg:text-left">
            多图层 AI 图像生成与微调平台
          </p>

          <Form
            form={form}
            size="middle"
            layout="vertical"
            requiredMark={false}
            onFinish={onSubmit}
          >
            <Form.Item
              name="email"
              label={<span className="text-ink text-xs font-medium">工作邮箱</span>}
              rules={[
                { required: true, message: '请输入邮箱' },
                { type: 'email', message: '邮箱格式不正确' },
              ]}
              className="mb-3.5!"
            >
              <Input
                prefix={<MailOutlined className="text-faint text-xs" />}
                placeholder="you@example.com"
                autoComplete="email"
                className="rounded-control!"
              />
            </Form.Item>

            <Form.Item
              name="password"
              label={<span className="text-ink text-xs font-medium">账号密码</span>}
              rules={[
                { required: true, message: '请输入密码' },
                ...(mode === 'register'
                  ? [{ min: 8, message: '密码至少 8 位' } as const]
                  : []),
                { max: PASSWORD_MAX, message: `密码最长 ${PASSWORD_MAX} 位` },
              ]}
              className="mb-5!"
            >
              <Input.Password
                prefix={<LockOutlined className="text-faint text-xs" />}
                placeholder={mode === 'register' ? '至少 8 位字符' : '输入您的密码'}
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                maxLength={PASSWORD_MAX}
                className="rounded-control!"
              />
            </Form.Item>

            <Button
              block
              type="primary"
              htmlType="submit"
              loading={submitting}
              className="h-9! text-xs! font-semibold"
            >
              {mode === 'login' ? '登 录' : '创建新账号'}
            </Button>
          </Form>

          <div className="border-line text-muted mt-6 border-t pt-4 text-center text-xs">
            <span>{mode === 'login' ? '还没有账号？' : '已有账号？'}</span>
            <button
              type="button"
              onClick={toggleMode}
              className="text-brand hover:text-brand-strong ml-1.5 cursor-pointer font-semibold underline-offset-2 hover:underline"
            >
              {mode === 'login' ? '免费注册' : '返回登录'}
            </button>
          </div>
        </div>
      </main>
    </div>
  )
}
