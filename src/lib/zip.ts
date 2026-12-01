/**
 * 流式 ZIP 打包（仅存储，不压缩）。
 * PNG / JPEG / MP4 本身已经压缩过，再压一遍没意义，所以省掉 deflate 依赖。
 *
 * 边读边写：每个文件的 CRC 和大小写在文件后面的「数据描述符」里（通用标志第 3 位），
 * 不用先把文件读进内存算 CRC，几百 MB 的视频也只占一小块缓冲。
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[i] = c >>> 0
  }
  return table
})()

/** 增量 CRC32：传入上一段的结果继续算，初始值 0 */
function crc32Update(crc: number, data: Uint8Array) {
  let c = crc ^ 0xffffffff
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

export type ZipStreamEntry = {
  name: string
  /** 用到时才打开，避免一开始就同时连几十个对象 */
  open: () => Promise<ReadableStream<Uint8Array>>
}

// 没开 ZIP64，单个文件和整个包都不能超过 4GB
const MAX_ZIP32 = 0xffffffff

const UTF8_NAME = 0x0800
const HAS_DESCRIPTOR = 0x0008

/** 生成 ZIP 的字节流。条目按顺序串行读取，一次只打开一个文件 */
export function zipStream(entries: ZipStreamEntry[], now = new Date()): ReadableStream<Uint8Array> {
  const enc = new TextEncoder()
  // DOS 时间：1980 年起算，秒只有 2 秒精度
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()
  const flags = UTF8_NAME | HAS_DESCRIPTOR

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const central: Uint8Array[] = []
      let offset = 0

      const push = (chunk: Uint8Array) => {
        controller.enqueue(chunk)
        offset += chunk.length
      }

      try {
        for (const entry of entries) {
          const name = enc.encode(entry.name)
          const headerOffset = offset

          // 本地文件头：CRC 和大小先写 0，真实值在数据后面的描述符里
          const local = new Uint8Array(30 + name.length)
          const lv = new DataView(local.buffer)
          lv.setUint32(0, 0x04034b50, true)
          lv.setUint16(4, 20, true) // 解压所需版本
          lv.setUint16(6, flags, true)
          lv.setUint16(8, 0, true) // 存储，不压缩
          lv.setUint16(10, time, true)
          lv.setUint16(12, date, true)
          lv.setUint16(26, name.length, true)
          local.set(name, 30)
          push(local)

          let crc = 0
          let size = 0
          const reader = (await entry.open()).getReader()
          for (;;) {
            const { done, value } = await reader.read()
            if (done) break
            crc = crc32Update(crc, value)
            size += value.length
            if (size > MAX_ZIP32) throw new Error(`「${entry.name}」超过 4GB，没法打进普通 ZIP`)
            push(value)
          }

          const descriptor = new Uint8Array(16)
          const dv = new DataView(descriptor.buffer)
          dv.setUint32(0, 0x08074b50, true)
          dv.setUint32(4, crc, true)
          dv.setUint32(8, size, true)
          dv.setUint32(12, size, true)
          push(descriptor)

          const cd = new Uint8Array(46 + name.length)
          const cv = new DataView(cd.buffer)
          cv.setUint32(0, 0x02014b50, true)
          cv.setUint16(4, 20, true)
          cv.setUint16(6, 20, true)
          cv.setUint16(8, flags, true)
          cv.setUint16(10, 0, true)
          cv.setUint16(12, time, true)
          cv.setUint16(14, date, true)
          cv.setUint32(16, crc, true)
          cv.setUint32(20, size, true)
          cv.setUint32(24, size, true)
          cv.setUint16(28, name.length, true)
          cv.setUint32(42, headerOffset, true)
          cd.set(name, 46)
          central.push(cd)

          if (offset > MAX_ZIP32) throw new Error('打包总大小超过 4GB，分开下载吧')
        }

        const centralStart = offset
        for (const cd of central) push(cd)
        const centralSize = offset - centralStart

        const end = new Uint8Array(22)
        const ev = new DataView(end.buffer)
        ev.setUint32(0, 0x06054b50, true)
        ev.setUint16(8, central.length, true)
        ev.setUint16(10, central.length, true)
        ev.setUint32(12, centralSize, true)
        ev.setUint32(16, centralStart, true)
        push(end)
        controller.close()
      } catch (e) {
        // 已经开始传输了，没法再改状态码；让下载中断，浏览器会显示失败而不是存下一个坏包
        controller.error(e)
      }
    },
  })
}

/** 文件名去掉 Windows / macOS 不允许的字符 */
export function safeFileName(name: string, fallback = '未命名') {
  const cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim()
  return cleaned || fallback
}
