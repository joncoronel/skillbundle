/**
 * What opens or floats over a slab. Two levels up from it (docs: Cubby's "Surfaces"), or
 * in dark it would be the slab's own colour and only its words would show. A popup from
 * Cubby takes `level={FLOATING_LEVEL}` with it.
 */
export const FLOATING =
  // The wells and highlights inside go up with it.
  "bg-surface-5 shadow-lift dark:[--muted:var(--surface-6)]";
export const FLOATING_LEVEL = 5;
