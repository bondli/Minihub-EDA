// 用途：属性面板：选中元件/导线可编辑属性（位号/值/坐标/旋转/网络/层/线宽/简介）、旋转/删除；悬停「简介」显示名称+简介；板级规则。
import { useEffect, useState } from 'react'
import type { PcbDocument } from '@/types/pcb'
import type { PcbAction } from '@/store/pcbStore'
import { findAnyComponent } from '@/library/custom'
import { layersOf, layerLabel } from '@/types/layers'
import { polygonArea } from '@/lib/geo'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { PanelRightClose, RotateCcw, Trash2 } from 'lucide-react'

interface PropertiesPanelProps {
  doc: PcbDocument
  selection: Set<string>
  dispatch: (a: PcbAction) => void
  onCollapse?: () => void
}

/** 带草稿的输入框：失焦或回车才提交（避免每敲一个字都进撤销历史）。 */
function CommitInput(props: {
  value: string
  onCommit: (v: string) => void
  numeric?: boolean
  step?: number
  placeholder?: string
  title?: string
}): JSX.Element {
  const [draft, setDraft] = useState(props.value)
  useEffect(() => { setDraft(props.value) }, [props.value])
  const commit = (): void => {
    if (draft === props.value) return
    if (props.numeric) {
      const n = parseFloat(draft)
      if (!Number.isFinite(n)) { setDraft(props.value); return }
      props.onCommit(String(n))
      return
    }
    props.onCommit(draft)
  }
  return (
    <Input
      type={props.numeric ? 'number' : 'text'}
      step={props.numeric ? (props.step ?? 0.1) : undefined}
      value={draft}
      placeholder={props.placeholder}
      title={props.title}
      className='h-7 min-w-0 flex-1 px-2 text-xs'
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); commit(); (e.target as HTMLInputElement).blur() }
        if (e.key === 'Escape') setDraft(props.value)
      }}
    />
  )
}

