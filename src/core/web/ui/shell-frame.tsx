import { createContext, useContext, useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { useUiTexts } from './ui-language.tsx';
import type { BuildInfo } from '../lib/api-client.ts';
import { cn } from './cn.ts';
import type { MenuItem } from './dropdown-menu.tsx';
import { OfflineNotice } from './offline-notice.tsx';
import type { NavItem } from './sidebar.tsx';

// The frame under every shell (spec schillen): skip link as the first Tab stop, exactly one main with the target of the
// skip link, focus to the h1 after a route change and on a mount after a screen was already shown, OfflineNotice
// exactly once above main, the light theme when printing and the print rules. The frame sets no layout: the shell
// provides the layout classes (className) and fills the slots. ToastProvider renders the toasts, not the frame.

const MAIN_ID = 'inhoud';

// --- First display of the document ------------------------------------------------------------------------------------
// ShellSessionProvider (around the router, src/web/main.tsx) tracks whether a screen has been shown yet. Not the
// provider sets that, but the first screen itself (ShellFrame and CenteredCard via useMarkScreenShown): that way a
// guard that loads the session async does not count as a display. Inside a frame useMarkScreenShown does nothing:
// effects of children run before those of the parent, so a CenteredCard in a shell would otherwise set the ref before
// the frame reads it.
const ShellSessionContext = createContext<RefObject<boolean> | null>(null);
const InsideFrameContext = createContext(false);

/** @purpose Remembers whether a first screen was shown, so focus moves on later ones. Also: route focus, app root wrapper. */
export function ShellSessionProvider({ children }: { readonly children: ReactNode }) {
  const shown = useRef(false);
  return <ShellSessionContext.Provider value={shown}>{children}</ShellSessionContext.Provider>;
}

// True inside a ShellFrame. The frame renders exactly one main; a screen that would render a main itself (RouteError,
// NotFound, CenteredCard) renders a div inside a frame.
export function useInsideFrame(): boolean {
  return useContext(InsideFrameContext);
}

// Marks that a screen has been shown. enabled=false (CenteredCard preview), inside a frame or without a provider:
// nothing.
export function useMarkScreenShown(enabled = true): void {
  const session = useContext(ShellSessionContext);
  const inside = useContext(InsideFrameContext);
  useEffect(() => {
    if (!enabled || inside || session === null) return;
    session.current = true;
  }, [enabled, inside, session]);
}

// --- Focus to the h1 ---------------------------------------------------------------------------------------------------
// main and the h1 get focus without a focus ring: not interactive and not reachable with Tab (deliberate exception to
// the rule "focusring nooit uit"); the screen reader announces the location. routeKey changes only once the new screen
// has rendered (resolvedLocation), but a screen can show its h1 later (lazy part, Suspense): then we wait until there
// is an h1 in main, and after HEADING_WAIT_MS without an h1 the focus goes to main. After the render, so a closing menu
// returns its focus first.
const HEADING_WAIT_MS = 2000;

// A visible h1: while a lazy route loads, React Suspense hides the old screen with an inline
// display: none and its h1 stays in the DOM; focus() on a hidden element does nothing.
function isHiddenWithin(element: HTMLElement, main: HTMLElement): boolean {
  for (let node: HTMLElement | null = element; node !== null && node !== main; node = node.parentElement) {
    if (node.hidden || node.style.display === 'none') return true;
  }
  return false;
}

function focusVisibleHeading(main: HTMLElement): boolean {
  const heading = [...main.querySelectorAll<HTMLElement>('h1')].find((element) => !isHiddenWithin(element, main));
  heading?.focus();
  return heading !== undefined && document.activeElement === heading;
}

// Is the focus lost (on body, or on an element that just left the DOM)? Then the focus may go back to the h1; if it is
// anywhere else, the user moved it and we leave it alone.
function focusLost(): boolean {
  const active = document.activeElement;
  return active === null || active === document.body || !active.isConnected;
}

function focusHeadingWhenPresent(main: HTMLElement): () => void {
  let focused = false;
  // Until HEADING_WAIT_MS: a lazy screen can still replace its h1 (render again), and then the focused node disappears.
  const attempt = () => {
    if (focused && !focusLost()) return;
    if (focusVisibleHeading(main)) focused = true;
  };
  // From the first Tab or press after that, the user decides where the focus is: a focus lost later (Tab past the last
  // control, a pressed button that disappears) no longer goes back to the h1. A touch that only scrolls counts as a press.
  const handleUserMove = (event: Event) => {
    if (focused && !(event instanceof KeyboardEvent && event.key !== 'Tab')) stop();
  };
  document.addEventListener('keydown', handleUserMove, true);
  document.addEventListener('pointerdown', handleUserMove, true);
  const observer = new MutationObserver(attempt);
  const frame = requestAnimationFrame(() => {
    attempt();
    observer.observe(main, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'hidden'] });
  });
  const timer = setTimeout(() => {
    stop();
    attempt();
    if (!focused) main.focus();
  }, HEADING_WAIT_MS);
  function stop() {
    cancelAnimationFrame(frame);
    observer.disconnect();
    clearTimeout(timer);
    document.removeEventListener('keydown', handleUserMove, true);
    document.removeEventListener('pointerdown', handleUserMove, true);
  }
  return stop;
}

