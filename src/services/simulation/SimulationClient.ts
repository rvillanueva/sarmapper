import type { SimulationOutput, SimulationRequest } from './simulate';
import type { WorkerResponse, WorkerRunMessage } from './simulation.worker';

export type ProgressHandler = (fraction: number, message: string) => void;

/**
 * Runs simulations in a dedicated Web Worker so the map stays responsive.
 * Starting a new run cancels the one in progress.
 */
export default class SimulationClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending: { id: number; reject: (err: Error) => void } | null = null;

  constructor(private accessToken: string) {}

  private getWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('./simulation.worker.ts', import.meta.url), { type: 'module' });
    }
    return this.worker;
  }

  run(request: SimulationRequest, onProgress?: ProgressHandler): Promise<SimulationOutput> {
    this.cancel();
    const worker = this.getWorker();
    const id = this.nextId++;
    return new Promise<SimulationOutput>((resolve, reject) => {
      this.pending = { id, reject };
      const onMessage = (event: MessageEvent<WorkerResponse>) => {
        const data = event.data;
        if (data.id !== id) return;
        if (data.type === 'progress') {
          onProgress?.(data.fraction, data.message);
          return;
        }
        worker.removeEventListener('message', onMessage);
        worker.removeEventListener('error', onError);
        this.pending = null;
        if (data.type === 'result') resolve(data.output);
        else reject(new Error(data.error));
      };
      const onError = (event: ErrorEvent) => {
        worker.removeEventListener('message', onMessage);
        worker.removeEventListener('error', onError);
        this.pending = null;
        reject(new Error(event.message || 'Simulation worker failed'));
      };
      worker.addEventListener('message', onMessage);
      worker.addEventListener('error', onError);
      const message: WorkerRunMessage = { type: 'run', id, accessToken: this.accessToken, request };
      worker.postMessage(message);
    });
  }

  /** Abort the current run. The worker is recycled, but its tile cache is lost. */
  cancel() {
    if (!this.pending) return;
    this.pending.reject(new Error('cancelled'));
    this.pending = null;
    this.worker?.terminate();
    this.worker = null;
  }

  dispose() {
    this.cancel();
    this.worker?.terminate();
    this.worker = null;
  }
}
