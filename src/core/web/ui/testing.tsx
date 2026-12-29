import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode, createElement, type ComponentType, type ReactNode } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import { uiTexts } from '../copy/ui.ts';
import { CenteredCard } from './centered-card.tsx';
import { PageHeader } from './page-header.tsx';
import { ShellSessionProvider } from './shell-frame.tsx';
import { ToastProvider } from './toast.tsx';

// Only for test files (dependency-cruiser: testing-alleen-in-tests): the contract test of a shell (spec schillen).
// shellContract(Schil, opties) demands what ShellFrame guarantees: one main; the skip link is the first Tab stop and
// moves the focus to main; after a change of routeKey, and on a mount after the document already showed a screen, the
// focus is on the h1; on the first display the shell does not move the focus, not even under StrictMode; OfflineNotice
// is there exactly once; the shell renders no toasts (no [data-toaster] inside the shell); when printing, navigation
// and bar are hidden. The suite tests both without ShellSessionProvider and with it (first display and a previously
// shown screen). The first argument is the component itself, so a check can see statically which shell a suite tests.

interface ContractShellProps {
  readonly routeKey?: string | undefined;
  readonly children: ReactNode;
}

export interface ShellContractOptions<Props extends ContractShellProps> {
  // The props of the shell, without children and routeKey (the suite sets those).
  readonly props: Omit<Props, 'children' | 'routeKey'>;
}

interface Setup {
  readonly session?: boolean;
  readonly strict?: boolean;
}

const nextFrame = async () => {
  await act(async () => {
    await new Promise((resolve) => requestAnimationFrame(resolve));
  });
};

// NavLink and the menu "Meer" read the router; an in-memory router without routes is enough. One per test, so a
// rerender keeps the same router.
const testRouter = () =>
  createRouter({ routeTree: createRootRoute(), history: createMemoryHistory({ initialEntries: ['/'] }) });
let router = testRouter();

function wrap(node: ReactNode, { session = false, strict = false }: Setup): ReactNode {
  const inner = (
    <RouterContextProvider router={router}>
      {session ? <ShellSessionProvider>{node}</ShellSessionProvider> : node}
    </RouterContextProvider>
  );
  const withToasts = <ToastProvider>{inner}</ToastProvider>;
  return strict ? <StrictMode>{withToasts}</StrictMode> : withToasts;
}

// The outermost node of the shell: the ancestor of main directly below the container of render().
function shellRoot(container: HTMLElement): Element {
  let node: Element = screen.getByRole('main');
  while (node.parentElement !== null && node.parentElement !== container) node = node.parentElement;
  return node;
}

function hiddenInPrint(element: Element, root: Element): boolean {
  for (let node: Element | null = element; node !== null; node = node === root ? null : node.parentElement) {
    if (node.classList.contains('print:hidden')) return true;
  }
  return false;
}

// One case of the contract test: a name and a run that throws on a violation. The caller cleans up after each case
// (cleanup, vi.restoreAllMocks); shellContract does that in afterEach.
export interface ShellContractCase {
  readonly name: string;
  readonly run: () => Promise<void>;
}

// Internal: a case may be synchronous; shellContractCases turns it into a Promise.
interface TestCase {
  readonly name: string;
  readonly run: () => void | Promise<void>;
}

type ShellFactory = (routeKey: string, title: string) => ReactNode;

// The cases of the contract test on their own (spec schillen, AC-10): so a test can check that a broken shell fails the
// suite. shellContract registers exactly these cases as tests.
export function shellContractCases<Props extends ContractShellProps>(
  Shell: ComponentType<Props>,
  options: ShellContractOptions<Props>,
): readonly ShellContractCase[] {
  const shell: ShellFactory = (routeKey, title) =>
    createElement(
      Shell,
      unsafeCast<Props>(
        { ...options.props, routeKey, children: <PageHeader title={title} /> },
        'props without children and routeKey plus those two together form the props of the shell',
      ),
    );
  // With buildInfo (spec release-versie): the shell must pass it on to ShellFrame, even if its props do not name it.
  const withBuild: ShellFactory = (routeKey, title) =>
    createElement(
      Shell,
      unsafeCast<Props>(
        { ...options.props, routeKey, buildInfo: CONTRACT_BUILD_INFO, children: <PageHeader title={title} /> },
        'the props of the shell plus buildInfo from ShellProps; a shell that does not pass it on fails on the footer',
      ),
    );
  // Every case with its own router, also outside shellContract.
  return [...structureCases(shell), ...focusCases(shell), ...buildCases(withBuild)].map((testCase) => ({
    name: testCase.name,
    run: async () => {
      router = testRouter();
      await testCase.run();
    },
  }));
}