// On mount: the focus to the h1, except on the first display of the document. The decision is made in the first effect
// run and is then kept in its own ref; every run (also the extra run of StrictMode) carries out that decision with its
// own cleanup. So the second run does not move the focus on the first screen, and the cleanup of the first run does not
// cancel the focus on a later mount. Without a provider: no focus on mount.
function useFocusOnMount(mainRef: RefObject<HTMLElement | null>) {
  const session = useContext(ShellSessionContext);
  const decision = useRef<boolean | null>(null);
  useEffect(() => {
    decision.current ??= session?.current === true;
    const main = mainRef.current;
    return decision.current && main !== null ? focusHeadingWhenPresent(main) : undefined;
  }, [session, mainRef]);
}

function useFocusOnRouteChange(mainRef: RefObject<HTMLElement | null>, routeKey: string | undefined) {
  const previous = useRef(routeKey);
  useEffect(() => {
    if (previous.current === routeKey) return;
    previous.current = routeKey;
    const main = mainRef.current;
    return main === null ? undefined : focusHeadingWhenPresent(main);
  }, [mainRef, routeKey]);
}

// --- Printing ----------------------------------------------------------------------------------------------------------
// Printing in light colours: on beforeprint temporarily data-theme="light", on afterprint (or unmount while printing)
// the previous theme back. Without setTheme: the stored choice in localStorage stays (spec offline-en-print, OV-1).
function usePrintInLightTheme() {
  useEffect(() => {
    const root = document.documentElement;
    let saved: { readonly theme: string | null } | null = null;
    const handleBeforePrint = () => {
      if (saved !== null) return;
      saved = { theme: root.getAttribute('data-theme') };
      root.setAttribute('data-theme', 'light');
    };
    const handleAfterPrint = () => {
      if (saved === null) return;
      if (saved.theme === null) root.removeAttribute('data-theme');
      else root.setAttribute('data-theme', saved.theme);
      saved = null;
    };
    window.addEventListener('beforeprint', handleBeforePrint);
    window.addEventListener('afterprint', handleAfterPrint);
    return () => {
      handleAfterPrint();
      window.removeEventListener('beforeprint', handleBeforePrint);
      window.removeEventListener('afterprint', handleAfterPrint);
    };
  }, []);
}

// --- The frame ---------------------------------------------------------------------------------------------------------
interface ShellFrameProps {
  // The bar above the content (Topbar); hidden when printing.
  readonly header: ReactNode;
  // Navigation outside the bar and the column, e.g. the menu sheet for narrow screens; null without navigation.
  readonly nav: ReactNode;
  // Optional column next to the content, e.g. <aside> with the Sidebar; hidden when printing.
  readonly aside?: ReactNode;
  // Puts aside and header together in one column before the content (spec schillen, part C): from md it stays in view and
  // is as high as the window, in a window lower than 40rem it scrolls as a whole. Narrower, the header is the bar above
  // the content. The header is rendered once and stands outside aside, so it stays the banner.
  readonly headerInColumn?: boolean;
  // Layout classes of the outer container (grid or flex); the frame only adds print:block.
  readonly className?: string;
  // Changes on every route change (e.g. the path); the focus then moves to the h1 of the new screen (WCAG 2.4.3).
  readonly routeKey?: string | undefined;
  // Version and build of the server for the footer below main (spec release-versie); without it no footer.
  readonly buildInfo?: BuildInfo | undefined;
  readonly children: ReactNode;
}

