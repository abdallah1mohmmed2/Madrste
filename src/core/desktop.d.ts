export {};

declare global {
  interface Window {
    madrasatiDesktop?: {
      signInWithGoogle(): Promise<{ idToken?: string; error?: string }>;
    };
  }
}
