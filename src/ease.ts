/** Starts and stops gently: 0 to 1 for t from 0 to 1. Never above 1, which rounding would otherwise allow just before the end. */
export const ease = (t: number) => Math.min(1, t * t * t * (t * (t * 6 - 15) + 10))
