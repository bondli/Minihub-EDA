// 用途：图层面板：铜层列表（顶层/内层/底层：点名字设为走线层、点圆点显隐）、丝印/板框/钻孔显隐、层数选择（2/4/6/8 层）、栅格选择。
import type { LayerVis } from './canvasRenderer'
import { layerColor, layerLabel } from '@/types/layers'

interface LayersPanelProps {
  layers: LayerVis
  setLayers: (l: LayerVis) => void
  copperLayers: string[]
  routeLayer: string
  setRouteLayer: (l: string) => void
  onSetLayerCount: (n: number) => void
  grid: number
  setGrid: (n: number) => void
}

export default function LayersPanel({ layers, setLayers, copperLayers, routeLayer, setRouteLayer, onSetLayerCount, grid, setGrid }: LayersPanelProps): JSX.Element {
  const toggleCopper = (id: string): void => {
    setLayers({ ...layers, copper: { ...layers.copper, [id]: layers.copper[id] === false } })
  }
  const others: { key: 'silkscreen' | 'outline' | 'drill'; name: string; color: string }[] = [
    { key: 'silkscreen', name: '丝印', color: 'var(--silkscreen)' },
    { key: 'outline', name: '板框', color: 'var(--outline)' },
    { key: 'drill', name: '钻孔', color: 'var(--drill)' }
  ]

  return (
    <div className="panel layers-panel">
      <div className="panel-title">图层</div>
      <div className="layers-list">
        {copperLayers.map((id) => {
          const vis = layers.copper[id] !== false
          return (
            <div
              key={id}
              className={'layer-row' + (id === routeLayer ? ' active' : '')}
              onClick={() => setRouteLayer(id)}
              title='点击设为当前走线层'
            >
              <span className="layer-swatch" style={{ background: vis ? layerColor(id) : 'transparent' }} />
              <span className="layer-name">{layerLabel(id)}</span>
              {id === routeLayer && <span className="tag" style={{ fontSize: 10 }}>走线层</span>}
              <span className="layer-eye" title='显示/隐藏' onClick={(e) => { e.stopPropagation(); toggleCopper(id) }}>{vis ? '●' : '○'}</span>
            </div>
          )
        })}
        {others.map((r) => (
          <div key={r.key} className={'layer-row'} onClick={() => setLayers({ ...layers, [r.key]: !layers[r.key] })}>
            <span className="layer-swatch" style={{ background: layers[r.key] ? r.color : 'transparent' }} />
            <span className="layer-name">{r.name}</span>
            <span className="layer-eye">{layers[r.key] ? '●' : '○'}</span>
          </div>
        ))}
      </div>
      <div className="panel-title" style={{ borderTop: '1px solid var(--border)' }}>层数</div>
      <div className="layers-list">
        <div className="layer-row" style={{ cursor: 'default' }}>
          <span className="layer-name">铜层数</span>
          <div style={{ display: 'flex', gap: 4 }}>
            {[2, 4, 6, 8].map((n) => (
              <button
                key={n}
                className={'btn' + (copperLayers.length === n ? ' primary' : '')}
                style={{ padding: '2px 7px', fontSize: 11 }}
                title={'设为 ' + n + ' 层板' + (n < copperLayers.length ? '（超出层上的走线会被删除）' : '')}
                onClick={() => { if (copperLayers.length !== n) onSetLayerCount(n) }}
              >
                {n}层
              </button>
            ))}
          </div>
        </div>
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
