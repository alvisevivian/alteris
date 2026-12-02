import { useEffect, useRef, useState } from 'react'

export function Waveform({ url }: { url: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [unavailable, setUnavailable] = useState(false)
  useEffect(() => {
    let active = true
    const context = new AudioContext()
    void fetch(url).then(response => response.arrayBuffer()).then(data => context.decodeAudioData(data)).then(audio => {
      if (!active || !canvas.current) return
      const node = canvas.current
      const painter = node.getContext('2d')
      if (!painter) return
      const channel = audio.getChannelData(0)
      const width = node.width, height = node.height
      painter.clearRect(0, 0, width, height)
      painter.strokeStyle = '#438ef7'
      painter.beginPath()
      for (let x = 0; x < width; x++) {
        const start = Math.floor(x * channel.length / width)
        const end = Math.floor((x + 1) * channel.length / width)
        let low = 0, high = 0
        for (let i = start; i < end; i++) {
          low = Math.min(low, channel[i])
          high = Math.max(high, channel[i])
        }
        painter.moveTo(x + .5, height * (1 - high) / 2)
        painter.lineTo(x + .5, height * (1 - low) / 2)
      }
      painter.stroke()
    }).catch(() => { if (active) setUnavailable(true) })
      .finally(() => void context.close().catch(() => {}))
    return () => { active = false }
  }, [url])
  return unavailable ? <small>Waveform unavailable.</small> :
    <canvas ref={canvas} width={600} height={72} role="img" aria-label="Audio waveform" style={{ width: '100%', height: 72 }}/>
}
