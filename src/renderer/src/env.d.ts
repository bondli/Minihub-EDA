// 用途：TS 声明：允许 import *.png 资源。
declare module '*.png' {
  const src: string
  export default src
}