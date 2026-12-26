// 用途：Gerber 导入对话框：文件列表、图层映射下拉、钻孔检测告警、确认导入。
import { useState } from 'react'
import type { PcbDocument } from '@/types/pcb'
import { classifyFiles, buildPcbFromGerber, type ImportedFile, type GerberLayerRole } from './importGerber'
import { addCustomComponents } from '@/library/custom'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Alert } from '@/components/ui/alert'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { AlertTriangle, CheckCircle2, RefreshCw, Upload } from 'lucide-react'

export interface GerberImportInfo {
  /** 识别并放到板上的元件数 */
  footprints: number
  /** 反推出的封装种类数（写入个人自定义元件库） */
  components: number
  /** 是否成功同步到云端个人元件库 */
  cloudOk: boolean
  error?: string
  /** 其中按 FlyingProbeTesting.json（飞针测试文件）真值还原的元件数 */
  probeParts?: number
}

interface ImportDialogProps {
  onDone: (name: string, doc: PcbDocument, info: GerberImportInfo) => void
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
  const [result, setResult] = useState<{ doc: PcbDocument; info: GerberImportInfo } | null>(null)

  const pick = async (): Promise<void> => {
    const opened = await window.minihub.dialog.openFiles()
    if (opened.length === 0) return
    setFiles(classifyFiles(opened))
    setError('')
    setResult(null)
  }

  const setRole = (i: number, role: GerberLayerRole): void => {
    setFiles((fs) => (fs ? fs.map((f, j) => (j === i ? { ...f, role } : f)) : null))
  }

