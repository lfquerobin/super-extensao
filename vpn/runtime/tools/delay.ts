export const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

export async function timeoutAfter<T>(
  task: Promise<T>, ms: number, message: string, Failure: new (message: string) => Error,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expiry = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Failure(message)), ms);
  });
  try {
    return await Promise.race([task, expiry]);
  } finally {
    clearTimeout(timer);
  }
}

export function setJitterInterval(period: number, radius: number, run: () => void) {
  function schedule() {
    const offset = Math.round((2 * Math.random() - 1) * radius);
    setTimeout(() => { schedule(); run(); }, period + offset);
  }
  schedule();
}
