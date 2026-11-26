'use client';

import { MAX_UPLOAD_BYTES, UPLOAD_TYPES, uploadSchema } from '@studio/core/media';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useId, useRef, useState, type DragEvent } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import { beginUploadAction, completeUploadAction, type BegunUpload } from './actions.ts';
import { sendFile } from './send-file.ts';

interface Upload {
  key: string;
  name: string;
  state: 'waiting' | 'sending' | 'uploaded' | 'refused';
  /** 0 to 1 while sending. */
  fraction: number;
  /** Why it was refused, in the reader's language. */
  reason?: string;
}

/** How many files are on their way at once. */
const FILES_AT_ONCE = 2;

/**
 * Choose or drop photographs, and each goes straight from this browser to
 * storage. A file that cannot be accepted is told so before a byte is sent,
 * by the same rule the server applies.
 */
export function Uploader({
  slug,
  begin = beginUploadAction,
}: {
  slug: string;
  /**
   * Step one of each upload: the library's, or a gallery's, which records the file
   * as the gallery's photograph (ADR 0054). Step two is the same for both.
   */
  begin?: (
    slug: string,
    file: { fileName: string; contentType: string; byteSize: number },
  ) => Promise<BegunUpload>;
}) {
  const t = useTranslations();
  const router = useRouter();
  const inputId = useId();
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [over, setOver] = useState(false);
  // The queue lives outside React's state: workers take from it one by one.
  const queue = useRef<{ key: string; file: File }[]>([]);
  const running = useRef(0);
  const counter = useRef(0);
  // Uploads are recorded one after another, in the order the files were chosen, so the
  // library and every gallery keep that order. The files themselves travel side by side.
  const recorded = useRef<Promise<unknown>>(Promise.resolve());

  const update = (key: string, change: Partial<Upload>): void => {
    setUploads((list) =>
      list.map((entry) => (entry.key === key ? { ...entry, ...change } : entry)),
    );
  };

  const sendOne = async (key: string, file: File): Promise<void> => {
    update(key, { state: 'sending' });
    const started = recorded.current.then(() =>
      begin(slug, {
        fileName: file.name,
        contentType: file.type,
        byteSize: file.size,
      }),
    );
    recorded.current = started.catch(() => undefined);
    try {
      const begun = await started;
      if (begun.status !== 'done' || begun.plan === undefined || begun.assetId === undefined) {
        const field = Object.values(begun.fields ?? {})[0];
        update(key, { state: 'refused', reason: fieldText(t, field) ?? errorText(t, begun.code) });
        return;
      }
      const parts = await sendFile(file, begun.plan, (fraction) => {
        update(key, { fraction });
      });
      const completed = await completeUploadAction(slug, begun.assetId, parts);
      if (completed.status === 'error') {
        update(key, { state: 'refused', reason: errorText(t, completed.code) });
        return;
      }
      update(key, { state: 'uploaded', fraction: 1 });
      router.refresh();
    } catch {
      update(key, { state: 'refused', reason: t('media.upload.failed') });
    }
  };

  const work = (): void => {
    while (running.current < FILES_AT_ONCE) {
      const next = queue.current.shift();
      if (next === undefined) return;
      running.current += 1;
      void sendOne(next.key, next.file).finally(() => {
        running.current -= 1;
        work();
      });
    }
  };

  const add = (files: Iterable<File>): void => {
    const added: Upload[] = [];
    for (const file of files) {
      counter.current += 1;
      const key = `${String(counter.current)}-${file.name}`;
      // The same check the server makes, made here first so nothing is sent in vain.
      const checked = uploadSchema.safeParse({
        fileName: file.name,
        contentType: file.type,
        byteSize: file.size,
      });
      if (checked.success) {
        added.push({ key, name: file.name, state: 'waiting', fraction: 0 });
        queue.current.push({ key, file });
      } else {
        const reason = fieldText(t, checked.error.issues[0]?.message);
        added.push({
          key,
          name: file.name,
          state: 'refused',
          fraction: 0,
          ...(reason === undefined ? {} : { reason }),
        });
      }
    }
    setUploads((list) => [...added, ...list]);
    work();
  };

  const drop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    setOver(false);
    add(event.dataTransfer.files);
  };

  return (
    <div className="grid gap-4">
      <div
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => {
          setOver(false);
        }}
        onDrop={drop}
        className={`grid justify-items-center gap-3 rounded-lg border-2 border-dashed px-6 py-10 text-center ${
          over ? 'border-primary bg-accent' : 'border-input'
        }`}
      >
        <label
          htmlFor={inputId}
          className="inline-flex h-10 cursor-pointer items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring hover:bg-primary/90"
        >
          {t('media.upload.choose')}
          <input
            id={inputId}
            type="file"
            multiple
            accept={UPLOAD_TYPES.join(',')}
            className="sr-only"
            onChange={(event) => {
              add(event.target.files ?? []);
              // The same file can be chosen again after a failure.
              event.target.value = '';
            }}
          />
        </label>
        <p className="text-sm text-muted-foreground">
          {t('media.upload.hint', { megabytes: MAX_UPLOAD_BYTES / (1024 * 1024) })}
        </p>
      </div>

      {uploads.length > 0 && (
        <ul aria-label={t('media.upload.list')} className="grid gap-2 text-sm">
          {uploads.map((upload) => (
            <li
              key={upload.key}
              className="grid gap-1 rounded-md border px-3 py-2 sm:grid-cols-[1fr_auto] sm:items-center sm:gap-4"
            >
              <span className="truncate font-medium">{upload.name}</span>
              {upload.state === 'refused' ? (
                <span role="alert" className="font-medium text-destructive">
                  {upload.reason ?? t('media.upload.failed')}
                </span>
              ) : upload.state === 'sending' ? (
                <span className="flex items-center gap-3">
                  <progress
                    value={upload.fraction}
                    max={1}
                    aria-label={t('media.upload.progress', { name: upload.name })}
                    className="h-2 w-32"
                  />
                  <span className="text-muted-foreground">
                    {t('media.upload.sending', { percent: Math.round(upload.fraction * 100) })}
                  </span>
                </span>
              ) : (
                <span className="text-muted-foreground">
                  {upload.state === 'uploaded'
                    ? t('media.upload.uploaded')
                    : t('media.upload.waiting')}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
