function positiveInt(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function deadlineError(message, cause = null) {
  const error = new Error(message, cause ? { cause } : undefined);
  error.name = 'TimeoutError';
  return error;
}

export function withVintedPerListingBudget(provider, {
  listingBudgetMs = 25_000
} = {}) {
  if (!provider) return null;
  if (typeof provider?.analyze !== 'function') {
    throw new TypeError('Vinted visual provider must expose analyze({ images, listingEvidence })');
  }

  const budgetMs = positiveInt(listingBudgetMs, 25_000);
  let listingCalls = 0;
  let listingTimeouts = 0;

  return {
    ...provider,
    async analyze(args = {}) {
      listingCalls += 1;
      const phaseSignal = args?.signal ?? null;
      const listingController = new AbortController();
      const listingTimer = setTimeout(() => {
        listingController.abort(deadlineError(`Vinted visual listing deadline exceeded after ${budgetMs}ms`));
      }, budgetMs);
      const listingTimeoutSignal = listingController.signal;
      const signal = phaseSignal
        ? AbortSignal.any([phaseSignal, listingTimeoutSignal])
        : listingTimeoutSignal;

      let abortListener;
      const aborted = new Promise((_, reject) => {
        abortListener = () => {
          if (phaseSignal?.aborted) reject(deadlineError('Vinted visual phase deadline exceeded'));
          else reject(deadlineError(`Vinted visual listing deadline exceeded after ${budgetMs}ms`));
        };
        signal.addEventListener('abort', abortListener, { once: true });
      });

      try {
        return await Promise.race([
          provider.analyze({ ...args, signal }),
          aborted
        ]);
      } catch (error) {
        if (listingTimeoutSignal.aborted && !phaseSignal?.aborted) {
          listingTimeouts += 1;
          if (!/Vinted visual listing deadline exceeded/i.test(String(error?.message ?? error))) {
            throw deadlineError(`Vinted visual listing deadline exceeded after ${budgetMs}ms`, error);
          }
        }
        throw error;
      } finally {
        clearTimeout(listingTimer);
        signal.removeEventListener('abort', abortListener);
      }
    },
    stats() {
      const base = typeof provider.stats === 'function' ? provider.stats() : {};
      return {
        ...base,
        listingBudgetMs: budgetMs,
        listingCalls,
        listingTimeouts
      };
    }
  };
}
