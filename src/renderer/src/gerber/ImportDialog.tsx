// 用途：Gerber 导入对话框：文件列表、图层映射下拉、钻孔检测告警、确认导入。
import { useState } from 'react'
import type { PcbDocument } from '@/types/pcb'
import { classifyFiles, buildPcbFromGerber, type ImportedFile, type GerberLayerRole } from './importGerber'

interface ImportDialogProps {
  onDone: (name: string, doc: PcbDocument) => void
  onClose: () => void
}

const ROLES: { value: GerberLayerRole; label: string }[] = [
  { value: 'top', label: '顶层铜' },
  { value: 'bottom', label: '底层铜' },
  { value: 'silkscreen', label: '丝印' },
  { value: 'outline', label: '板框' },
  { value: 'ignore', label: '忽略' }
]

const KIND_LABEL: Record<ImportedFile['kind'], string> = {
  gerber: 'Gerber',
  drill: '钻孔文件',
  unknown: '无法识别'
}

export default function ImportDialog({ onDone, onClose }: ImportDialogProps): JSX.Element {
  const [files, setFiles] = useState<ImportedFile[] | null>(null)
  const [name, setName] = useState('Gerber 导入')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const pick = async (): Promise<void> => {
    const opened = await window.minihub.dialog.openFiles()
    if (opened.length === 0) return
    setFiles(classifyFiles(opened))
    setError('')
  }

  const setRole = (i: number, role: GerberLayerRole): void => {
    setFiles((fs) => (fs ? fs.map((f, j) => (j === i ? { ...f, role } : f)) : null))
  }

  const importNow = (): void => {
    if (!files || files.length === 0) return
    setBusy(true)
    try {
      const { doc } = buildPcbFromGerber(name.trim() || 'Gerber 导入', files)
      onDone(name.trim() || 'Gerber 导入', doc)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }

  const drillCount = files ? files.filter((f) => f.kind === 'drill').length : 0
  const gerberCount = files ? files.filter((f) => f.kind === 'gerber').length : 0

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" style={{ width: 'min(760px, 94vw)', maxHeight: '88vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
        <h3>导入 Gerber</h3>
        <p className="hint">
          选择 Gerber 文件、钻孔文件或含它们的 ZIP 压缩包，自动识别图层并转为可编辑 PCB。导入时会检查是否包含钻孔表（钻孔文件）。
        </p>

        {!files && (
          <div className="field">
            <button className="btn primary" onClick={() => void pick()} disabled={busy}>
              选择 Gerber 文件 / ZIP…
            </button>
          </div>
        )}

        {files && (
          <>
            {drillCount === 0 ? (
              <div className="drill-banner warn">
                ⚠ 未检测到钻孔表（钻孔文件）。导入后的板子将没有钻孔信息；如果你的文件集里有 .drl / .txt 钻孔文件，请重新选择并一并加入。
              </div>
            ) : (
              <div className="drill-banner ok">✓ 检测到 {drillCount} 个钻孔文件，将一并导入。</div>
            )}

            <div className='import-list-scroll' style={{ maxHeight: 280, overflowY: 'scroll', border: '1px solid var(--border)', borderRadius: 6 }}>
            <table className="import-table" style={{ margin: 0 }}>
              <thead>
                <tr>
                  <th>文件</th>
                  <th>类型</th>
                  <th>映射图层</th>
                </tr>
              </thead>
              <tbody>
                {files.map((f, i) => (
                  <tr key={f.name + i}>
                    <td style={{ wordBreak: 'break-all' }}>{f.name}</td>
                    <td>{KIND_LABEL[f.kind]}</td>
                    <td>
                      {f.kind === 'drill' ? (
                        <span className="tag">自动识别为钻孔</span>
                      ) : (
                        <select value={f.role} onChange={(e) => setRole(i, e.target.value as GerberLayerRole)}>
                          {ROLES.map((r) => (
                            <option key={r.value} value={r.value}>{r.label}</option>
                          ))}
                        </select>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
            {files.length > 4 && <div className="hint" style={{ marginTop: 4 }}>共 {files.length} 个文件 · 列表可上下滚动</div>}

            <div className="row" style={{ marginTop: 14, alignItems: 'flex-end' }}>
              <div className="field" style={{ marginBottom: 0, flex: 1 }}>
                <label>项目名称</label>
                <input type="text" value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <button className="btn" onClick={() => setFiles(null)}>重新选择</button>
              <button className="btn primary" onClick={importNow} disabled={busy || gerberCount === 0}>
                导入并打开
              </button>
            </div>
          </>
        )}

        {error && <div className="drill-banner warn" style={{ marginTop: 12 }}>{error}</div>}
      </div>
    </div>
  )
}