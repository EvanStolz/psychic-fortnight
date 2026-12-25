'use client';

import { extensions, STORAGE_ERROR } from './format';
import { shrinkIcon } from './icon';
import { ListFileError, parseListFile } from './list';
import { useList } from './useList';

const MAX_BYTES = 20 * 1024 * 1024;

/** Opens a saved library file. It replaces the library, after asking when there is one. `say` gets what happened. */
export function useImport(say: (text: string, bad: boolean) => void): (file: File) => Promise<void> {
  const { list, update } = useList();
  return async (file) => {
    try {
      if (file.size > MAX_BYTES) throw new ListFileError('That file is too large to be a saved library.');
      const entries = parseListFile(await file.text());
      if (list.length > 0 && !window.confirm(`Replace your library of ${list.length} with the ${entries.length} in this file?`)) return;
      const small = await Promise.all(entries.map(async (e) => ({ ...e, icon: await shrinkIcon(e.icon) })));
      const result = update(() => small);
      if (result === 'ok') say(`Imported ${extensions(entries.length).toLowerCase()} from ${file.name}.`, false);
      else say(STORAGE_ERROR[result], true);
    } catch (e) {
      say(e instanceof ListFileError ? e.message : 'That file could not be read.', true);
    }
  };
}
