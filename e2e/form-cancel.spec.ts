import { expect, test, type Locator, type Page } from '@playwright/test';
import { accountPaths } from '../src/shared/account.ts';
import { copy } from '../src/web/copy/ui.ts';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { signIn } from './support/eigen-account.ts';
import { coreTexts } from './support/language.ts';

// Cancel in a form (R-WEB-04, src/core/web/ui/form.tsx): a form validates on leaving a field, and the error text moves
// the buttons. The invite dialog is the example; every form with a secondaryAction gets this from <Form>, and every
// dialog its close button from <Dialog>.

async function openDialog(page: Page) {
  await signIn(page, await createAccount('admin', { totp: true }));
  await page.goto(accountPaths.accounts);
  await page.getByRole('button', { name: copy.accounts.invite, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: copy.inviteDialog.title, exact: true });
  const name = dialog.getByLabel(copy.inviteDialog.name, { exact: true });
  await name.focus();
  return { dialog, name, cancel: dialog.getByRole('button', { name: copy.inviteDialog.cancel, exact: true }) };
}

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

// Presses on an edge of the button: the error text moves it by less than its height, so a click in the middle still hits.
async function clickEdge(page: Page, button: Locator, edge: 'top' | 'bottom'): Promise<void> {
  const box = await button.boundingBox();
  if (box === null) throw new Error('the button is not on the screen');
  await page.mouse.move(box.x + box.width / 2, edge === 'top' ? box.y + 4 : box.y + box.height - 4);
  await page.mouse.down();
  // Two frames: a person holds the button longer than the validation and the new layout take.
  await page.evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
  await page.mouse.up();
}

for (const width of [1280, 375]) {
  test.describe(`${String(width)} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('one mouse click on cancel closes the invite dialog while an empty required field has focus', async ({
      page,
    }) => {
      const { dialog, cancel } = await openDialog(page);
      await clickEdge(page, cancel, 'top');
      await expect(dialog).toBeHidden();
      await expect(page.getByRole('button', { name: copy.accounts.invite, exact: true })).toBeFocused();
    });

    // The dialog is centred: as it grows, its header moves up and its buttons move down.
    test('one mouse click on the close button closes the invite dialog while an empty required field has focus', async ({
      page,
    }) => {
      const { dialog } = await openDialog(page);
      await clickEdge(page, dialog.getByRole('button', { name: coreTexts.close, exact: true }), 'bottom');
      await expect(dialog).toBeHidden();
    });
  });
}

test('leaving a required field with Tab still shows its error', async ({ page }) => {
  const { name } = await openDialog(page);
  await expect(name).toHaveAttribute('aria-invalid', 'false');
  await page.keyboard.press('Tab');
  await expect(name).toHaveAttribute('aria-invalid', 'true');
});

test('cancel still works with the keyboard', async ({ page }) => {
  const { dialog, cancel } = await openDialog(page);
  await cancel.focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
});
