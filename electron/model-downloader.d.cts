import type { EventEmitter } from 'node:events';

type ModelId = 'tiny' | 'base' | 'small' | 'medium';
type Child = EventEmitter & { stdout: EventEmitter; stderr: EventEmitter; kill: any };
export function createModelDownloader(options: {
  spawn: (...args: any[]) => Child;
  jobs: Map<string, Child>;
  script: string;
  python: string;
  modelDir: string;
}): {
  download(input: { sender: { send(channel: string, payload: unknown): void }; args: { id: string; model: string } }): Promise<{ downloaded: boolean; model: string; alreadyPresent: boolean }>;
};
