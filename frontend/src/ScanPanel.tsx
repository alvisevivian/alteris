import { useEffect, useState } from 'react'
import { request, type Media } from './services/api'

type EditorImport = { state: string; started: number; ended?: number; meshes?: string[]; error?: string; log?: string }
type Fit = { state: string; mesh?: string; albedo?: string; matched_vertices?: number; eligible_vertices?: number; error?: string; log?: string }
type Job = { fit?: Fit | null; unreal?: EditorImport | null; id: string; stage: string; views: number; started: number; ended?: number; log?: string; error?: string; meshes?: string[] }
type ScanState = { installed: boolean; editor_installed: boolean; rig_fit_configured: boolean; jobs: Job[] }

export function ScanPanel({ profile, media }: { profile: string; media: Media[] }) {
  const [selected, setSelected] = useState<string[]>([])
  const [state, setState] = useState<ScanState>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const base = '/profiles/' + profile + '/scans'
  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    const update = async () => {
      try {
        const result = await request<ScanState>(base, 'GET', undefined, controller.signal)
        if (!controller.signal.aborted) {
          setState(result)
          if (result.jobs.some(job => !job.ended || job.unreal?.state === "Importing" || job.fit?.state === "Fitting")) timer = setTimeout(update, 1500)
        }
      } catch (issue) { if (!controller.signal.aborted) setError(String(issue)) }
    }
    void update()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [base, revision])
  async function submit(cancel?: string) {
    setBusy(true); setError('')
    try {
      await request(cancel ? base + '/' + cancel + '/cancel' : base, 'POST', cancel ? undefined : { media: selected })
      setRevision(n => n + 1)
    } catch (issue) { setError(String(issue)) }
    finally { setBusy(false) }
  }
  async function importMesh(id: string, cancel = false, rigged = false) {
    setBusy(true); setError('')
    try {
      await request(base + '/' + id + '/unreal-import' + (cancel ? '/cancel' : rigged ? '?rigged=true' : ''), 'POST')
      setRevision(n => n + 1)
    } catch (issue) { setError(String(issue)) }
    finally { setBusy(false) }
  }
  async function fitRig(id: string, cancel = false) {
    setBusy(true); setError('')
    try {
      await request(base + '/' + id + '/rig-fit' + (cancel ? '/cancel' : ''), 'POST')
      setRevision(n => n + 1)
    } catch (issue) { setError(String(issue)) }
    finally { setBusy(false) }
  }
  return <section className="field-stack">
    <h3>Multiview scan for Unreal</h3>
    {state && (state.installed ? <>
      <p>Choose overlapping views of the same neutral face. Meshroom writes a textured scan for the MetaHuman Identity step.</p>
      {media.filter(item => item.stage === 'ready' && item.details.frames?.length).map(item =>
        <label key={item.id} className="check"><input type="checkbox" checked={selected.includes(item.id)} onChange={event =>
          setSelected(ids => event.target.checked ? [...ids, item.id] : ids.filter(id => id !== item.id))}/>{item.filename}</label>)}
      <button className="secondary" disabled={busy || !selected.length || state.jobs.some(job => !job.ended)} onClick={() => void submit()}>Reconstruct selected views</button>
    </> : <small>Install Meshroom 2025.1.0 and set ALTERIS_MESHROOM_BATCH to its batch executable before starting Alteris.</small>)}
    {error && <p role="alert">{error}</p>}
    {state?.jobs.map(job => <div key={job.id} className="field-stack">
      <strong>{job.stage} · {job.views} views · {Math.max(0, Math.round((job.ended ?? Date.now() / 1000) - job.started))} s</strong>
      {job.error && <p>{job.error}</p>}
      {job.meshes?.map(mesh => <code key={mesh}>{mesh}</code>)}
      {job.stage === 'Completed' && <section className="field-stack">
        {state.rig_fit_configured && <section className="field-stack">
          <h4>Offline rig fitting</h4>
          <button className="secondary" disabled={busy || job.unreal?.state === 'Importing'}
            onClick={() => void fitRig(job.id, job.fit?.state === 'Fitting')}>{job.fit?.state === 'Fitting' ? 'Cancel offline fit' : 'Fit authorized local template'}</button>
          {job.fit && <p role="status">{job.fit.state}{job.fit.error && ' · ' + job.fit.error}</p>}
          {job.fit?.mesh && <p>{job.fit.matched_vertices} / {job.fit.eligible_vertices} face vertices matched. <code>{job.fit.mesh}</code></p>}
          {job.fit?.state === 'Rig exported' && state.editor_installed && <button className="secondary" disabled={busy || job.unreal?.state === 'Importing'} onClick={() => void importMesh(job.id, false, true)}>Import rigged character into Unreal</button>}
          {job.fit?.log && <details><summary>Blender fit log</summary><pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{job.fit.log}</pre></details>}
        </section>}
        {job.unreal?.state === 'Importing' ? <button className="secondary" disabled={busy} onClick={() => void importMesh(job.id, true)}>Cancel Unreal import</button> :
          state.editor_installed && job.unreal?.state !== 'Imported' && <button className="secondary" disabled={busy} onClick={() => void importMesh(job.id)}>Import mesh into Unreal project</button>}
        {!state.editor_installed && <small>Unreal Editor 5.6 is required to import this scan.</small>}
        {job.unreal && <p role="status">{job.unreal.state}{job.unreal.error && ' · ' + job.unreal.error}</p>}
        {job.unreal?.meshes?.map(mesh => <code key={mesh}>{mesh}</code>)}
        {job.unreal?.state === 'Imported' && <p>Create a MetaHuman Identity from the imported mesh in Unreal Editor, solve it, and conform or assemble the character. <a href="https://github.com/alvisevivian/alteris/blob/main/docs/UNREAL_SETUP.md" target="_blank" rel="noreferrer">Open the stage preparation guide</a></p>}
        {job.unreal?.log && <details><summary>Unreal import log</summary><pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{job.unreal.log}</pre></details>}
      </section>}
      {job.log && <details><summary>Processing log</summary><pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{job.log}</pre></details>}
      {!job.ended && <button className="secondary" disabled={busy} onClick={() => void submit(job.id)}>Cancel scan</button>}
    </div>)}
  </section>
}
