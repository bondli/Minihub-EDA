// 用途：图层面板：各层显隐开关、当前走线层、栅格选择。
import type { LayerVis } from './canvasRenderer'

interface LayersPanelProps {
  layers: LayerVis
  setLayers: (l: LayerVis) => void
  routeLayer: 'top' | 'bottom'
  setRouteLayer: (l: 'top' | 'bottom') => void
  grid: number
  setGrid: (n: number) => void
}

interface RowDef {
  key: keyof LayerVis
  name: string
  color: string
  routable?: 'top' | 'bottom'
}

export default function LayersPanel({ layers, setLayers, routeLayer, setRouteLayer, grid, setGrid }: LayersPanelProps): JSX.Element {
  const rows: RowDef[] = [
    { key: 'top', name: '顶层铜', color: 'var(--top-copper)', routable: 'top' },
    { key: 'bottom', name: '底层铜', color: 'var(--bottom-copper)', routable: 'bottom' },
    { key: 'silkscreen', name: '丝印', color: 'var(--silkscreen)' },
    { key: 'outline', name: '板框', color: 'var(--outline)' },
    { key: 'drill', name: '钻孔', color: 'var(--drill)' }
  ]

  return (
    <div className="panel layers-panel">
      <div className="panel-title">图层</div>
      <div className="layers-list">
        {rows.map((r) => (
          <div
            key={r.key}
            className={'layer-row' + (r.routable && r.routable === routeLayer ? ' active' : '')}
            onClick={() => (r.routable ? setRouteLayer(r.routable) : setLayers({ ...layers, [r.key]: !layers[r.key] }))}
          >
            <span className="layer-swatch" style={{ background: layers[r.key] ? r.color : 'transparent' }} />
            <span className="layer-name">{r.name}</span>
            {r.routable && <span className="tag" style={{ fontSize: 10 }}>走线层</span>}
            <span className="layer-eye">{layers[r.key] ? '●' : '○'}</span>
          </div>
        ))}
      </div>
      <div className="panel-title" style={{ borderTop: '1px solid var(--border)' }}>栅格</div>
      <div className="layers-list">
        <div className="layer-row">
          <span className="layer-name">栅格间距</span>
          <select value={grid} onChange={(e) => setGrid(parseFloat(e.target.value))} style={{ width: 90 }}>
            {[2.5, 1, 0.5, 0.25, 0.1].map((g) => (
              <option key={g} value={g}>{g} mm</option>
            ))}
          </select>
        </div>
      </div>
    </div>
  )
}