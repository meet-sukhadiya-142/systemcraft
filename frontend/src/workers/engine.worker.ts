import * as Comlink from 'comlink';
import { createPreviewApi } from './previewApi';

// The browser preview (RES-01, CONTRACTS §7): the same pure engine as the server, run off the main thread
// and fed the unchanged body of GET /api/preview-bundle.

Comlink.expose(createPreviewApi());
