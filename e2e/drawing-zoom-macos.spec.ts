import { test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { release } from 'node:os';
import { mkdir } from 'node:fs/promises';
import { promisify } from 'node:util';

test('zooming out repaints the exposed drawing area in a macOS webview (DRAW-019)', async ({ baseURL }, info) => {
  const [major = 0, minor = 0] = release().split('.').map(Number);
  test.skip(process.platform !== 'darwin' || major < 23 || (major === 23 && minor < 4), 'macOS 14.4+ with Xcode tools');
  test.setTimeout(90_000);
  await mkdir(info.outputDir, { recursive: true });
  const url = new URL('embed-manifest.json', baseURL).href;
  await promisify(execFile)('swift', ['e2e/fixtures/drawing-zoom.swift', url, info.outputDir], { timeout: 75_000 });
});
