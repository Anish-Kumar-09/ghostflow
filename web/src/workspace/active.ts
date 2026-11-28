import { createContext, useContext } from 'react';
import { ELEMENT_OF_CARD, type ElementId } from '../twin/card-map.ts';

/** What the reader is pointing at: a card of the editor or an Element of the diagram. Cards and Elements light each other up. */
export type Active = { readonly kind: 'card' | 'element'; readonly id: string } | null;

export interface ActiveState {
  readonly active: Active;
  readonly setActive: (next: Active) => void;
}

/** Outside a workspace nothing is shared, so a component used on its own still works. */
export const ActiveContext = createContext<ActiveState>({ active: null, setActive: () => undefined });

export function useActive(): ActiveState {
  return useContext(ActiveContext);
}

/** True when `active` points at the card named `name`, or at an Element that the card belongs to. */
export function cardLit(active: Active, name: string): boolean {
  if (active === null) return false;
  if (active.kind === 'card') return active.id === name;
  return ELEMENT_OF_CARD[name]?.some((element) => element === active.id) ?? false;
}

/** True when `active` points at the Element, or at a card that belongs to it. */
export function elementLit(active: Active, element: ElementId): boolean {
  if (active === null) return false;
  if (active.kind === 'element') return active.id === element;
  return ELEMENT_OF_CARD[active.id]?.includes(element) ?? false;
}
