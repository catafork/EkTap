import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  DOTM_RATES_URL,
  extractFirstPdfUrl,
  parseDotmPageHtml,
} from './parser.js';
import type { DotmSnapshot } from './types.js';
import { assertNoExcessiveJumps } from './validate.js';

export const DEFAULT_DOTM_OUT = 'tools/fares/data/dotm-latest.json';
const FETCH_TIMEOUT_MS = 15_000;

async function fetchText(url: string, fetchImpl: typeof fetch): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'EkTapFareCollector/1.0' },
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} from ${url}`);
    }
    return await response.text();
  } finally {
    clearTimeout(timer);
  }
}

export function readExistingSnapshot(outPath: string): DotmSnapshot | null {
  if (!existsSync(outPath)) return null;
  const raw = readFileSync(outPath, 'utf8');
  return JSON.parse(raw) as DotmSnapshot;
}

export function writeJsonAtomic(outPath: string, value: unknown): void {
  const dir = dirname(outPath);
  mkdirSync(dir, { recursive: true });
  const tempPath = `${outPath}.tmp`;
  writeFileSync(tempPath, JSON.stringify(value, null, 2) + '\n', 'utf8');
  renameSync(tempPath, outPath);
}

export async function collectDotmRates(options: {
  outPath?: string;
  fetchImpl?: typeof fetch;
  allowLargeJump?: boolean;
  now?: () => Date;
} = {}): Promise<DotmSnapshot> {
  const outPath = resolve(options.outPath ?? DEFAULT_DOTM_OUT);
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? (() => new Date());

  const html = await fetchText(DOTM_RATES_URL, fetchImpl);
  const snapshot = parseDotmPageHtml(html, now().toISOString());

  if (snapshot.notice) {
    try {
      const noticeHtml = await fetchText(snapshot.notice.url, fetchImpl);
      snapshot.notice.pdfUrl = extractFirstPdfUrl(noticeHtml);
    } catch {}
  }

  const previous = readExistingSnapshot(outPath);
  if (previous && !options.allowLargeJump) {
    assertNoExcessiveJumps(previous.passengerRoutes, snapshot.passengerRoutes);
  }

  writeJsonAtomic(outPath, snapshot);
  return snapshot;
}

function isMainModule(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  return entry.replace(/\\/g, '/').endsWith('tools/fares/collect.ts');
}

if (isMainModule()) {
  collectDotmRates()
    .then((snapshot) => {
      console.log(`Saved ${snapshot.passengerRoutes.length} DoTM passenger routes and ${snapshot.cargoRoutes.length} cargo routes to ${DEFAULT_DOTM_OUT}.`);
      console.log(`Fetched: ${snapshot.fetchedAt}`);
      console.log(`Checksum: ${snapshot.checksum}`);
      if (snapshot.notice) {
        console.log(`Notice: ${snapshot.notice.dateText ?? 'date unknown'} | ${snapshot.notice.url}`);
        if (snapshot.notice.pdfUrl) console.log(`PDF: ${snapshot.notice.pdfUrl}`);
      }
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`Collection failed, kept last good data: ${message}`);
      process.exit(1);
    });
}
