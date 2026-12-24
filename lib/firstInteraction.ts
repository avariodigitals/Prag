const EVENTS = ['pointerdown', 'pointermove', 'touchstart', 'keydown', 'scroll'] as const;

/** Run once when the visitor first interacts, keeping optional extras off the initial load. */
export function onFirstInteraction(callback: () => void): () => void {
  const stop = () => EVENTS.forEach((name) => window.removeEventListener(name, run, true));
  function run() {
    stop();
    callback();
  }
  EVENTS.forEach((name) => window.addEventListener(name, run, { capture: true, passive: true }));
  return stop;
}
