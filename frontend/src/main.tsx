import React from 'react'
import ReactDOM from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from './lib/queryClient'
import { App as AntdApp, ConfigProvider } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import App from './App'
import { setUnauthorizedHandler } from './api/client'
import { antdTheme } from './lib/antdTheme'
import { useAuthStore } from './stores/authStore'
import './index.css'

// 401 时同步退出登录态，让路由守卫把用户送回登录页
setUnauthorizedHandler(() => useAuthStore.getState().signOut())

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ConfigProvider locale={zhCN} theme={antdTheme}>
      {/* AntdApp 提供 message/modal/notification 的 context：静态 API 拿不到主题与 locale，
          antd 6 会告警。业务组件一律用 App.useApp() 取实例。 */}
      <AntdApp>
        <QueryClientProvider client={queryClient}>
          <App />
        </QueryClientProvider>
      </AntdApp>
    </ConfigProvider>
  </React.StrictMode>,
)
