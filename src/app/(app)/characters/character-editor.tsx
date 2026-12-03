'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import type { Character, CharacterImage } from '@/lib/characters/types'
import { MAX_REFERENCE_IMAGES, parseTags } from '@/lib/characters/types'
import { toast } from 'sonner'
import { useConfirm } from '@/components/confirm'
import { FileDrop } from '@/components/file-drop'
import { MaskedImage } from '@/components/masked-image'
import { usePreview } from '@/components/image-preview'
import type { Connector } from '@/lib/connectors/types'
import { MAX_UPLOAD_BYTES, UPLOAD_MIME_TYPES } from '@/lib/generation/types'
import { blobToDataUrl, downscale, readDimensions } from '@/lib/image-client'
import {
  addAssetAsReference,
  completeCharacterUploads,
  deleteCharacterImage,
  describeCharacterImage,
  requestCharacterUploads,
  saveCharacter,
  setCharacterImageIncluded,
  setPrimaryCharacterImage,
  type CharacterFormState,
} from './actions'

/** 这个人物最近生成的图，可以挑一张收进参考照 */
export type RecentImage = { assetId: string; thumbUrl: string; createdAt: string }

export function CharacterEditor({
  character,
  visionConnectors,
  recentImages = [],
}: {
  character?: Character
  visionConnectors: Connector[]
  recentImages?: RecentImage[]
}) {
  const router = useRouter()
  const preview = usePreview()
  const confirm = useConfirm()
  const [state, setState] = useState<CharacterFormState>({})
  const [pending, startTransition] = useTransition()
  const [name, setName] = useState(character?.name ?? '')
  const [description, setDescription] = useState(character?.description ?? '')
  const [tags, setTags] = useState((character?.tags ?? []).join('，'))
  // 服务端数据变了（别处保存、刷新）而本地没改过时，跟着更新，不要拿旧值覆盖回去
  const [synced, setSynced] = useState({
    name: character?.name ?? '',
    description: character?.description ?? '',
    tags: (character?.tags ?? []).join('，'),
  })
  if (character) {
    const server = { name: character.name, description: character.description, tags: character.tags.join('，') }
    if (server.name !== synced.name || server.description !== synced.description || server.tags !== synced.tags) {
      if (name === synced.name) setName(server.name)
      if (description === synced.description) setDescription(server.description)
      if (parseTags(tags).join('，') === parseTags(synced.tags).join('，')) setTags(server.tags)
      setSynced(server)
    }
  }
  const [uploadProgress, setUploadProgress] = useState('')
  // 参考照只从 props 取：增删后 router.refresh() 会带来新数据，避免两份状态不一致
  const images: CharacterImage[] = character?.images ?? []
  const [uploading, setUploading] = useState(false)
  // 新建人物时先选好的参考照，创建后一起上传
  const [pendingFiles, setPendingFiles] = useState<File[]>([])
  const [uploadError, setUploadError] = useState('')
  const [describeConnectorId, setDescribeConnectorId] = useState(visionConnectors[0]?.id ?? '')
  const [describing, setDescribing] = useState('')

  const errors = state.fieldErrors ?? {}

  function save() {
    setState({})
    startTransition(async () => {
      const formData = new FormData()
      if (character) formData.set('id', character.id)
      formData.set('name', name)
      formData.set('description', description)
      formData.set('tags', tags)
      const result = await saveCharacter({}, formData)
      setState(result)
      if (result.error || result.fieldErrors) return

      if (character) {
        router.refresh()
        return
      }
      // 新建：人物先建好，再把选好的参考照传上去。上传失败也跳到人物页，那里可以重传
      if (result.id) {
        if (pendingFiles.length) {
          try {
            await uploadTo(result.id, pendingFiles)
          } catch (e) {
            toast.error('人物已创建，但参考照上传失败', {
              description: `${e instanceof Error ? e.message : String(e)}。到人物页重新上传即可`,
            })
          }
        }
        router.push(`/characters/${result.id}`)
      }
    })
  }

  /** 校验文件；不合格返回错误文案 */
  function checkFiles(files: File[]) {
    const bad = files.find(
      (f) => !(UPLOAD_MIME_TYPES as readonly string[]).includes(f.type) || f.size > MAX_UPLOAD_BYTES,
    )
    if (bad) return `「${bad.name}」不符合要求：只支持 PNG、JPEG、WebP，单张不超过 20MB`
    return ''
  }

  /**
   * 签名、直传 R2、登记到人物，一张一张来。
   * 以前多张并行上传会报「Failed to fetch」（单张没问题），改成串行，
   * 哪张失败就停在哪张，前面传好的已经登记，不会白传。失败时抛错，由调用方展示
   */
  async function uploadTo(characterId: string, files: File[]) {
    for (const [i, file] of files.entries()) {
      setUploadProgress(files.length > 1 ? `${i + 1}/${files.length}` : '')
      try {
        await uploadOne(characterId, file)
      } catch (e) {
        const reason = e instanceof Error ? e.message : String(e)
        throw new Error(
          files.length > 1
            ? `第 ${i + 1} 张「${file.name}」上传失败：${reason}${i > 0 ? `（前 ${i} 张已上传）` : ''}`
            : reason,
        )
      }
    }
    setUploadProgress('')
  }

  async function uploadOne(characterId: string, file: File) {
    const res = await requestCharacterUploads(characterId, [{ name: file.name, type: file.type, size: file.size }])
    const t = res.tickets?.[0]
    if (!t) throw new Error(res.error ?? '签发上传地址失败')
    let put: Response
    try {
      put = await fetch(t.url, { method: 'PUT', body: file, headers: { 'Content-Type': t.contentType } })
    } catch {
      throw new Error('上传被浏览器拦截，通常是 R2 的 CORS 没加当前域名')
    }
    if (!put.ok) throw new Error(`上传失败：HTTP ${put.status}`)
    // 缩略图失败不影响原图
    const hasThumb = await downscale(file, 480, 0.8)
      .then((thumb) => fetch(t.thumbUrl, { method: 'PUT', body: thumb, headers: { 'Content-Type': 'image/jpeg' } }))
      .then((r) => r.ok)
      .catch(() => false)
    await completeCharacterUploads(characterId, [
      { imageId: t.imageId, key: t.key, type: t.contentType, hasThumb, ...(await readDimensions(file)) },
    ])
  }

  function upload(fileList: FileList | File[]) {
    setUploadError('')
    const files = Array.from(fileList)
    if (!files.length) return
    const problem = checkFiles(files)
    if (problem) return setUploadError(problem)

    // 新建人物时先暂存在本地，点「创建人物」时一起传
    if (!character) {
      const room = MAX_REFERENCE_IMAGES - pendingFiles.length
      if (files.length > room) return setUploadError(`最多 ${MAX_REFERENCE_IMAGES} 张参考照`)
      setPendingFiles((list) => [...list, ...files])
      return
    }

    if (images.length + files.length > MAX_REFERENCE_IMAGES) {
      return setUploadError(`最多 ${MAX_REFERENCE_IMAGES} 张参考照，现在有 ${images.length} 张，这次最多再传 ${MAX_REFERENCE_IMAGES - images.length} 张`)
    }

    setUploading(true)
    startTransition(async () => {
      try {
        await uploadTo(character.id, files)
        // 签名地址要重新签发，刷新页面拿到
        router.refresh()
      } catch (e) {
        setUploadError(e instanceof Error ? e.message : String(e))
        // 前面传好的几张要刷出来
        router.refresh()
      } finally {
        setUploading(false)
        setUploadProgress('')
      }
    })
  }

  async function removeImage(id: string) {
    if (!(await confirm({ title: '删除这张参考照？', description: '删除后不能恢复。', destructive: true }))) return
    startTransition(async () => {
      try {
        await deleteCharacterImage(id)
      } finally {
        router.refresh()
      }
    })
  }

  /** 参考照的主图 / 发送开关，失败时弹提示 */
  function updateImage(task: () => Promise<void>) {
    startTransition(async () => {
      try {
        await task()
        router.refresh()
      } catch (e) {
        toast.error(e instanceof Error ? e.message : String(e))
      }
    })
  }

  function adopt(assetId: string) {
    setUploadError('')
    startTransition(async () => {
      try {
        await addAssetAsReference(character!.id, assetId)
        router.refresh()
      } catch (e) {
        setUploadError(e instanceof Error ? e.message : String(e))
      }
    })
  }

  async function describeFrom(image: CharacterImage) {
    if (!describeConnectorId) return
    setDescribing(image.id)
    setState({})
    try {
      // 参考照是私有桶，先取回字节再转 data URL 交给识图接口
      const blob = await fetch(image.url).then((r) => r.blob())
      const dataUrl = await blobToDataUrl(blob)
      const res = await describeCharacterImage(describeConnectorId, dataUrl)
      if (res.error) setState({ error: res.error })
      else if (res.text) setDescription(res.text)
    } catch (e) {
      setState({ error: `识图失败：${e instanceof Error ? e.message : String(e)}` })
    } finally {
      setDescribing('')
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="card flex flex-col gap-5 p-4 sm:p-6">
        <div>
          <label className="label" htmlFor="name">名称</label>
          <input
            id="name"
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="例如：小满"
            required
          />
          {errors.name?.[0] && <p className="field-error">{errors.name[0]}</p>}
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <label className="label mb-0" htmlFor="description">外貌描述（固定不变的部分）</label>
            {visionConnectors.length > 0 && (
              <span className="flex items-center gap-1.5 text-xs text-neutral-500">
                从参考照反推
                <select
                  className="rounded border border-neutral-200 bg-white px-1 py-0.5 text-xs"
                  value={describeConnectorId}
                  onChange={(e) => setDescribeConnectorId(e.target.value)}
                >
                  {visionConnectors.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </span>
            )}
          </div>
          <textarea
            id="description"
            rows={4}
            className="input leading-relaxed"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="成年女性，鹅蛋脸，齐肩黑色微卷发，浅褐色眼睛，冷白肤色，左眼下有泪痣"
          />
          <p className="hint">每次生成都会拼在提示词最前面，写得越具体，长相越稳</p>
          {errors.description?.[0] && <p className="field-error">{errors.description[0]}</p>}
        </div>

        <div>
          <label className="label" htmlFor="tags">标签（可选，中英文逗号、顿号或空格分隔）</label>
          <input
            id="tags"
            className="input"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="清纯，日系，少女感"
          />
          {parseTags(tags).length > 0 && (
            <p className="mt-1 flex flex-wrap gap-1">
              {parseTags(tags).map((t) => (
                <span key={t} className="rounded bg-neutral-100 px-1.5 text-xs text-neutral-600">{t}</span>
              ))}
              <span className="text-xs text-neutral-400">← 保存后的标签</span>
            </p>
          )}
        </div>

        {describeConnectorId === '' && visionConnectors.length === 0 && (
          <p className="rounded-md bg-neutral-50 p-3 text-xs text-neutral-500">
            没有可用的识图连接器。想自动生成外貌描述，先到「AI 连接器」里给一个连接器勾上「识图」。
          </p>
        )}

        {state.error && <p className="text-sm text-red-600">{state.error}</p>}

        <div className="flex items-center gap-3 border-t border-neutral-200 pt-5">
          <button type="button" className="btn-primary" disabled={pending || !name.trim()} onClick={save}>
            {pending
              ? character ? '保存中…' : pendingFiles.length ? '创建并上传中…' : '创建中…'
              : character ? '保存修改' : pendingFiles.length ? `创建人物（带 ${pendingFiles.length} 张参考照）` : '创建人物'}
          </button>
          {character && (
            <Link href={`/generate?character=${character.id}`} className="btn">
              用这个人物生图
            </Link>
          )}
          {character && (
            <Link href={`/series/new?character=${character.id}`} className="btn">
              拍一组套图
            </Link>
          )}
        </div>
      </div>

      {character && (
        <div className="card p-4 sm:p-6">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-medium">参考照</h2>
              <p className="mt-0.5 text-xs text-neutral-500">
                最多 {MAX_REFERENCE_IMAGES} 张，建议包含正脸和半身。
                {images.length > 0 && (
                  <>
                    生成时发 {images.filter((x) => x.included).length} 张给模型
                    {images.some((x) => x.isPrimary) ? '，「主图」排第一个' : '，可以把最清楚的正脸设为「主图」'}
                  </>
                )}
              </p>
            </div>
            <span className="text-xs text-neutral-400">{images.length} / {MAX_REFERENCE_IMAGES}</span>
          </div>

          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 sm:gap-3 lg:grid-cols-6">
            {images.map((img, i) => (
              <div key={img.id} className="group relative">
                <button
                  type="button"
                  className="block w-full cursor-zoom-in"
                  onClick={() => preview(images.map((x) => ({ url: x.url, caption: x.note || undefined })), i)}
                >
                  <MaskedImage
                    src={img.thumbUrl}
                    className={`aspect-[3/4] w-full rounded-md ${img.isPrimary ? 'ring-2 ring-blue-600 ring-offset-1' : ''}`}
                    imgClassName={img.included ? undefined : 'opacity-40 grayscale'}
                  />
                </button>
                {(img.isPrimary || !img.included) && (
                  <span
                    className={`absolute top-1 left-1 rounded px-1.5 text-xs text-white ${img.isPrimary ? 'bg-blue-600' : 'bg-neutral-500'}`}
                  >
                    {img.isPrimary ? '主图' : '不发送'}
                  </span>
                )}
                <div className="mt-1 flex justify-between gap-1 text-xs">
                  {img.isPrimary ? (
                    <span className="text-blue-600">主参考照</span>
                  ) : (
                    <button
                      type="button"
                      className="text-neutral-500 hover:text-neutral-900 disabled:opacity-50"
                      disabled={pending}
                      onClick={() => updateImage(() => setPrimaryCharacterImage(img.id))}
                    >
                      设为主图
                    </button>
                  )}
                  <button
                    type="button"
                    className="text-neutral-500 hover:text-neutral-900 disabled:opacity-50"
                    disabled={pending}
                    title={img.included ? '生成时不发这张，比如带雀斑或角度不对的旧图' : '生成时重新发这张'}
                    onClick={() => updateImage(() => setCharacterImageIncluded(img.id, !img.included))}
                  >
                    {img.included ? '停用' : '启用'}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => removeImage(img.id)}
                  className="absolute top-1 right-1 rounded bg-black/60 px-1.5 text-xs text-white md:opacity-0 md:group-hover:opacity-100"
                  title="删除"
                >
                  ×
                </button>
                {visionConnectors.length > 0 && (
                  <button
                    type="button"
                    onClick={() => describeFrom(img)}
                    disabled={describing !== ''}
                    className="absolute inset-x-1 bottom-7 rounded bg-black/60 py-0.5 text-xs text-white md:opacity-0 md:group-hover:opacity-100"
                  >
                    {describing === img.id ? '读取中…' : '反推外貌'}
                  </button>
                )}
              </div>
            ))}

            {images.length < MAX_REFERENCE_IMAGES && (
              <FileDrop
                multiple
                disabled={uploading}
                onFiles={upload}
                className="flex aspect-[3/4] flex-col items-center justify-center text-xs"
              >
                {uploading ? `上传中${uploadProgress ? ` ${uploadProgress}` : ''}…` : '＋ 上传'}
              </FileDrop>
            )}
          </div>
          {uploadError && <p className="mt-2 text-sm text-red-600">{uploadError}</p>}

          {recentImages.length > 0 && (
            <div className="mt-6 border-t border-neutral-200 pt-4">
              <h3 className="text-sm font-medium">从最近生成里挑</h3>
              <p className="mt-0.5 mb-3 text-xs text-neutral-500">满意的图直接收进参考照，下次生成会更像</p>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {recentImages.map((img) => (
                  <div key={img.assetId} className="relative shrink-0">
                    <MaskedImage src={img.thumbUrl} className="h-28 w-21 rounded-md" />
                    <button
                      type="button"
                      onClick={() => adopt(img.assetId)}
                      disabled={pending || images.length >= MAX_REFERENCE_IMAGES}
                      className="absolute inset-x-1 bottom-1 rounded bg-black/60 py-0.5 text-xs text-white hover:bg-black/80 disabled:opacity-50"
                    >
                      设为参考
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {!character && (
        <PendingImages
          files={pendingFiles}
          onFiles={upload}
          onRemove={(i) => setPendingFiles((list) => list.filter((_, j) => j !== i))}
          error={uploadError}
        />
      )}
    </div>
  )
}

/** 新建人物时暂存的参考照预览，还没上传 */
function PendingImages({
  files,
  onFiles,
  onRemove,
  error,
}: {
  files: File[]
  onFiles: (files: File[]) => void
  onRemove: (i: number) => void
  error: string
}) {
  const [previews, setPreviews] = useState<{ file: File; url: string }[]>([])

  // 文件变了就重建预览地址，并释放旧的
  if (previews.length !== files.length || previews.some((p, i) => p.file !== files[i])) {
    for (const p of previews) URL.revokeObjectURL(p.url)
    setPreviews(files.map((file) => ({ file, url: URL.createObjectURL(file) })))
  }

  return (
    <div className="card p-4 sm:p-6">
      <div className="mb-3">
        <h2 className="text-sm font-medium">参考照（可选）</h2>
        <p className="mt-0.5 text-xs text-neutral-500">
          最多 {MAX_REFERENCE_IMAGES} 张，点「创建人物」时一起上传。没有的话也可以先创建，之后用生成的图当定妆照
        </p>
      </div>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 sm:gap-3 lg:grid-cols-6">
        {previews.map((p, i) => (
          <div key={p.url} className="group relative">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.url} alt="" className="aspect-[3/4] w-full rounded-md object-cover" />
            <button
              type="button"
              onClick={() => onRemove(i)}
              className="absolute top-1 right-1 rounded bg-black/60 px-1.5 text-xs text-white md:opacity-0 md:group-hover:opacity-100"
              title="移除"
            >
              ×
            </button>
          </div>
        ))}
        {files.length < MAX_REFERENCE_IMAGES && (
          <FileDrop
            multiple
            onFiles={onFiles}
            className="flex aspect-[3/4] flex-col items-center justify-center text-xs"
          >
            ＋ 选图片
          </FileDrop>
        )}
      </div>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
    </div>
  )
}
