import { extendTailwindMerge } from 'tailwind-merge';

// The classes of the component tokens (spec app-thema, styles/index.css) in their group, so a later class replaces an
// earlier one of the same property: `rounded-tabs` after `rounded-button`, `px-0` after `px-button-x`. Without this
// list tailwind-merge sees `border-button` as a border colour and would drop `border-input` next to it.
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      rounded: [{ rounded: ['button', 'control', 'card', 'dialog', 'badge', 'tabs', 'notice', 'toast'] }],
      shadow: [{ shadow: ['button', 'card', 'dialog', 'toast'] }],
      'font-weight': [{ font: ['button', 'badge'] }],
      px: [{ px: ['button-x', 'control-x'] }],
      pe: [{ pe: ['control', 'control-2'] }],
      py: [{ py: ['card-y', 'table-cell-y'] }],
      'max-w': [{ 'max-w': ['dialog'] }],
      'border-w': [{ border: ['button', 'control', 'card-width', 'dialog', 'notice', 'toast'] }],
      'bg-image': [{ bg: ['button-image'] }],
      'border-w-b': [{ border: ['table-row', 'tabs-indicator'] }],
      'bg-color': [{ bg: ['control', 'table-header'] }],
      'text-color': [{ text: ['control', 'table-header'] }],
      'text-transform': ['case-button'],
      h: [{ h: ['table-row', 'meter'] }],
      scale: ['press-button', 'press-button-icon'],
      tracking: [{ tracking: ['title', 'heading'] }],
      'font-size': [{ text: ['figure'] }],
    },
  },
});

// Merge classes; on a conflict the last one wins (a className from the app over the base of the recipe).
export function cn(...classes: readonly (string | false | null | undefined)[]): string {
  return twMerge(classes.filter((value) => typeof value === 'string' && value !== '').join(' '));
}
