/**
 * Between two pages. Whoever is on the way to the next one is told when it
 * is there. Everybody else walks straight in.
 */

type Expecting = (page: HTMLElement) => void;

let expecting: Expecting | null = null;

export function expect(next: Expecting | null): void {
  expecting = next;
}

export function arrived(page: HTMLElement): void {
  expecting?.(page);
}
