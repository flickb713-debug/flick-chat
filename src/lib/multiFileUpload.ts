import { validateAttachmentFile } from './validation';

export type UploadItemStatus = 'queued' | 'uploading' | 'completed' | 'failed' | 'cancelled';

export interface MultiUploadItem {
  id: string;
  fingerprint: string;
  file: File;
  fileName: string;
  fileSize: number;
  mimeType: string;
  mediaType: 'image' | 'video' | 'voice' | 'file';
  status: UploadItemStatus;
  progress: number;
  error?: string;
}

export interface MultiUploadSnapshot {
  items: MultiUploadItem[];
  totalProgress: number;
  isUploading: boolean;
  completedCount: number;
  failedCount: number;
  activeCount: number;
}

function buildFileFingerprint(file: File): string {
  return `${file.name}:${file.size}:${file.lastModified}:${file.type}`;
}

export class MultiFileUploadManager {
  private items: MultiUploadItem[] = [];
  private maxFilesPerBatch = 10;
  private maxUploadBytes = 100 * 1024 * 1024;
  private uploadTierLabel = 'Free';
  private blockedExtensions: string[] = ['.exe', '.bat', '.cmd', '.msi', '.scr', '.ps1', '.sh'];
  private concurrency = 4;
  private maxRetries = 2;
  private cancelledIds = new Set<string>();
  private running = false;
  private listeners = new Set<(snap: MultiUploadSnapshot) => void>();

  configure(opts: {
    maxFilesPerBatch?: number;
    maxUploadBytes?: number;
    uploadTierLabel?: string;
    blockedExtensions?: string[];
  }): void {
    if (typeof opts.maxFilesPerBatch === 'number' && opts.maxFilesPerBatch > 0) {
      this.maxFilesPerBatch = opts.maxFilesPerBatch;
    }
    if (typeof opts.maxUploadBytes === 'number' && opts.maxUploadBytes > 0) {
      this.maxUploadBytes = opts.maxUploadBytes;
    }
    if (opts.uploadTierLabel) {
      this.uploadTierLabel = opts.uploadTierLabel;
    }
    if (Array.isArray(opts.blockedExtensions)) {
      this.blockedExtensions = opts.blockedExtensions.map((s) => s.trim().toLowerCase()).filter(Boolean);
    }
  }

  subscribe(listener: (snap: MultiUploadSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const l of this.listeners) l(snap);
  }

  getSnapshot(): MultiUploadSnapshot {
    const total = this.items.length;
    const progressSum = this.items.reduce((acc, item) => {
      if (item.status === 'completed') return acc + 100;
      if (item.status === 'cancelled') return acc + 100;
      return acc + item.progress;
    }, 0);
    return {
      items: this.items.map((i) => ({ ...i })),
      totalProgress: total > 0 ? Math.round(progressSum / total) : 0,
      isUploading: this.items.some((i) => i.status === 'uploading' || i.status === 'queued'),
      completedCount: this.items.filter((i) => i.status === 'completed').length,
      failedCount: this.items.filter((i) => i.status === 'failed').length,
      activeCount: this.items.filter((i) => i.status === 'uploading').length,
    };
  }

