/**
 * Returns a function that runs `task` now or, if a run is in progress, once
 * more after it ends: any number of calls during a run coalesce into one
 * rerun, so runs never overlap and the last one starts after the last call.
 * `task` must handle its own errors; it must not reject.
 */
export function coalesce(task: () => Promise<void>): () => void {
  let running = false;
  let again = false;

  async function run(): Promise<void> {
    running = true;
    try {
      do {
        again = false;
        await task();
      } while (again);
    } finally {
      running = false;
    }
  }

  return () => {
    if (running) again = true;
    else void run();
  };
}