/** @purpose Base under every layout: skip link, main landmark, focus on route change. Also: page frame, custom shell, accessibility. */
export function ShellFrame(props: ShellFrameProps) {
  const { header, nav, aside, headerInColumn = false, className, routeKey, buildInfo, children } = props;
  const mainRef = useRef<HTMLElement>(null);
  // Order matters: first read whether a screen was already shown, then mark that this frame is now shown.
  useFocusOnMount(mainRef);
  useMarkScreenShown();
  useFocusOnRouteChange(mainRef, routeKey);
  usePrintInLightTheme();
  const uiTexts = useUiTexts();

  return (
    <InsideFrameContext.Provider value={true}>
      <div className={cn('min-h-dvh', className, 'print:block')}>
        {/* First Tab stop (WCAG 2.4.1): past navigation and bar straight to the content. Visible only with focus. */}
        {/* Without a fragment in the URL or an extra history step: the click itself moves the focus to main. */}
        <a
          href={`#${MAIN_ID}`}
          onClick={(event) => {
            event.preventDefault();
            mainRef.current?.focus();
          }}
          className="sr-only rounded-md bg-background text-sm text-foreground focus:not-sr-only focus:fixed focus:start-2 focus:top-2 focus:z-toast focus:inline-flex focus:min-h-control focus:items-center focus:px-3 focus:ring-2 focus:ring-ring print:hidden"
        >
          {uiTexts.skipToContent}
        </a>
        {headerInColumn ? (
          <div className="md:sticky md:top-0 md:z-dropdown md:flex md:h-dvh md:flex-col md:overflow-y-auto md:border-shell-e md:bg-sidebar print:hidden">
            {aside}
            {header}
          </div>
        ) : (
          aside
        )}
        {/* The room of the bottom menu at the end, so content and footer stop above it; 0 without one. */}
        <div className="flex min-w-0 flex-1 flex-col pb-bottom-menu">
          {headerInColumn ? null : header}
          {/* In the flow, not fixed or sticky: the notice pushes the content down and covers nothing. When empty
              (online) the wrapper takes no space. */}
          <div className="px-shell-content pt-shell-content empty:hidden md:px-shell-content-wide print:hidden">
            <OfflineNotice />
          </div>
          <main
            ref={mainRef}
            id={MAIN_ID}
            tabIndex={-1}
            className="mx-auto w-full max-w-shell-main min-w-0 flex-1 p-shell-content focus:outline-none md:p-shell-content-wide print:max-w-none print:p-0"
          >
            {children}
          </main>
          {/* The footer (spec release-versie): small and muted, "Versie x.y.z", with a build " · build <7 tekens>". */}
          {buildInfo === undefined ? null : (
            <footer className="px-shell-content pb-shell-content text-sm text-muted-foreground md:px-shell-content-wide print:hidden">
              {uiTexts.buildInfo(buildInfo.version, buildInfo.build?.slice(0, 7))}
            </footer>
          )}
        </div>
        {nav}
      </div>
    </InsideFrameContext.Provider>
  );
}

// The props of every shell on the frame (SidebarShell, TopbarShell, a custom shell of the app).
export interface ShellProps {
  readonly nav: readonly NavItem<string>[];
  readonly userName: string;
  readonly menuItems: readonly MenuItem[];
  // The name of the app: at the top of the side menu, at the start of the top bar.
  readonly appName?: string;
  // Where a click on the name leads; without it '/'.
  readonly homeHref?: string;
  // In the top bar, before the profile menu (e.g. <ThemeToggle />). Hidden while the side menu is collapsed.
  readonly topbarActions?: ReactNode;
  // Changes on every route change (e.g. the path); the focus then moves to the h1 of the new screen (WCAG 2.4.3).
  readonly routeKey?: string | undefined;
  // Version and build for the footer; the shell passes it on to ShellFrame (spec release-versie).
  readonly buildInfo?: BuildInfo | undefined;
  readonly children: ReactNode;
}