  addFiles(files: FileList | File[]): { added: number; rejected: Array<{ name: string; reason: string }> } {
    const incoming = Array.from(files);
    const rejected: Array<{ name: string; reason: string }> = [];
    let added = 0;

    for (const file of incoming) {
      if (this.items.filter((i) => i.status !== 'cancelled').length >= this.maxFilesPerBatch) {
        rejected.push({
          name: file.name,
          reason: `Maximum ${this.maxFilesPerBatch} files per batch allowed.`,
        });
        continue;
      }

      const fp = buildFileFingerprint(file);
      if (this.items.some((i) => i.fingerprint === fp && i.status !== 'cancelled' && i.status !== 'failed')) {
        rejected.push({ name: file.name, reason: 'Duplicate file already queued.' });
        continue;
      }

      const ext = file.name.toLowerCase().match(/\.[a-z0-9]+$/)?.[0] ?? '';
      if (ext && this.blockedExtensions.includes(ext)) {
        rejected.push({ name: file.name, reason: `File extension ${ext} is blocked by policy.` });
        continue;
      }

      const validation = validateAttachmentFile(file, 'chat', {
        maxBytes: this.maxUploadBytes,
        tierLabel: this.uploadTierLabel,
      });
      if (!validation.ok) {
        rejected.push({ name: file.name, reason: validation.error || 'Invalid file.' });
        continue;
      }

      const id = `up_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      this.items.push({
        id,
        fingerprint: fp,
        file,
        fileName: file.name,
        fileSize: file.size,
        mimeType: file.type || 'application/octet-stream',
        mediaType: validation.mediaType,
        status: 'queued',
        progress: 0,
      });
      added += 1;
    }

    if (added > 0) this.emit();
    return { added, rejected };
  }

  removeItem(id: string): void {
    this.cancelledIds.add(id);
    this.items = this.items.filter((i) => i.id !== id);
    this.emit();
  }

  cancelItem(id: string): void {
    this.cancelledIds.add(id);
    const target = this.items.find((i) => i.id === id);
    if (target && (target.status === 'queued' || target.status === 'uploading')) {
      target.status = 'cancelled';
      target.error = 'Cancelled by user';
      this.emit();
    }
  }

  retryItem(id: string, worker: (item: MultiUploadItem, onProgress: (pct: number) => void) => Promise<void>): void {
    const target = this.items.find((i) => i.id === id);
    if (!target || (target.status !== 'failed' && target.status !== 'cancelled')) return;
    this.cancelledIds.delete(id);
    target.status = 'queued';
    target.progress = 0;
    target.error = undefined;
    this.emit();
    void this.startQueue(worker);
  }

  clearCompleted(): void {
    this.items = this.items.filter((i) => i.status !== 'completed' && i.status !== 'cancelled');
    this.emit();
  }

  clearAll(): void {
    for (const item of this.items) {
      if (item.status === 'queued' || item.status === 'uploading') {
        this.cancelledIds.add(item.id);
      }
    }
    this.items = [];
    this.emit();
  }

  async startQueue(
    worker: (item: MultiUploadItem, onProgress: (pct: number) => void) => Promise<void>
  ): Promise<void> {
    if (this.running) return;
    this.running = true;

    const runNext = async (): Promise<void> => {
      while (true) {
        const nextItem = this.items.find((i) => i.status === 'queued');
        if (!nextItem) return;
        if (this.cancelledIds.has(nextItem.id)) {
          nextItem.status = 'cancelled';
          this.emit();
          continue;
        }
        nextItem.status = 'uploading';
        nextItem.progress = 5;
        nextItem.error = undefined;
        this.emit();

        let succeeded = false;
        let lastErr: unknown = null;
        for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
          if (this.cancelledIds.has(nextItem.id)) break;
          try {
            await worker(nextItem, (pct) => {
              if (this.cancelledIds.has(nextItem.id)) return;
              nextItem.progress = Math.max(0, Math.min(99, Math.round(pct)));
              this.emit();
            });
            succeeded = true;
            break;
          } catch (err) {
            lastErr = err;
            const msg = err instanceof Error ? err.message : '';
            const isValidationOrPolicy =
              /exceeds|invalid|blocked|forbidden|unauthorized|not allowed|too large/i.test(msg);
            if (isValidationOrPolicy || this.cancelledIds.has(nextItem.id) || attempt >= this.maxRetries) {
              break;
            }
            const delayMs = 250 * Math.pow(2, attempt);
            await new Promise((resolve) => setTimeout(resolve, delayMs));
          }
        }

        if (this.cancelledIds.has(nextItem.id)) {
          nextItem.status = 'cancelled';
        } else if (succeeded) {
          nextItem.status = 'completed';
          nextItem.progress = 100;
        } else {
          nextItem.status = 'failed';
          nextItem.error = lastErr instanceof Error ? lastErr.message : 'Upload failed';
        }
        this.emit();
      }
    };

    try {
      const workerCount = Math.min(
        this.concurrency,
        Math.max(1, this.items.filter((i) => i.status === 'queued').length)
      );
      await Promise.all(Array.from({ length: workerCount }, () => runNext()));
    } finally {
      this.running = false;
    }
  }
}
