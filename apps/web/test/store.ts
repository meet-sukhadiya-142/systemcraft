import type { ArchitectureDoc } from '@systemcraft/domain';
import {
  getProjectState,
  resetProjectStore,
  setSync,
  useProjectStore,
} from '../src/store/projectStore';
import { fromDoc } from '../src/store/toDoc';
import { fixtures } from './api';

/** An opened project without a server round trip: the store is ready, nothing is pending, history is empty. */
export function loadDoc(doc: ArchitectureDoc = structuredClone(fixtures.versionDetail.doc)): void {
  resetProjectStore();
  const history = useProjectStore.temporal.getState();
  history.pause();
  useProjectStore.setState({ doc: fromDoc(doc) });
  history.resume();
  setSync({
    projectId: 'prj_aaaaaaaaaaaaaaab',
    projectName: doc.name,
    status: 'ready',
    headVersionId: 'ver_aaaaaaaaaaaaaaab',
    badge: 'verified',
  });
}

export function emptyDoc(): ArchitectureDoc {
  const doc = structuredClone(fixtures.versionDetail.doc);
  doc.nodes = [];
  doc.edges = [];
  doc.layout = {};
  return doc;
}

export const state = getProjectState;
