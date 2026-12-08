import MapboxTerrainProvider from './MapboxTerrainProvider';
import { requiredRadius, simulateOnTerrain, type SimulationRequest } from './simulate';

export interface WorkerRunMessage {
  type: 'run';
  id: number;
  accessToken: string;
  request: SimulationRequest;
}

export type WorkerResponse =
  | { type: 'progress'; id: number; fraction: number; message: string }
  | { type: 'result'; id: number; output: import('./simulate').SimulationOutput }
  | { type: 'error'; id: number; error: string };

// The project compiles against the DOM lib; describe just what we use of the
// dedicated worker scope instead of pulling in the conflicting webworker lib.
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<WorkerRunMessage>) => void) | null;
  postMessage(data: WorkerResponse, transfer: Transferable[]): void;
};

// Kept across runs so repeated simulations in the same area reuse tiles.
let provider: MapboxTerrainProvider | null = null;
let providerToken = '';

scope.onmessage = async (event: MessageEvent<WorkerRunMessage>) => {
  const msg = event.data;
  if (msg.type !== 'run') return;
  const { id, request } = msg;
  const post = (data: WorkerResponse, transfer: Transferable[] = []) => scope.postMessage(data, transfer);
  try {
    if (!provider || providerToken !== msg.accessToken) {
      provider = new MapboxTerrainProvider({ accessToken: msg.accessToken });
      providerToken = msg.accessToken;
    }
    const radius = requiredRadius(request.behavior.distances);
    const { grid, warnings } = await provider.load(request.ipp, radius, (f, message) =>
      post({ type: 'progress', id, fraction: f * 0.35, message }),
    );
    post({ type: 'progress', id, fraction: 0.35, message: 'Simulating subjects' });
    const output = simulateOnTerrain(grid, request, warnings, f =>
      post({ type: 'progress', id, fraction: 0.35 + f * 0.6, message: 'Simulating subjects' }),
    );
    post({ type: 'progress', id, fraction: 0.98, message: 'Finding hotspots' });
    post({ type: 'result', id, output }, [
      output.density.buffer,
      output.pathDensity.buffer,
      output.hotspotLabels.buffer,
    ]);
  } catch (err) {
    post({ type: 'error', id, error: (err as Error)?.message ?? String(err) });
  }
};
