/**
 * A pill on a card of its own colour disappears, and its padding reads as a stray indent: there it
 * takes the surface colour instead. Anywhere else it keeps its own.
 */
export function pillFill(own: string, card: string | undefined, surface: string): string {
  return own === card ? surface : own;
}
