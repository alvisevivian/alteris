import { useEffect, useState } from 'react'
import { assetURL, request } from './services/api'

type Mesh = { points: number[][]; triangles: number[][]; width: number; height: number; texture: string; latency_ms: number }

export function FaceInspector({ profile, version }: { profile: string; version: string }) {
  const [mesh, setMesh] = useState<Mesh>()
  const [error, setError] = useState('')
  const [texture, setTexture] = useState(true)
  const [wire, setWire] = useState(true)
  const [landmarks, setLandmarks] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState([0, 0])
  useEffect(() => {
    const controller = new AbortController()
    setMesh(undefined); setError(''); setPan([0, 0]); setZoom(1)
    void request<Mesh>('/profiles/' + profile + '/avatar', 'GET', undefined, controller.signal)
      .then(setMesh).catch(e => { if (!controller.signal.aborted) setError(e.message) })
    return () => controller.abort()
  }, [profile, version])
  if (!mesh) return <p role="status">{error || 'Reading mesh…'}</p>
  const point = (i: number) => [mesh.points[i][0] * mesh.width, mesh.points[i][1] * mesh.height].join(',')
  const source = assetURL(profile, mesh.texture)
  return <section className="field-stack">
    <h3>Reference and mesh inspection</h3>
    <div className="face-comparison">
      <img src={source} alt="Original selected reference"/>
      <svg viewBox={`0 0 ${mesh.width} ${mesh.height}`} aria-label="Reconstructed mesh inspector"
        onPointerDown={event => event.currentTarget.setPointerCapture(event.pointerId)}
        onPointerMove={event => {
          const svg = event.currentTarget
          if (!svg.hasPointerCapture(event.pointerId)) return
          const scale = svg.getScreenCTM()?.a || 1
          setPan(([x, y]) => [x + event.movementX / scale, y + event.movementY / scale])
        }}>
        <g transform={`translate(${mesh.width / 2 + pan[0]} ${mesh.height / 2 + pan[1]}) scale(${zoom}) translate(${-mesh.width / 2} ${-mesh.height / 2})`}>
          {texture && <image href={source} width={mesh.width} height={mesh.height}/>}
          {wire && <path d={mesh.triangles.map(tri => 'M' + tri.map(point).join('L') + 'Z').join(' ')}
            fill="none" stroke="#1fe0cf" strokeWidth={mesh.width / 1200}/>}
          {landmarks && mesh.points.slice(0, 478).map(([x,y], i) => <circle key={i} cx={x * mesh.width} cy={y * mesh.height} r={mesh.width / 400} fill="#ffb331"/>)}
        </g>
      </svg>
    </div>
    <div className="actions">
      {([[texture, setTexture, 'Texture'], [wire, setWire, 'Wireframe'], [landmarks, setLandmarks, 'Landmarks']] as const).map(([value, set, label]) =>
        <label key={label} className="check"><input type="checkbox" checked={value} onChange={event => set(event.target.checked)}/>{label}</label>)}
      <label>Zoom <input type="range" min=".5" max="4" step=".1" value={zoom} onChange={event => setZoom(+event.target.value)}/></label>
      <button className="secondary" onClick={() => { setPan([0, 0]); setZoom(1) }}>Reset view</button>
    </div>
    <small>{mesh.triangles.length} triangles · {mesh.latency_ms} ms reconstruction · Drag to pan</small>
  </section>
}