export function shellContract<Props extends ContractShellProps>(
  Shell: ComponentType<Props>,
  options: ShellContractOptions<Props>,
): void {
  describe(`shellContract: ${Shell.displayName ?? Shell.name}`, () => {
    afterEach(() => {
      cleanup();
      vi.restoreAllMocks();
    });
    for (const testCase of shellContractCases(Shell, options)) test(testCase.name, testCase.run);
  });
}

const CONTRACT_BUILD_INFO = { version: '9.8.7', build: 'abc1234' } as const;

// Spec release-versie: the footer with version and build sits below the shell, outside main, and is hidden when
// printing.
function buildCases(shell: ShellFactory): TestCase[] {
  return [
    {
      name: 'with buildInfo the footer is there with version and build, outside main and hidden when printing',
      run: () => {
        const { container } = render(wrap(shell('/', 'Dashboard'), {}));
        const footer = screen.getByRole('contentinfo');
        expect(footer.textContent).toBe(uiTexts.buildInfo(CONTRACT_BUILD_INFO.version, CONTRACT_BUILD_INFO.build));
        expect(screen.getByRole('main').contains(footer)).toBe(false);
        expect(hiddenInPrint(footer, shellRoot(container))).toBe(true);
      },
    },
  ];
}

function structureCases(shell: ShellFactory): TestCase[] {
  return [
    {
      name: 'exactly one main; the skip link is the first Tab stop and moves the focus to main',
      run: () => {
        const { container } = render(wrap(shell('/', 'Home'), {}));
        expect(screen.getAllByRole('main')).toHaveLength(1);
        const first = container.querySelector('a, button, input, select, textarea, [tabindex]:not([tabindex="-1"])');
        expect(first?.textContent).toBe(uiTexts.skipToContent);
        if (!(first instanceof HTMLElement)) throw new Error('no focusable element');
        fireEvent.click(first);
        expect(document.activeElement).toBe(screen.getByRole('main'));
      },
    },
    {
      name: 'OfflineNotice is there exactly once',
      run: () => {
        vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
        render(wrap(shell('/', 'Home'), {}));
        act(() => {
          window.dispatchEvent(new Event('offline'));
        });
        expect(screen.getAllByText(uiTexts.offline)).toHaveLength(1);
      },
    },
    {
      name: 'the shell renders no notices: no [data-toaster] inside the shell',
      run: () => {
        const { container } = render(wrap(shell('/', 'Home'), {}));
        expect(shellRoot(container).querySelector('[data-toaster]')).toBeNull();
        expect(container.querySelectorAll('[data-toaster]')).toHaveLength(1);
      },
    },
    {
      name: 'when printing, skip link, navigation and bar are hidden',
      run: () => {
        const { container } = render(wrap(shell('/', 'Home'), {}));
        const root = shellRoot(container);
        const parts = [
          screen.getByRole('link', { name: uiTexts.skipToContent }),
          ...root.querySelectorAll('header, nav, aside'),
        ];
        expect(root.querySelector('header')).not.toBeNull();
        expect(parts.filter((part) => !hiddenInPrint(part, root)).map((part) => part.outerHTML)).toStrictEqual([]);
      },
    },
  ];
}

function focusCases(shell: ShellFactory): TestCase[] {
  return [
    {
      name: 'after a change of routeKey the focus is on the h1; not on the first screen (without a provider)',
      run: async () => {
        const { rerender } = render(wrap(shell('/', 'Home'), {}));
        await nextFrame();
        expect(document.activeElement).toBe(document.body);
        rerender(wrap(shell('/b', 'Later'), {}));
        await nextFrame();
        expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Later' }));
      },
    },
    {
      name: 'first render under StrictMode with ShellSessionProvider: the focus stays on body',
      run: async () => {
        render(wrap(shell('/', 'Home'), { session: true, strict: true }));
        await nextFrame();
        await nextFrame();
        expect(document.activeElement).toBe(document.body);
      },
    },
    {
      name: 'mount after the document already showed a screen (StrictMode): the focus is on the h1',
      run: async () => {
        const setup = { session: true, strict: true };
        const { rerender } = render(wrap(<CenteredCard title="Sign in">form</CenteredCard>, setup));
        await nextFrame();
        rerender(wrap(shell('/', 'Dashboard'), setup));
        await nextFrame();
        await nextFrame();
        expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Dashboard' }));
      },
    },
  ];
}
