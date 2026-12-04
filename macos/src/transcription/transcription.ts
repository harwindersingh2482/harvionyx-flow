export const MODELS=['tiny','base','small','medium'] as const;
export function normalizeTranscript(text:string){return text.split(/\n\s*\n/).map(p=>p.replace(/\s+/g,' ').trim()).filter(Boolean).join('\n\n')}
export function selectTranscript(previous:string,next?:string|null){return typeof next==='string'?next:previous}
export function validateModelName(name:string){if(!MODELS.includes(name as typeof MODELS[number]))throw new Error('Unsupported Whisper model');return name}
