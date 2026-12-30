import { isAppMounted } from './app-mounted';
import { canLeaveRowsOut } from './list-signal';
import { isGuardReady } from './refresh-signal';

export const canFilterLists = (pageDocument: Document): boolean => isAppMounted(pageDocument) && isGuardReady(pageDocument) && canLeaveRowsOut(pageDocument);