export default function PropertiesPanel({ doc, selection, dispatch, onCollapse }: PropertiesPanelProps): JSX.Element {
  const selId = selection.size === 1 ? [...selection][0] : null
  const fp = selId ? doc.footprints.find((f) => f.id === selId) : null
  const tr = selId && !fp ? doc.traces.find((t) => t.id === selId) : null
  const via = selId && !fp && !tr ? doc.vias.find((v) => v.id === selId) : null
  const cu = selId && !fp && !tr && !via ? Object.values(doc.copper).flat().find((c) => c.id === selId) ?? null : null
  const lib = fp?.libraryId ? findAnyComponent(fp.libraryId) : undefined
  const layers = layersOf(doc)

  const ruleRow = (label: string, key: 'defaultTraceWidth' | 'defaultClearance' | 'defaultViaDrill' | 'defaultViaDiameter', step: number): JSX.Element => (
    <div key={key} className='flex items-center gap-2 text-xs'>
      <span className='w-[60px] shrink-0 text-muted-foreground'>{label}</span>
      <Input
        type='number'
        step={step}
        value={doc.rules[key]}
        className='h-7 w-[76px] px-2 text-xs'
        onChange={(e) => {
          const v = parseFloat(e.target.value)
          if (!Number.isNaN(v)) dispatch({ type: 'set-rule', key, value: v })
        }}
      />
      <span className='text-[11px] text-muted-foreground'>mm</span>
    </div>
  )

  const infoRow = (label: string, value: string | number): JSX.Element => (
    <div key={label} className='flex items-center gap-2 text-xs'>
      <span className='w-[60px] shrink-0 text-muted-foreground'>{label}</span>
      <span className='break-all text-foreground'>{value}</span>
    </div>
  )

  const editRow = (label: string, node: JSX.Element, title?: string): JSX.Element => (
    <div key={label} className='flex items-center gap-2 text-xs'>
      <span className='w-[60px] shrink-0 text-muted-foreground' title={title}>{label}</span>
      {node}
    </div>
  )

  return (
    <Card className='overflow-hidden shadow-none'>
      <div className='flex h-9 items-center justify-between border-b border-border pl-3 pr-1.5 text-xs font-semibold text-muted-foreground'>
        <span>属性</span>
        {onCollapse && (
          <Button variant='ghost' size='icon' className='h-6 w-6 p-0 text-muted-foreground' title='收拢右侧面板' aria-label='收拢右侧面板' onClick={onCollapse}>
            <PanelRightClose className='h-3.5 w-3.5' />
          </Button>
        )}
      </div>

      {fp && (() => {
        const refName = '元件 ' + (fp.ref || '?') + (fp.value ? ' · ' + fp.value : '')
        const desc = (fp.desc || '').trim()
        const autoDesc = lib ? lib.name + '（' + (lib.footprint.name || '封装') + '）· ' + fp.pads.length + ' 个焊盘' + (Object.keys(lib.params).length ? ' · ' + Object.entries(lib.params).map(([k, v]) => k + ' ' + v).join(' / ') : '') : '未填写简介'
        return (
          <div className='space-y-1.5 p-3'>
            {editRow('位号', <CommitInput value={fp.ref} onCommit={(v) => { const r = v.trim(); if (r) dispatch({ type: 'update-footprint', id: fp.id, patch: { ref: r } }) }} />)}
            {editRow('值', <CommitInput value={fp.value} onCommit={(v) => dispatch({ type: 'update-footprint', id: fp.id, patch: { value: v.trim() } })} />)}
            <div className='flex items-center gap-2 text-xs'>
              <span className='w-[60px] shrink-0 text-muted-foreground'>位置</span>
              <CommitInput value={String(fp.x)} numeric step={0.5} title='X（mm）' onCommit={(v) => dispatch({ type: 'update-footprint', id: fp.id, patch: { x: parseFloat(v) } })} />
              <CommitInput value={String(fp.y)} numeric step={0.5} title='Y（mm）' onCommit={(v) => dispatch({ type: 'update-footprint', id: fp.id, patch: { y: parseFloat(v) } })} />
            </div>
            {editRow('旋转', <CommitInput value={String(fp.rotation)} numeric step={15} title='角度（度）' onCommit={(v) => dispatch({ type: 'update-footprint', id: fp.id, patch: { rotation: ((parseFloat(v) % 360) + 360) % 360 } })} />)}
            {editRow('面', <select
              className='h-7 min-w-0 flex-1 rounded-md border border-input bg-transparent px-2 text-xs'
              value={fp.side === 'bottom' ? 'bottom' : 'top'}
              title='贴装面：底层元件会镜像并从底层焊盘/丝印/制造文件输出'
              onChange={(e) => dispatch({ type: 'update-footprint', id: fp.id, patch: { side: e.target.value === 'bottom' ? 'bottom' : 'top' } })}
            >
              <option value='top'>顶层（正面）</option>
              <option value='bottom'>底层（背面 · 镜像）</option>
            </select>)}
            {editRow('简介', <CommitInput value={fp.desc ?? ''} placeholder='如：风扇调速 MOS 管' title={refName + '\n' + (desc || autoDesc)} onCommit={(v) => dispatch({ type: 'update-footprint', id: fp.id, patch: { desc: v.trim() || undefined } })} />, refName + '\n' + (desc || autoDesc))}
            {desc && <div className='pl-[68px] text-[11px] leading-snug text-muted-foreground' title={refName + '\n' + desc}>{desc}</div>}
            <div className='h-px bg-border' />
            {infoRow('封装', (lib?.footprint.name ?? '-') + ' · ' + fp.pads.length + ' 焊盘')}
            {lib && Object.entries(lib.params).map(([k, v]) => infoRow(k, v))}
            <div className='flex gap-2 pt-1.5'>
              <Button size='sm' variant='outline' className='flex-1' onClick={() => dispatch({ type: 'rotate-footprint', id: fp.id, delta: 90 })}><RotateCcw />旋转 90°</Button>
              <Button size='sm' variant='destructive' onClick={() => dispatch({ type: 'delete-ids', ids: [fp.id] })}><Trash2 />删除</Button>
            </div>
          </div>
        )
      })()}

      {tr && (() => {
        const netName = tr.net ? '网络 ' + tr.net : '未命名网络'
        const refName = '导线 ' + netName + ' · ' + layerLabel(tr.layer)
        const desc = (tr.desc || '').trim()
        const autoDesc = '层 ' + layerLabel(tr.layer) + ' · 线宽 ' + tr.width + 'mm · ' + tr.points.length + ' 个节点'
        const a = tr.points[0], b = tr.points[tr.points.length - 1]
        return (
          <div className='space-y-1.5 p-3'>
            {editRow('网络', <CommitInput value={tr.net} placeholder='如 VCC / GND' onCommit={(v) => dispatch({ type: 'update-trace', id: tr.id, patch: { net: v.trim() } })} />)}
            <div className='flex items-center gap-2 text-xs'>
              <span className='w-[60px] shrink-0 text-muted-foreground'>层</span>
              <select
                className='h-7 min-w-0 flex-1 rounded-md border border-input bg-transparent px-2 text-xs'
                value={tr.layer}
                onChange={(e) => dispatch({ type: 'update-trace', id: tr.id, patch: { layer: e.target.value } })}
              >
                {layers.map((l) => (<option key={l} value={l}>{layerLabel(l)}</option>))}
              </select>
            </div>
            {editRow('线宽', <CommitInput value={String(tr.width)} numeric step={0.05} title='线宽（mm）' onCommit={(v) => dispatch({ type: 'update-trace', id: tr.id, patch: { width: parseFloat(v) } })} />)}
            {editRow('简介', <CommitInput value={tr.desc ?? ''} placeholder='如：VCC 主干供电线' title={refName + '\n' + (desc || autoDesc)} onCommit={(v) => dispatch({ type: 'update-trace', id: tr.id, patch: { desc: v.trim() || undefined } })} />, refName + '\n' + (desc || autoDesc))}
            {desc && <div className='pl-[68px] text-[11px] leading-snug text-muted-foreground' title={refName + '\n' + desc}>{desc}</div>}
            <div className='h-px bg-border' />
            {infoRow('节点数', tr.points.length)}
            {a && b && infoRow('起止', '(' + a.x + ', ' + a.y + ') → (' + b.x + ', ' + b.y + ')')}
            <div className='flex gap-2 pt-1.5'>
              <Button size='sm' variant='destructive' className='flex-1' onClick={() => dispatch({ type: 'delete-ids', ids: [tr.id] })}><Trash2 />删除导线</Button>
            </div>
          </div>
        )
      })()}

      {via && (
        <div className='space-y-1.5 p-3'>
          {infoRow('过孔', via.net ? '网络 ' + via.net : '未命名网络')}
          {infoRow('位置', via.x + ', ' + via.y + ' mm')}
          {infoRow('孔径', via.drill + ' mm')}
          {infoRow('外径', via.diameter + ' mm')}
          <div className='flex gap-2 pt-1.5'>
            <Button size='sm' variant='destructive' className='flex-1' onClick={() => dispatch({ type: 'delete-ids', ids: [via.id] })}><Trash2 />删除过孔</Button>
          </div>
        </div>
      )}

      {cu && (() => {
        const area = cu.shape === 'polygon' ? polygonArea(cu.points) : (cu.w ?? 0) * (cu.h ?? 0)
        return (
          <div className='space-y-1.5 p-3'>
            {editRow('网络', <CommitInput value={cu.net ?? ''} placeholder='如 GND（留空为无网络）' title='铺铜所属网络：同网络焊盘/走线落在铜皮内会被视为连通' onCommit={(v) => dispatch({ type: 'update-copper', id: cu.id, patch: { net: v.trim() || undefined } })} />)}
            <div className='flex items-center gap-2 text-xs'>
              <span className='w-[60px] shrink-0 text-muted-foreground'>层</span>
              <select
                className='h-7 min-w-0 flex-1 rounded-md border border-input bg-transparent px-2 text-xs'
                value={cu.layer}
                title='铺铜所在铜层'
                onChange={(e) => dispatch({ type: 'update-copper', id: cu.id, patch: { layer: e.target.value } })}
              >
                {layers.map((l) => (<option key={l} value={l}>{layerLabel(l)}</option>))}
              </select>
            </div>
            <div className='h-px bg-border' />
            {infoRow('层', layerLabel(cu.layer))}
            {infoRow('面积', area.toFixed(2) + ' mm²')}
            {infoRow('节点数', cu.points.length)}
            <div className='flex gap-2 pt-1.5'>
              <Button size='sm' variant='destructive' className='flex-1' onClick={() => dispatch({ type: 'delete-ids', ids: [cu.id] })}><Trash2 />删除铜皮</Button>
            </div>
          </div>
        )
      })()}

      {!fp && !tr && !via && !cu && selection.size > 1 && (
        <div className='space-y-2 p-3'>
          <div className='text-xs text-muted-foreground'>已选中 {selection.size} 个对象</div>
          <Button size='sm' variant='destructive' className='w-full' onClick={() => dispatch({ type: 'delete-ids', ids: [...selection] })}><Trash2 />删除选中</Button>
        </div>
      )}
      {!fp && !tr && !via && !cu && selection.size <= 1 && (
        <div className='px-3 py-4 text-xs leading-relaxed text-muted-foreground'>选中元件、导线、过孔或铜皮后在此编辑属性（位号、值、坐标、旋转、网络、层、线宽、简介）。</div>
      )}

      <div className='space-y-1.5 border-t border-border p-3'>
        <div className='mb-2 text-xs font-semibold text-muted-foreground'>规则</div>
        {ruleRow('走线宽度', 'defaultTraceWidth', 0.05)}
        {ruleRow('安全间距', 'defaultClearance', 0.05)}
        {ruleRow('过孔孔径', 'defaultViaDrill', 0.05)}
        {ruleRow('过孔外径', 'defaultViaDiameter', 0.05)}
      </div>
    </Card>
  )
}
