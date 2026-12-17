type RegisteredAudioEntry = {
  audio: HTMLAudioElement;
  onForcedPause: () => void;
};

class AudioPlaybackCoordinator {
  private entries = new Map<string, RegisteredAudioEntry>();
  private activeId: string | null = null;

  public register(
    id: string,
    audio: HTMLAudioElement,
    onForcedPause: () => void
  ): () => void {
    this.entries.set(id, { audio, onForcedPause });
    return () => {
      const current = this.entries.get(id);
      if (current?.audio === audio) {
        this.entries.delete(id);
      }
      if (this.activeId === id) {
        this.activeId = null;
      }
    };
  }

  public notifyPlaying(activeId: string): void {
    this.activeId = activeId;
    for (const [id, entry] of this.entries.entries()) {
      if (id !== activeId && !entry.audio.paused) {
        try {
          entry.audio.pause();
        } catch {
          // Ignore pause failures during teardown
        }
        try {
          entry.onForcedPause();
        } catch {
          // Ignore callback errors
        }
      }
    }
  }

  public pauseAll(): void {
    for (const [, entry] of this.entries.entries()) {
      if (!entry.audio.paused) {
        try {
          entry.audio.pause();
        } catch {
          // Ignore pause failures
        }
        try {
          entry.onForcedPause();
        } catch {
          // Ignore callback errors
        }
      }
    }
    this.activeId = null;
  }

  public getActiveId(): string | null {
    return this.activeId;
  }
}

export const audioPlaybackManager = new AudioPlaybackCoordinator();
