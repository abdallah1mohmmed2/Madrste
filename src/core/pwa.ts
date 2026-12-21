interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

type PwaListener = () => void;

class PwaController {
  deferredPrompt: BeforeInstallPromptEvent | null = null;
  isInstalled = false;
  isIOS = false;
  isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
  private listeners = new Set<PwaListener>();
  private initialized = false;

  subscribe(fn: PwaListener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }

  init() {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;

    this.isInstalled =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;

    const ua = window.navigator.userAgent.toLowerCase();
    this.isIOS = /iphone|ipad|ipod/.test(ua);

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredPrompt = e as BeforeInstallPromptEvent;
      this.emit();
    });

    window.addEventListener('appinstalled', () => {
      this.isInstalled = true;
      this.deferredPrompt = null;
      this.emit();
    });

    window.addEventListener('online', () => {
      this.isOnline = true;
      this.emit();
    });

    window.addEventListener('offline', () => {
      this.isOnline = false;
      this.emit();
    });
  }

  async promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
    if (!this.deferredPrompt) return 'unavailable';
    await this.deferredPrompt.prompt();
    const { outcome } = await this.deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      this.isInstalled = true;
      this.deferredPrompt = null;
      this.emit();
    }
    return outcome;
  }
}

export const pwa = new PwaController();
