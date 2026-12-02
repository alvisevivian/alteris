import { useEffect, useMemo, useState } from 'react'
import { assetURL, request } from './services/api'

type Mesh = { points: number[][]; triangles: number[][]; width: number; height: number; texture: string; latency_ms: number }

export function FaceInspector({ profile, version }: { profile: string; version: string }) {
  const [mesh, setMesh] = useState<Mesh>()
  const [error, setError] = useState('')
  const [texture, setTexture] = useState(true)
  const [wire, setWire] = useState(true)
  const [landmarks, setLandmarks] = useState(false)
  const [yaw, setYaw] = useState(0)
  const [pitch, setPitch] = useState(0)
  const [surface, setSurface] = useState(false)
  const [light, setLight] = useState(45)
  const [orbit, setOrbit] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState([0, 0])
  useEffect(() => {
    const controller = new AbortController()
    setMesh(undefined); setError(''); setPan([0, 0]); setZoom(1)
    void request<Mesh>('/profiles/' + profile + '/avatar', 'GET', undefined, controller.signal)
      .then(setMesh).catch(e => { if (!controller.signal.aborted) setError(e.message) })
    return () => controller.abort()
  }, [profile, version])
  const geometry = useMemo(() => {
    if (!mesh) return
    const a = yaw * Math.PI / 180, b = pitch * Math.PI / 180
    const [cx, cy, cz] = mesh.points[1]
    const points = mesh.points.map(([u, v, depth]) => {
      const x = (u - cx) * mesh.width, y = (v - cy) * mesh.height, z = (depth - cz) * mesh.width
      const rx = x * Math.cos(a) + z * Math.sin(a), rz = z * Math.cos(a) - x * Math.sin(a)
      return [rx + cx * mesh.width, y * Math.cos(b) - rz * Math.sin(b) + cy * mesh.height, y * Math.sin(b) + rz * Math.cos(b)]
    })
    const triangles = mesh.triangles.filter(tri => (!yaw && !pitch && !surface) || tri.every(i => i < 478))
    const angle = light * Math.PI / 180
    const faces = triangles.map(tri => {
      const [v0, v1, v2] = tri.map(i => points[i])
      const u = v1.map((v, i) => v - v0[i]), v = v2.map((n, i) => n - v0[i])
      const nx = u[1]*v[2]-u[2]*v[1], ny = u[2]*v[0]-u[0]*v[2], nz = u[0]*v[1]-u[1]*v[0]
      const diffuse = Math.abs(nx*Math.sin(angle) - nz*Math.cos(angle)) / (Math.hypot(nx,ny,nz) || 1)
      return { path: tri.map(i => points[i].slice(0, 2).join(',')).join(' '),
        depth: v0[2]+v1[2]+v2[2], tone: Math.round(45+150*diffuse) }
    }).sort((a,b) => b.depth - a.depth)
    return { points, faces }
  }, [mesh, yaw, pitch, light, surface])
  if (!mesh || !geometry) return <p role="status">{error || 'Reading mesh…'}</p>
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
          if (orbit) {
            setYaw(value => Math.max(-180, Math.min(180, value + event.movementX)))
            setPitch(value => Math.max(-85, Math.min(85, value + event.movementY)))
            return
          }
          const scale = svg.getScreenCTM()?.a || 1
          setPan(([x, y]) => [x + event.movementX / scale, y + event.movementY / scale])
        }}>
        <g transform={`translate(${mesh.width / 2 + pan[0]} ${mesh.height / 2 + pan[1]}) scale(${zoom}) translate(${-mesh.width / 2} ${-mesh.height / 2})`}>
          {texture && !yaw && !pitch && !surface && <image href={source} width={mesh.width} height={mesh.height}/>}
          {surface && geometry.faces.map((face, i) => <polygon key={i} points={face.path} fill={`rgb(${face.tone},${face.tone},${face.tone})`}/>)}
          {wire && <path d={geometry.faces.map(face => 'M' + face.path + 'Z').join(' ')}
            fill="none" stroke="#1fe0cf" strokeWidth={mesh.width / 1200}/>}
          {landmarks && geometry.points.slice(0, 478).map(([x,y], i) => <circle key={i} cx={x} cy={y} r={mesh.width / 400} fill="#ffb331"/>)}
        </g>
      </svg>
    </div>
    <div className="actions">
      {([[texture, setTexture, 'Texture'], [wire, setWire, 'Wireframe'], [surface, setSurface, 'Surface'], [landmarks, setLandmarks, 'Landmarks']] as const).map(([value, set, label]) =>
        <label key={label} className="check"><input type="checkbox" checked={value} disabled={label === 'Texture' && Boolean(yaw || pitch || surface)} onChange={event => set(event.target.checked)}/>{label}</label>)}
      <label>Drag mode <select value={orbit ? 'orbit' : 'pan'} onChange={e => setOrbit(e.target.value === 'orbit')}><option value="pan">Pan</option><option value="orbit">Orbit</option></select></label>
      {([['Front',0],['Three-quarter',45],['Side',90]] as const).map(([name, angle]) => <button key={name} className="secondary" onClick={() => {setYaw(angle); setPitch(0); if (angle) setSurface(true)}}>{name}</button>)}
      {surface && <label>Light angle <input type="range" min="-90" max="90" value={light} onChange={e => setLight(+e.target.value)}/></label>}
      <label>Zoom <input type="range" min=".5" max="4" step=".1" value={zoom} onChange={event => setZoom(+event.target.value)}/></label>
      <button className="secondary" onClick={() => { setPan([0, 0]); setZoom(1); setYaw(0); setPitch(0); setSurface(false) }}>Reset view</button>
    </div>
    <small>{mesh.triangles.length} triangles · {mesh.latency_ms} ms reconstruction · Relative landmark depth</small>
  </section>
}
