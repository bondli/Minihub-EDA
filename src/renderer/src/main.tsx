// 用途：渲染进程入口：挂载 React；样式引入顺序（Tailwind 放最后以便工具类覆盖旧样式）；设置与我的均为弹窗；Agent 由用户自备模型配置驱动。
import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles/theme.css'
import './styles/app.css'
import './styles/home.css'
import './styles/editor.css'
import './styles/tailwind.css'

createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)