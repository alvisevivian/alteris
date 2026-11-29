export type Health = {status:string;llm:{ready:boolean;required_model:string;error?:string};animation_bridge:{ready:boolean;error?:string}};
const API=import.meta.env.VITE_API_URL ?? 'http://127.0.0.1:8000/api/v1';
export async function health():Promise<Health>{const r=await fetch(`${API}/health`);if(!r.ok)throw new Error(`API health failed (${r.status})`);return r.json()}
export function conversationSocket(){return new WebSocket(`${API.replace(/^http/,'ws')}/ws/conversation`)}
