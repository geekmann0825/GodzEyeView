import { createDataCenterTwinLayer } from '../../layers/dataCenterTwin/index.js';
import * as picking from '../../data/pickRegistry.js';
import { overlayHost } from './overlayHost.js';
import { isPointerFree } from '../../data/inputOwnership.js';

/** Wire the synthetic Data Center Twin into the application catalog. */
export function createApplicationDataCenterTwin(options) {
  return createDataCenterTwinLayer({
    overlayHost,
    picking,
    pointer: { isPointerFree },
    ...options,
  });
}
