import { describe, expect, it } from 'vitest'
import { BoardSession, normalizeDoc } from '../src/agent/boardSession.js'
import { buildTools } from '../src/agent/tools.js'
import { runDrc } from '../src/domain/pcb/drc.js'

function makeSession() {
  const doc = normalizeDoc({ name: 'test' })
  return new BoardSession(doc, [], { activeLayer: 'top', grid: 0.5 })
}

async function call(session: BoardSession, name: string, args: Record<string, unknown>) {
  const entry = buildTools(session).find((e) => e.name === name)
  if (!entry) throw new Error('tool not found: ' + name)
  const res = await entry.tool.execute('call_test', args)
  const text = (res.content[0] as { text: string }).text
  return { res, data: JSON.parse(text) }
}

describe('server EDA tools', () => {
  it('sets outline, places a component, assigns nets and runs DRC', async () => {
    const s = makeSession()
    let r = await call(s, 'set_outline', { width: 60, height: 40 })
    expect(r.data.ok).toBe(true)
    expect(s.doc.outline[0]).toHaveLength(4)

    r = await call(s, 'place_component', { lib: 'ic-soic8', x: 20, y: 15 })
    expect(r.data.ok).toBe(true)
    expect(r.data.component.ref).toBe('U1')

    const padIds = s.doc.footprints[0].pads.slice(0, 2).map((p) => `U1.${p.pin}`)
    r = await call(s, 'set_net_targets', { targets: padIds, net: 'VCC' })
    expect(r.data.ok).toBe(true)
    expect(r.data.changed).toBe(2)

    r = await call(s, 'add_trace', {
      points: [
        { x: 18.095, y: 13.25 },
        { x: 18.095, y: 10 },
        { x: 19.365, y: 10 },
        { x: 19.365, y: 13.25 }
      ],
      net: 'VCC',
      layer: 'top'
    })
    expect(r.data.ok).toBe(true)
    expect(s.doc.traces).toHaveLength(1)

    r = await call(s, 'run_design_tests', {})
    expect(r.data.ok).toBe(true)
    expect(Array.isArray(r.data.findings)).toBe(true)
    expect(r.data.passed).toBe(true)
    expect(s.boardChanged).toBe(true)
  })

  it('rejects invalid updates without throwing', async () => {
    const s = makeSession()
    const r = await call(s, 'place_component', { lib: 'not-exist', x: 1, y: 2 })
    expect(r.data.ok).toBe(false)
    expect(r.res.isError).toBe(true)

    const del = await call(s, 'delete_objects', { targets: ['no-such-id'] })
    expect(del.data.ok).toBe(false)
    expect(s.boardChanged).toBe(false)

    const trace = await call(s, 'add_trace', { points: [{ x: 0, y: 0 }] })
    expect(trace.data.ok).toBe(false)
  })

  it('supports UI actions without mutating PCB geometry', async () => {
    const s = makeSession()
    await call(s, 'set_outline', { width: 30, height: 20 })
    await call(s, 'place_component', { lib: 'ic-soic8', x: 15, y: 10 })
    const before = JSON.stringify(s.doc)
    const zoom = await call(s, 'zoom_to', { ref: 'U1' })
    expect(zoom.data.ok).toBe(true)
    expect(s.actions).toContainEqual({ type: 'zoom_to', x: 15, y: 10 })
    expect(JSON.stringify(s.doc)).toBe(before)
    const layer = await call(s, 'set_active_layer', { layer: 'bottom' })
    expect(layer.data.ok).toBe(true)
    expect(s.ui.activeLayer).toBe('bottom')
  })

  it('DRC reports missing outline and dangling traces', () => {
    const doc = normalizeDoc({ name: 'drc' })
    const r1 = runDrc(doc)
    expect(r1.findings.some((f) => f.severity === 'error' && f.message.includes('没有板框'))).toBe(true)
    doc.traces.push({ id: 't1', net: 'N1', layer: 'top', width: 0.3, points: [{ x: 1, y: 1 }, { x: 5, y: 1 }] })
    const r2 = runDrc(doc)
    expect(r2.findings.filter((f) => f.message.includes('悬空')).length).toBeGreaterThanOrEqual(2)
  })
})
