import { describe, expect, it, vi } from 'vitest';

import { createLateSource } from '../utils/shared/late-source';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('a source that is read on demand', () => {
  it('stands in with an empty answer after a failure, says so, and tries again on the next request', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const load = vi.fn<() => Promise<string[]>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(['pack']);
    const loaded = vi.fn<() => void>();
    const source = createLateSource<string[]>(load, [], loaded);
    source.request();
    source.request();
    await settle();
    expect([load.mock.calls.length, loaded.mock.calls.length, source.read()]).toEqual([1, 1, []]);
    expect(error).toHaveBeenCalledTimes(1);
    source.request();
    await settle();
    source.request();
    expect([load.mock.calls.length, loaded.mock.calls.length, source.read()]).toEqual([2, 2, ['pack']]);
    error.mockRestore();
  });
});
