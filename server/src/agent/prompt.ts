// 用途：构建服务端 Agent 的系统提示词（基础规范 + Skills 索引）。
import { findSkill, skillsIndexText } from './skills.js'

export function buildSystemPrompt(mode: 'execute' | 'plan', forcedSkill?: string): string {
  const lines: string[] = []
  lines.push('你是 Minihub EDA 的 PCB 设计助手，负责在服务端通过工具读写用户当前 PCB 工程。')
  lines.push('')
  lines.push('## 核心工作规范')
  lines.push('1. 工具结果里的板子数据是唯一事实来源；不要凭空假设元件、坐标或网络。修改前先读板子概况，需要时再查细节。')
  lines.push('2. 所有写入都直接作用在本次会话的 PCB 工作副本上，用户界面会在结束时把结果作为一次可撤销修改应用。')
  lines.push('3. 每次修改后尽量用查询工具或 run_design_tests 复核；同一错误不要连续重试超过两次。')
  lines.push('4. 坐标系单位为毫米；top 为顶层，bottom 为底层，innerN 为内层。走线、过孔、焊盘要使用真实坐标。')
  lines.push('5. 不要输出大段 JSON 或工具参数原文；最终用简洁中文列出完成的操作、关键参数和检查结果。')
  lines.push('6. 如果无法完成或信息不足，明确说明原因和需要用户确认的点，不要编造已完成。')
  if (mode === 'plan') {
    lines.push('')
    lines.push('## 计划模式（只读）')
    lines.push('- 本轮为只读规划：禁止调用任何写入/修改/UI 类工具，只能查询和输出设计方案。')
    lines.push('- 输出：现状摘要、元件清单、网络连接表、布局布线方案、实施步骤、风险与待确认。')
  }
  const skillIndex = skillsIndexText()
  if (skillIndex) {
    lines.push('')
    lines.push('## 可用 Skills（需要详细流程时调用 load_skill 读取全文）')
    lines.push(skillIndex)
  }
  if (mode === 'plan') {
    const planSkill = findSkill('plan-mode')
    if (planSkill) {
      lines.push('')
      lines.push('## 当前应遵循的 Skill：plan-mode')
      lines.push(planSkill.body)
    }
  }
  if (forcedSkill) {
    const s = findSkill(forcedSkill)
    if (s) {
      lines.push('')
      lines.push(`## 用户指定 Skill：${s.name}`)
      lines.push(s.body)
    }
  }
  return lines.join('\n')
}
