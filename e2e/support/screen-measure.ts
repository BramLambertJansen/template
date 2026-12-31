// What e2e/support/screen-check.ts measures inside the page (spec screen-check). As text, because e2e has no DOM types.
// It reads and scrolls, and sets overflow-y of a frame for one look; both go back to what they were.

/** Installs `window.__screenCheck` in the page. */
export const MEASURE = String.raw`(() => {
  const ROLES = ['button', 'link', 'checkbox', 'radio', 'switch', 'tab', 'menuitem', 'menuitemcheckbox',
    'menuitemradio', 'option', 'combobox', 'slider', 'spinbutton', 'textbox', 'searchbox'];
  const CONTROLS = ['a[href]', 'button', 'input:not([type="hidden"])', 'select', 'textarea', 'summary',
    '[tabindex="0"]:not([role="region"])', ...ROLES.map((role) => '[role="' + role + '"]')].join(', ');
  const FIELDS = 'input:not([type="hidden"], [type="checkbox"], [type="radio"], [type="range"], [type="color"], ' +
    '[type="image"]), select, textarea';
  const sizes = new Map();
  const switcher = new CSSStyleSheet();
  switcher.replaceSync('#dev-rolwisselaar, [aria-controls="dev-rolwisselaar"] { display: none !important }');

  const style = (el) => getComputedStyle(el);
  const rect = (el) => el.getBoundingClientRect();
  const clean = (text) => (text || '').replace(/\s+/g, ' ').trim();
  const describe = (el) => {
    const labels = [...(el.labels || [])].map((label) => label.textContent).join(' ');
    const name = clean(el.getAttribute('aria-label') || labels || el.getAttribute('alt') ||
      el.getAttribute('title') || el.textContent || el.getAttribute('placeholder')).slice(0, 40);
    return el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (name ? ' "' + name + '"' : '');
  };
  const visible = (el) => {
    const shown = el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    if (!shown || el.closest('[inert]') || rect(el).width <= 2 || rect(el).height <= 2) return false;
    for (let up = el.parentElement; up; up = up.parentElement) {
      const tiny = rect(up).width <= 2 || rect(up).height <= 2;
      if (tiny && style(up).overflow !== 'visible') return false;
    }
    return true;
  };
  const union = (boxes) => {
    const left = Math.min(...boxes.map((box) => box.left));
    const top = Math.min(...boxes.map((box) => box.top));
    const right = Math.max(...boxes.map((box) => box.right));
    const bottom = Math.max(...boxes.map((box) => box.bottom));
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  };
  // With an open modal dialog only what is inside it counts.
  const modal = () => [...document.querySelectorAll('dialog:modal, [aria-modal="true"]')].filter(visible).at(-1);

  // A field that is not visible but has a visible label, as in a home-made switch, is judged on that label.
  const controls = (root) => [...root.querySelectorAll(CONTROLS)].flatMap((el) => {
    const labels = [...(el.labels || [])].filter(visible);
    const parts = visible(el) ? [el, ...labels] : labels;
    if (parts.length === 0 || el.closest('[inert]')) return [];
    return [{ el, show: parts[0], hosts: [el, ...labels], box: union(parts.map(rect)) }];
  });
  const texts = (root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const found = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement;
      if (!/\S/.test(node.textContent) || el.closest('script, style, noscript, select, textarea, title')) continue;
      if (!visible(el)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const lines = () => [...range.getClientRects()].filter((box) => box.width > 2 && box.height > 2);
      if (lines().length > 0) found.push({ el, lines });
    }
    return found;
  };

  const truncates = (css) => css.textOverflow === 'ellipsis' || css.webkitLineClamp !== 'none';
  const screenWidth = () => document.documentElement.clientWidth;
  const past = (box) => (box.left < screenWidth() && box.right > 0 ? Math.max(box.right - screenWidth(), -box.left) : 0);
  // \`overflow-y: auto\` alone computes overflow-x to auto as well. Only where x still scrolls without y was the box
  // asked to scroll sideways.
  const asksSideways = (el) => {
    if (!/auto|scroll/.test(style(el).overflowX)) return false;
    const { scrollLeft, scrollTop } = el;
    const value = el.style.getPropertyValue('overflow-y');
    const priority = el.style.getPropertyPriority('overflow-y');
    el.style.setProperty('overflow-y', 'visible', 'important');
    const asked = /auto|scroll/.test(style(el).overflowX);
    el.style.setProperty('overflow-y', value, priority);
    el.scrollTo({ left: scrollLeft, top: scrollTop, behavior: 'instant' });
    return asked;
  };
  // Its own sideways scroll frame, an ellipsis or a line clamp, as long as that box itself lies on the screen. The frame
  // of the whole screen, a main or a modal dialog, is never one.
  const excused = (el) => {
    for (let up = el; up && up !== document.body && up !== document.documentElement; up = up.parentElement) {
      if (rect(up).left < -2 || rect(up).right > screenWidth() + 2) continue;
      if (truncates(style(up))) return true;
      if (!up.matches('main, dialog:modal, [aria-modal="true"]') && asksSideways(up)) return true;
    }
    return false;
  };
  const sticksOut = (el, what, out) => ({
    el,
    key: 'sideways ' + what,
    text: 'sideways scrolling: ' + what + ' sticks out ' + Math.round(out) + ' px',
    weight: out,
  });
  // The page, or the modal dialog over it, as a whole: an image or empty block is neither control nor text, so the
  // line names what reaches furthest, the deepest of equals, unless that already has a line of its own.
  const whole = (dialog, listed) => {
    const box = dialog || document.documentElement;
    const out = box.scrollWidth - (dialog ? dialog.clientWidth : screenWidth());
    if (out <= 0 || (dialog && /hidden|clip/.test(style(dialog).overflowX))) return [];
    let widest = null;
    let reach = (dialog ? rect(dialog).left + dialog.clientLeft + dialog.clientWidth : screenWidth()) + 0.5;
    for (const el of (dialog || document.body).querySelectorAll('*')) {
      if (rect(el).right >= reach && !excused(el)) [widest, reach] = [el, rect(el).right];
    }
    const line = sticksOut(box, dialog ? 'the dialog' : 'the page', out);
    const named = widest && !listed.some((el) => el.contains(widest));
    return [named ? { ...line, text: line.text + ', widest: ' + describe(widest) } : line];
  };
  // One measure per element: a control that sticks out is measured by its own box, not by its text as well.
  const sideways = (items, dialog) => {
    const out = new Map();
    for (const { el, box } of items) {
      if (!out.has(el) && past(box) > 2 && !excused(el)) out.set(el, sticksOut(el, describe(el), past(box)));
    }
    return whole(dialog, [...out.keys()]).concat([...out.values()]);
  };

  const inSentence = (el) => el.matches('a[href], [role="link"]') && style(el).display === 'inline' &&
    [...el.parentElement.childNodes].some((node) => node.nodeType === 3 && /\p{L}/u.test(node.textContent));
  const targets = (found) => found.flatMap(({ el, show, box }) => {
    if ((box.width >= 43.5 && box.height >= 43.5) || inSentence(el)) return [];
    const what = describe(show);
    const size = Math.round(box.width) + ' x ' + Math.round(box.height);
    const text = 'target under 44 px: ' + what + ' is ' + size;
    return [{ el: show, key: 'target ' + what, text, weight: -box.width * box.height }];
  });

  // The box that hides part of this text, if one does: more than 2 px sideways or a quarter of the font in height.
  const hider = (el, box, size) => {
    let across = true;
    let down = true;
    for (let up = el; up && up !== document.body && up !== document.documentElement; ) {
      const css = style(up);
      if (truncates(css)) return null;
      const left = rect(up).left + up.clientLeft;
      const top = rect(up).top + up.clientTop;
      const wide = Math.max(left - box.left, box.right - left - up.clientWidth);
      const high = Math.max(top - box.top, box.bottom - top - up.clientHeight);
      if (css.display !== 'inline') {
        if (across && /hidden|clip/.test(css.overflowX) && wide > 2) return up;
        if (down && /hidden|clip/.test(css.overflowY) && high > size / 4) return up;
      }
      // What a scroll frame holds can be scrolled to.
      across = across && !/auto|scroll/.test(css.overflowX);
      down = down && !/auto|scroll/.test(css.overflowY);
      if (css.position === 'fixed') return null;
      up = css.position === 'absolute' ? up.offsetParent : up.parentElement;
    }
    return null;
  };
  const cutOff = (found) => found.flatMap(({ el, lines }) => {
    const box = hider(el, union(lines()), parseFloat(style(el).fontSize));
    if (!box) return [];
    const text = 'text cut off: ' + describe(box);
    return [{ el: box, key: text, text, weight: 0 }];
  });

  const sized = (root) => [...new Set([...texts(root).map((text) => text.el), ...root.querySelectorAll(FIELDS)])]
    .filter(visible);
  const fontSize = (el) => parseFloat(style(el).fontSize);
  // Against normal text at half the width: the same element, or the one with the same description after a new render.
  const tooSmall = (root) => sized(root).flatMap((el) => {
    const what = describe(el);
    const normal = sizes.get(el) ?? sizes.get(what);
    const size = fontSize(el);
    if (normal === undefined || size >= normal * 1.5 - 0.01) return [];
    const text = 'text does not grow: ' + what + ' stays ' + Math.round(size) + ' px';
    return [{ el, key: 'grow ' + what, text, weight: -size }];
  });

  const keepingScroll = (el, look) => {
    const chain = [];
    for (let up = el; up; up = up.parentElement) chain.push([up, up.scrollLeft, up.scrollTop]);
    const found = look();
    for (const [up, left, top] of chain) up.scrollTo({ left, top, behavior: 'instant' });
    return found;
  };
  // What a click in the middle of this box would hit, when that is something fixed or sticky over the element.
  const cover = (item, box) => {
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    if (!hit || item.hosts.some((host) => host.contains(hit) || hit.contains(host))) return null;
    let named = null;
    for (let up = hit; up && !up.contains(item.el); up = up.parentElement) {
      named = named || (up.id ? up : null);
      if (/fixed|sticky/.test(style(up).position)) return named || up;
    }
    return null;
  };
  const under = (kind, verb, el, over) => {
    const text = kind + ': ' + describe(el) + ' ' + verb + ' under ' + describe(over);
    return { el, key: text, text, weight: 0 };
  };
  // Sideways to the middle too, or a cell stays under a sticky column that the user can scroll it free of.
  const centre = (el) => el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
  const hiddenControls = (found) => found.flatMap((item) => keepingScroll(item.show, () => {
    centre(item.show);
    const over = cover(item, rect(item.show));
    return over ? [under('hidden', 'lies', item.show, over)] : [];
  }));
  // The first line itself to the middle, also of a tall text or a wide cell: in every frame around it that scrolls,
  // then in the window.
  const lineToMiddle = (el, lines) => {
    const by = () => {
      const first = lines()[0];
      const left = first.left + first.width / 2 - screenWidth() / 2;
      return { left, top: first.top + first.height / 2 - window.innerHeight / 2, behavior: 'instant' };
    };
    for (let up = el; up && up !== document.documentElement; up = up.parentElement) {
      if (/auto|scroll/.test(style(up).overflow)) up.scrollBy(by());
    }
    window.scrollBy(by());
  };
  const hiddenTexts = (found) => found.flatMap(({ el, lines }) => keepingScroll(el, () => {
    centre(el);
    lineToMiddle(el, lines);
    const over = cover({ el, hosts: [el] }, lines()[0]);
    return over ? [under('hidden', 'lies', el, over)] : [];
  }));

  // The control at the top or bottom edge, then the focus: the browser scrolls it free only as far as the page asks.
  const focusAt = (item, edge) => keepingScroll(item.show, () => {
    document.activeElement?.blur();
    centre(item.show);
    const box = rect(item.show);
    window.scrollBy({ top: edge === 'top' ? box.top : box.bottom - window.innerHeight, behavior: 'instant' });
    item.el.focus();
    if (document.activeElement !== item.el) return notTaken(item);
    const over = cover(item, rect(item.show));
    return over ? [under('focus hidden', 'stays', item.show, over)] : [];
  });
  // Only a fault where the control has a tab stop and nothing else took the focus over: that one is judged itself.
  const notTaken = ({ el, show }) => {
    const passedOn = document.activeElement && document.activeElement !== document.body;
    const stop = el.isConnected && el.tabIndex >= 0 && el.checkVisibility({ visibilityProperty: true });
    // Leaving another field may have disabled it since the list was made.
    if (passedOn || !stop || el.matches(':disabled')) return [];
    const what = describe(show);
    const text = 'focus not taken: ' + what + ' does not take the focus';
    return [{ el: show, key: 'focus not taken ' + what, text, weight: 0 }];
  };

  // One entry per fault with the heaviest weight, and how many elements it stands for.
  const tally = (faults) => {
    const found = new Map();
    for (const { el, ...fault } of faults) {
      const known = found.get(fault.key) || { ...fault, elements: new Set() };
      if (fault.weight > known.weight) Object.assign(known, fault);
      known.elements.add(el);
      found.set(fault.key, known);
    }
    return [...found.values()].map(({ elements, ...fault }) => ({ ...fault, count: elements.size }));
  };

  window.__screenCheck = {
    hideSwitcher: () => { document.adoptedStyleSheets = [...document.adoptedStyleSheets, switcher]; },
    showSwitcher: () => { document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== switcher); },
    remember: () => {
      sizes.clear();
      for (const el of sized(modal() || document.body)) {
        sizes.set(el, fontSize(el));
        sizes.set(describe(el), fontSize(el));
      }
    },
    layout: (large) => {
      const dialog = modal();
      const root = dialog || document.body;
      const found = controls(root);
      const words = texts(root);
      const boxes = found.map(({ show }) => ({ el: show, box: rect(show) }))
        .concat(words.map(({ el, lines }) => ({ el, box: union(lines()) })));
      // Everything that only reads comes before the looks that scroll.
      const read = [...sideways(boxes, dialog), ...targets(found), ...cutOff(words), ...(large ? tooSmall(root) : [])];
      return tally([...read, ...hiddenControls(found), ...hiddenTexts(words)]);
    },
    focus: () => {
      const found = controls(modal() || document.body).filter(({ el }) => !el.matches(':disabled'));
      const faults = found.flatMap((item) => [...focusAt(item, 'top'), ...focusAt(item, 'bottom')]);
      document.activeElement?.blur();
      return tally(faults);
    },
  };
})()`;
