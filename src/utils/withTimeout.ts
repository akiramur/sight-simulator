/** Bound a wait even when the underlying library does not accept an AbortSignal. */
export async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('The request timed out.')), ms)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}