  const importNow = async (): Promise<void> => {
    if (!files || files.length === 0) return
    setBusy(true)
    setError('')
    try {
      const projName = name.trim() || 'Gerber 导入'
      const res = buildPcbFromGerber(projName, files)
      let cloudOk = true
      let libErr = ''
      if (res.components.length > 0) {
        const saved = await addCustomComponents(res.components)
        cloudOk = saved.cloudOk
        libErr = saved.error ?? ''
      }
      setResult({
        doc: res.doc,
        info: {
          footprints: res.footprintCount,
          components: res.components.length,
          cloudOk,
          error: libErr,
          probeParts: res.probeParts
        }
      })
      setBusy(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }

  const openProject = (): void => {
    if (!result) return
    setBusy(true)
    onDone(name.trim() || 'Gerber 导入', result.doc, result.info)
  }

  const drillCount = files ? files.filter((f) => f.kind === 'drill').length : 0
  const gerberCount = files ? files.filter((f) => f.kind === 'gerber').length : 0

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className='sm:max-w-[760px]'>
        <DialogHeader>
          <DialogTitle>导入 Gerber</DialogTitle>
          <DialogDescription>
            选择 Gerber 文件、钻孔文件或含它们的 ZIP 压缩包，自动识别图层并转为可编辑 PCB。ZIP 里带 EasyEDA 的 FlyingProbeTesting.json（飞针测试文件）时，位号、层、引脚号、焊盘和网络都直接取文件里的真值；没有该文件时按焊盘、钻孔、丝印几何反推。识别出的封装会自动加入你的个人自定义元件库。
          </DialogDescription>
        </DialogHeader>

        {!files && (
          <div className='flex items-center gap-2'>
            <Button onClick={() => void pick()} disabled={busy}><Upload />选择 Gerber 文件 / ZIP…</Button>
          </div>
        )}

        {files && !result && (
          <>
            {drillCount === 0 ? (
              <Alert variant='warning'>
                <AlertTriangle />
                <span>未检测到钻孔表（钻孔文件）。导入后的板子将没有钻孔信息；如果你的文件集里有 .drl / .txt 钻孔文件，请重新选择并一并加入。</span>
              </Alert>
            ) : (
              <Alert variant='success'>
                <CheckCircle2 />
                <span>检测到 {drillCount} 个钻孔文件，将一并导入。</span>
              </Alert>
            )}

            <div className='import-list-scroll max-h-[280px] overflow-y-scroll rounded-lg border border-border'>
              <table className='w-full border-collapse text-xs'>
                <thead className='sticky top-0 bg-card'>
                  <tr className='border-b border-border text-left text-muted-foreground'>
                    <th className='px-2.5 py-2 font-medium'>文件</th>
                    <th className='w-[96px] px-2.5 py-2 font-medium'>类型</th>
                    <th className='w-[168px] px-2.5 py-2 font-medium'>映射图层</th>
                  </tr>
                </thead>
                <tbody>
                  {files.map((f, i) => (
                    <tr key={f.name + i} className='border-b border-border last:border-b-0'>
                      <td className='break-all px-2.5 py-2'>{f.name}</td>
                      <td className='px-2.5 py-2 text-muted-foreground'>{KIND_LABEL[f.kind]}</td>
                      <td className='px-2.5 py-2'>
                        {f.kind === 'drill' ? (
                          <Badge>自动识别为钻孔</Badge>
                        ) : /FlyingProbeTesting\.json$/i.test(f.name) ? (
                          <Badge>飞针真值文件</Badge>
                        ) : (
                          <Select value={f.role} onValueChange={(v) => setRole(i, v as GerberLayerRole)}>
                            <SelectTrigger className='h-7 w-[140px] text-xs'><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {ROLES.map((r) => (
                                <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {files.length > 4 && <div className='text-[11.5px] text-muted-foreground'>共 {files.length} 个文件 · 列表可上下滚动</div>}

            <div className='flex flex-wrap items-end gap-2'>
              <div className='grid min-w-[200px] flex-1 gap-1.5'>
                <Label htmlFor='import-name'>项目名称</Label>
                <Input id='import-name' value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <Button variant='outline' onClick={() => setFiles(null)}><RefreshCw />重新选择</Button>
              <Button onClick={() => void importNow()} disabled={busy || gerberCount === 0}>导入并打开</Button>
            </div>
          </>
        )}

        {files && result && (
          <div className='grid gap-3'>
            {result.info.footprints > 0 ? (
              <Alert variant={result.info.cloudOk ? 'success' : 'warning'}>
                <CheckCircle2 />
                <span>
                  已识别 {result.info.footprints} 个元件（{result.info.components} 种封装）
                  {result.info.probeParts
                    ? '，其中 ' + result.info.probeParts + ' 个按飞针文件还原了位号/引脚/网络'
                    : ''}
                  ，
                  {result.info.cloudOk
                    ? '并已加入你的个人自定义元件库。'
                    : '但云端同步失败：' + (result.info.error || '未知错误') + '（已保存在本机元件库缓存，联网后重启可重试）。'}
                </span>
              </Alert>
            ) : (
              <Alert variant='warning'>
                <AlertTriangle />
                <span>没有从这些文件里识别出元件（没有可分组到丝印框或阵列里的焊盘），焊盘会保留为铜区。</span>
              </Alert>
            )}
            <div className='text-[11.5px] leading-relaxed text-muted-foreground'>
              {result.info.probeParts
                ? '飞针文件（FlyingProbeTesting.json）给出了元件的位号、所在层、坐标、引脚号、焊盘尺寸与网络名，这些直接采用；丝印按元件外框就近归属。'
                : 'Gerber 本身不含位号与器件参数：位号（R1/U1…）、封装名与引脚号都是按焊盘、钻孔、丝印位置推测的。'}
              {result.info.probeParts && result.info.probeParts < result.info.footprints
                ? ' 没有真值的其余元件仍是几何推测。'
                : ''}
              器件类型（电阻/电容/集成电路等）按位号前缀推测，位号值与封装名进入编辑器后可在属性面板里修改。
            </div>
            <div className='flex flex-wrap items-center justify-end gap-2'>
              <Button variant='outline' onClick={() => { setResult(null); setFiles(null); setBusy(false) }}><RefreshCw />重新选择</Button>
              <Button onClick={openProject} disabled={busy}>打开项目</Button>
            </div>
          </div>
        )}

        {error && (
          <Alert variant='destructive'>
            <AlertTriangle />
            <span>{error}</span>
          </Alert>
        )}
      </DialogContent>
    </Dialog>
  )
}
