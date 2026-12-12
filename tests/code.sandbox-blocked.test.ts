import { afterEach, describe, expect, it, vi } from 'vitest';
import { sandboxReady } from '../src/code/sandbox-ready';

afterEach(() => vi.useRealTimers());

describe('EMBED-008 a sandbox the window does not allow', () => {
  it('is said to be forbidden when its page loaded without starting', async () => {
    vi.useFakeTimers();
    const frame = document.createElement('iframe');
    const wait = sandboxReady(frame);
    const failed = expect(wait.ready).rejects.toThrow(/does not allow running code/);
    frame.dispatchEvent(new Event('load'));
    await vi.advanceTimersByTimeAsync(10_000);
    await failed;
  });

  it('is waited for while its page loads, however long, and once it started', async () => {
    vi.useFakeTimers();
    const frame = document.createElement('iframe');
    const wait = sandboxReady(frame);
    let state = 'waiting';
    void wait.ready.then(() => (state = 'ready'), () => (state = 'failed'));
    await vi.advanceTimersByTimeAsync(120_000);
    expect(state).toBe('waiting');
    frame.dispatchEvent(new Event('load'));
    wait.started();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(state).toBe('ready');
  });

  it('is no longer waited for once stopped', async () => {
    const wait = sandboxReady(document.createElement('iframe'));
    const failed = expect(wait.ready).rejects.toThrow('Stopped.');
    wait.stop('Stopped.');
    await failed;
  });
});
