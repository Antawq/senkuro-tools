import { isSelectedRow } from '../shared/card-rows';

const BATCH_SIZE = 200;

export interface FoundSelectHost {
  readFoundKeys: () => readonly string[] | null;
  readRowByKey: () => ReadonlyMap<string, Element>;
  askForRows: (keys: string[]) => void;
  toggle: (rows: Element[]) => void;
}

export interface FoundAction {
  count: number;
  press: () => void;
}

export interface FoundSelect {
  findAction: (selectedKeys: readonly string[]) => FoundAction | null;
  isWaiting: () => boolean;
  sync: () => void;
  forget: () => void;
}

interface WantedCards {
  keys: string[];
  found: readonly string[];
}

export function createFoundSelect(host: FoundSelectHost): FoundSelect {
  let wanted: WantedCards | null = null;

  const selectWhenHere = (): boolean => {
    if (!wanted) return false;
    const rowByKey = host.readRowByKey();
    const rows = wanted.keys.flatMap((key) => rowByKey.get(key) ?? []);
    if (rows.length < wanted.keys.length) return false;
    wanted = null;
    host.toggle(rows.filter((row) => !isSelectedRow(row)));
    return true;
  };

  return {
    findAction(selectedKeys) {
      const found = host.readFoundKeys();
      const selected = new Set(selectedKeys);
      const unselected = found?.filter((key) => !selected.has(key)) ?? [];
      if (!found || unselected.length === 0) return null;
      const press = (): void => {
        const keys = unselected.slice(0, BATCH_SIZE);
        wanted = { keys, found };
        if (!selectWhenHere()) host.askForRows(keys);
      };
      return { count: unselected.length, press };
    },
    isWaiting: () => wanted !== null,
    sync() {
      if (wanted && !selectWhenHere() && host.readFoundKeys() !== wanted.found) wanted = null;
    },
    forget: () => {
      wanted = null;
    },
  };
}
