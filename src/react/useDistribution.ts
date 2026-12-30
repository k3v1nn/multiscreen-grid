import { useState } from 'react';
import {
  distribute,
  type DistributionOptions,
  type DistributionScreen,
  type DistributionTile,
} from '../core/distribute.js';

export interface DistributionInput {
  tiles: readonly DistributionTile[];
  screens: readonly DistributionScreen[];
  options?: DistributionOptions;
}

/** Adjust derived state during render, so new inputs never paint stale window ownership. */
export function useDistribution(input: DistributionInput) {
  const [snapshot, setSnapshot] = useState(() => ({
    input,
    assignments: distribute(input.tiles, input.screens, input.options),
  }));
  if (snapshot.input !== input) {
    const assignments = distribute(input.tiles, input.screens, {
      ...input.options,
      previous: snapshot.assignments,
    });
    setSnapshot({ input, assignments });
    return assignments;
  }
  return snapshot.assignments;
}
