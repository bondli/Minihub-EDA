// 用途：Tailwind 配置：内容路径、颜色/圆角/字体/动画 全部映射到主题 CSS 变量；关闭 preflight。
/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: ['class', '[data-theme="dark"]'],
  content: ['./src/renderer/index.html', './src/renderer/src/**/*.{ts,tsx}'],
  corePlugins: { preflight: false },
  theme: {
    extend: {
      colors: {
        background: 'var(--bg)',
        foreground: 'var(--text)',
        card: { DEFAULT: 'var(--bg-elev)', foreground: 'var(--text)' },
        popover: { DEFAULT: 'var(--bg-elev)', foreground: 'var(--text)' },
        primary: { DEFAULT: 'var(--accent)', foreground: 'var(--accent-fg)' },
        secondary: { DEFAULT: 'var(--chip-bg)', foreground: 'var(--text)' },
        muted: { DEFAULT: 'var(--bg-panel)', foreground: 'var(--text-dim)' },
        accent: { DEFAULT: 'var(--accent-soft)', foreground: 'var(--text)' },
        destructive: { DEFAULT: 'var(--danger)', foreground: '#ffffff' },
        border: 'var(--border-strong)',
        input: 'var(--border-strong)',
        ring: 'var(--accent)'
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 4px)',
        sm: 'calc(var(--radius) - 6px)'
      },
      fontFamily: { sans: ['var(--font)'], mono: ['var(--mono)'] },
      keyframes: {
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'zoom-in': { from: { opacity: '0', transform: 'scale(0.96)' }, to: { opacity: '1', transform: 'scale(1)' } },
        // 弹窗居中缩放：保留 translate(-50%, -50%)，避免动画期间覆盖居中位移导致从右下角放大
        'dialog-in': { from: { opacity: '0', transform: 'translate(-50%, -50%) scale(0.96)' }, to: { opacity: '1', transform: 'translate(-50%, -50%) scale(1)' } },
        'slide-up': { from: { opacity: '0', transform: 'translateY(6px)' }, to: { opacity: '1', transform: 'translateY(0)' } }
      },
      animation: {
        'fade-in': 'fade-in 0.16s ease-out',
        'zoom-in': 'zoom-in 0.16s ease-out',
        'dialog-in': 'dialog-in 0.16s ease-out',
        'slide-up': 'slide-up 0.2s ease-out'
      }
    }
  },
  plugins: []
}