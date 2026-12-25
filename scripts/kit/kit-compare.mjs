// The comparison of check:kit (spec check-kit): an app against the kit release that its birth card names. check-kit.mjs starts it
// from that release, never from the app. Only `node:` modules and kit-card.mjs.

/**
 * The card that an app on a release must have: the card of the release, where a seed file that the app already had keeps
 * its birth hash.
 * @param {string} releaseCard the text of the card in the release @param {string} mainCard the text of the card on `main`
 * @returns {string}
 */
export function expectedCard(releaseCard, mainCard) {
  throw new Error(`not implemented: ${String(releaseCard.length + mainCard.length)}`);
}

if (import.meta.main) throw new Error('not implemented');
