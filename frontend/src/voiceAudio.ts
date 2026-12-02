type PcmWave = { bytes: ArrayBuffer; rate: number }

function readPcmWave(file: ArrayBuffer): PcmWave {
  const view = new DataView(file)
  if (file.byteLength < 44 || view.getUint32(0) !== 0x52494646 || view.getUint32(8) !== 0x57415645) {
    throw new Error('The server did not return a WAV file.')
  }
  let rate = 0
  let bytes: ArrayBuffer | undefined
  for (let offset = 12; offset + 8 <= file.byteLength;) {
    const chunk = view.getUint32(offset)
    const length = view.getUint32(offset + 4, true)
    const start = offset + 8
    if (start + length > file.byteLength) throw new Error('A downloaded WAV segment is incomplete.')
    if (chunk === 0x666d7420 && length >= 16) {
      if (view.getUint16(start, true) !== 1 || view.getUint16(start + 2, true) !== 1 || view.getUint16(start + 14, true) !== 16) {
        throw new Error('The rendered audio format could not be joined.')
      }
      rate = view.getUint32(start + 4, true)
    } else if (chunk === 0x64617461) bytes = file.slice(start, start + length)
    offset = start + length + (length % 2)
  }
  if (!rate || !bytes?.byteLength || bytes.byteLength % 2) throw new Error('A rendered segment did not contain audio.')
  return { bytes, rate }
}

export async function waveDuration(blob: Blob) {
  const { bytes, rate } = readPcmWave(await blob.arrayBuffer())
  return bytes.byteLength / (2 * rate)
}

export async function joinWav(parts: Blob[]) {
  if (parts.length === 1) return parts[0]
  if (!parts.length) throw new Error('No audio was rendered.')
  const segments = await Promise.all(parts.map(async part => readPcmWave(await part.arrayBuffer())))
  const rate = segments[0].rate
  if (segments.some(part => part.rate !== rate)) throw new Error('The server returned different audio sample rates.')
  const pause = new ArrayBuffer(Math.round(rate * .10) * 2)
  const total = segments.reduce((sum, part) => sum + part.bytes.byteLength, (segments.length - 1) * pause.byteLength)
  const header = new DataView(new ArrayBuffer(44))
  header.setUint32(0, 0x52494646); header.setUint32(4, total + 36, true); header.setUint32(8, 0x57415645)
  header.setUint32(12, 0x666d7420); header.setUint32(16, 16, true)
  header.setUint16(20, 1, true); header.setUint16(22, 1, true)
  header.setUint32(24, rate, true); header.setUint32(28, rate * 2, true)
  header.setUint16(32, 2, true); header.setUint16(34, 16, true)
  header.setUint32(36, 0x64617461); header.setUint32(40, total, true)
  return new Blob([header.buffer, ...segments.flatMap((part, index) => index ? [pause, part.bytes] : [part.bytes])], { type: 'audio/wav' })
}

export function takeSpeechPart(text: string, final = false) {
  const sentence = text.search(/[.!?…。！？](?=\s|[^\x00-\x7f])|\n/)
  let end = sentence >= 0 ? sentence + 1 : 0
  if ((!end || end > 360) && text.length > 360) {
    const at = text.lastIndexOf(' ', 360)
    end = at > 240 ? at : 360
    if (/[\uD800-\uDBFF]/.test(text[end - 1])) end--
  }
  if (!end && final) end = text.length
  if (!end) return undefined
  return { part: text.slice(0, end).trim(), rest: text.slice(end).trimStart() }
}

export function splitSpeech(text: string) {
  const parts: string[] = []
  let rest = text.trim()
  while (rest) {
    const result = takeSpeechPart(rest, true)
    if (!result) break
    if (result.part) parts.push(result.part)
    rest = result.rest
  }
  const packed: string[] = []
  for (const part of parts) {
    const last = packed.at(-1)
    if (last && last.length + part.length + 1 <= 360) packed[packed.length - 1] = last + ' ' + part
    else packed.push(part)
  }
  return packed
}

export function prepareSpokenText(text: string) {
  return text.replace(/\p{Extended_Pictographic}/gu, ' ').replace(/[️‍]/g, '').replace(/[*_#`]/g, '').replace(/\s+/g, ' ').trim()
}
