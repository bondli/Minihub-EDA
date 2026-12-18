// 用途：属性面板：选中对象信息与操作（旋转/删除）、板级规则（默认线宽/间距/过孔）。
import type { PcbDocument } from '@/types/pcb'
import type { PcbAction } from '@/store/pcbStore'
import { formatMm } from '@/lib/geo'
import { findComponent } from '@/library/catalog'

interface PropertiesPanelProps {
  doc: PcbDocument
  selection: Set<string>
  dispatch: (a: PcbAction) => void
}

export default function PropertiesPanel({ doc, selection, dispatch }: PropertiesPanelProps): JSX.Element {
  const selId = selection.size === 1 ? [...selection][0] : null
  const fp = selId ? doc.footprints.find((f) => f.id === selId) : null
  const lib = fp?.libraryId ? findComponent(fp.libraryId) : undefined

  const ruleRow = (label: string, key: 'defaultTraceWidth' | 'defaultClearance' | 'defaultViaDrill' | 'defaultViaDiameter', step: number): JSX.Element => (
    <div className="prop-row">
      <span className="prop-label">{label}</span>
      <input
        type="number"
        step={step}
        value={doc.rules[key]}
        onChange={(e) => {
          const v = parseFloat(e.target.value)
          if (!Number.isNaN(v)) dispatch({ type: 'set-rule', key, value: v })
        }}
      />
      <span className="prop-unit">mm</span>
    </div>
  )

  return (
    <div className="panel properties-panel">
      <div className="panel-title">属性</div>
      {fp && (
        <div className="prop-block">
          <div className="prop-row"><span className="prop-label">位号</span><span className="prop-value">{fp.ref}</span></div>
          <div className="prop-row"><span className="prop-label">值</span><span className="prop-value">{fp.value}</span></div>
          <div className="prop-row"><span className="prop-label">位置</span><span className="prop-value">{formatMm(fp.x)}, {formatMm(fp.y)}</span></div>
          <div className="prop-row"><span className="prop-label">旋转</span><span className="prop-value">{fp.rotation}°</span></div>
          <div className="prop-row"><span className="prop-label">封装</span><span className="prop-value">{lib?.footprint.name ?? '-'}</span></div>
          <div className="prop-row"><span className="prop-label">焊盘数</span><span className="prop-value">{fp.pads.length}</span></div>
          {lib &&
            Object.entries(lib.params).map(([k, v]) => (
              <div className="prop-row" key={k}><span className="prop-label">{k}</span><span className="prop-value">{v}</span></div>
            ))}
          <div className="prop-actions">
            <button className="btn" onClick={() => dispatch({ type: 'rotate-footprint', id: fp.id, delta: 90 })}>旋转 90°</button>
            <button className="btn danger" onClick={() => dispatch({ type: 'delete-ids', ids: [fp.id] })}>删除</button>
          </div>
        </div>
      )}
      {!fp && <div className="prop-hint">选中元件后在此查看并编辑属性。</div>}
      <div className="prop-block" style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}>
        <div className="prop-subtitle">规则</div>
        {ruleRow('走线宽度', 'defaultTraceWidth', 0.05)}
        {ruleRow('安全间距', 'defaultClearance', 0.05)}
        {ruleRow('过孔孔径', 'defaultViaDrill', 0.05)}
        {ruleRow('过孔外径', 'defaultViaDiameter', 0.05)}
      </div>
    </div>
  )
}