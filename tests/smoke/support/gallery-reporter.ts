import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Reporter } from '@playwright/test/reporter';
import { buildGallery } from './gallery.ts';
import { screensRoot } from './screens.ts';

/** Regenerates the screenshot gallery after every suite run. */
export default class GalleryReporter implements Reporter {
  onEnd(): void {
    if (!existsSync(screensRoot)) return;
    const count = buildGallery(screensRoot);
    console.log(`\nGallery: ${join(screensRoot, 'index.html')} (${count} screenshots)`);
  }

  printsToStdio(): boolean {
    return false;
  }
}
