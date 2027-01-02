import { Bell } from 'lucide-react';
import { useState } from 'react';
import { z } from 'zod';
import { ApiError } from '#core/web/lib/api-client.ts';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  Dialog,
  DropdownMenu,
  Form,
  FormField,
  Input,
  ListToolbar,
  Notice,
  PageHeader,
  QrCode,
  Section,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useToast,
  useZodForm,
} from '#web/ui/kit.ts';

// Example sections that have no file of their own; the tab where they are is chosen by section-panels.tsx (spec
// designsystem-toolbox). Sample data only and no API calls (spec design-system/AC-10).

const example = z.object({
  name: z.string().min(1, 'Enter a name.'),
  email: z.email('Enter a valid email address.'),
  role: z.enum(['user', 'admin']),
});

function FormExample() {
  const form = useZodForm(example, { name: '', email: '', role: 'user' });
  return (
    <Form form={form} onSubmit={() => Promise.resolve()} submitLabel="Send">
      <FormField form={form} name="name" label="Name">
        {(field) => <Input {...field} autoComplete="name" />}
      </FormField>
      <FormField form={form} name="email" label="Email address" description="We send an invitation here.">
        {(field) => <Input {...field} type="email" autoComplete="email" />}
      </FormField>
      <FormField form={form} name="role" label="Role">
        {(field) => (
          <Select
            {...field}
            options={[
              { value: 'user', label: 'User' },
              { value: 'admin', label: 'Administrator' },
            ]}
          />
        )}
      </FormField>
    </Form>
  );
}

// Example with an action that takes a moment (like a mutation): while busy the dialog does not close, afterwards a
// status.
const EXAMPLE_ACTION_MS = 1500;

// "Let confirmation fail" shows the error in the dialog (prop error, with error reference); after Cancel and reopening it is gone.
function ConfirmDialogExample() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [failing, setFailing] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-4">
      <Button
        variant="destructive"
        onClick={() => {
          setDone(false);
          setFailing(false);
          setOpen(true);
        }}
      >
        Block account
      </Button>
      <Button
        variant="outline"
        onClick={() => {
          setDone(false);
          setFailing(true);
          setOpen(true);
        }}
      >
        Let confirmation fail
      </Button>
      {done ? <p role="status">Blocked (example)</p> : null}
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Block account?"
        description="An example: the focus is on Cancel, the action is red."
        confirmLabel="Block"
        busy={busy}
        error={error}
        onConfirm={() => {
          setBusy(true);
          setError(null);
          setTimeout(() => {
            setBusy(false);
            if (failing) {
              setError(new ApiError('INTERNAL_ERROR', 500, 'example-ref-1'));
              return;
            }
            setOpen(false);
            setDone(true);
          }, EXAMPLE_ACTION_MS);
        }}
      />
    </div>
  );
}

const EXAMPLE_ROLES = [
  { value: '', label: 'All roles' },
  { value: 'user', label: 'User' },
  { value: 'admin', label: 'Administrator' },
];
const EXAMPLE_SORTS = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'name-asc', label: 'Name A–Z' },
  { value: 'name-desc', label: 'Name Z–A' },
];

// Local state instead of search params: the catalogue has no list and no API. On a real page this is in useListSearch.
function ListToolbarExample() {
  const [query, setQuery] = useState('');
  const [role, setRole] = useState('');
  const [sort, setSort] = useState('newest');
  const roleLabel = role === '' ? 'all' : (EXAMPLE_ROLES.find((option) => option.value === role)?.label ?? role);
  const sortLabel = EXAMPLE_SORTS.find((option) => option.value === sort)?.label ?? sort;
  return (
    <div className="flex flex-col gap-4">
      <ListToolbar
        searchLabel="Search"
        searchHint="Search by name or email address."
        query={query}
        onQueryChange={setQuery}
        filters={[{ id: 'rol', label: 'Role', value: role, options: EXAMPLE_ROLES, onChange: setRole }]}
        sortLabel="Sort"
        sort={sort}
        sortOptions={EXAMPLE_SORTS}
        onSortChange={setSort}
        onClear={() => {
          setQuery('');
          setRole('');
        }}
      />
      <p role="status">{`Search: ${query === '' ? 'none' : query}; role: ${roleLabel}; sorting: ${sortLabel}`}</p>
    </div>
  );
}

// A search term that is too short: type one letter to see the error below the field.
function ListToolbarErrorExample() {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('newest');
  return (
    <ListToolbar
      searchLabel="Find"
      query={query}
      onQueryChange={setQuery}
      searchError={query.trim().length === 1 ? 'Type at least 2 letters.' : undefined}
      sortLabel="Order"
      sort={sort}
      sortOptions={EXAMPLE_SORTS}
      onSortChange={setSort}
      onClear={() => {
        setQuery('');
      }}
    />
  );
}

function DialogExample() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          setOpen(true);
        }}
      >
        Open dialog
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Invite account"
        description="An example of a dialog with buttons."
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => {
                setOpen(false);
              }}
            >
              Cancel
            </Button>
            <Button
              onClick={() => {
                setOpen(false);
              }}
            >
              Confirm
            </Button>
          </>
        }
      >
        <p>The content of the dialog.</p>
      </Dialog>
    </>
  );
}

function ToastExample() {
  const toast = useToast();
  return (
    <div className="flex flex-wrap gap-3">
      <Button
        variant="outline"
        onClick={() => {
          toast.success('Change saved.');
        }}
      >
        Show success toast
      </Button>
      <Button
        variant="outline"
        onClick={() => {
          toast.error('Could not save. Try again later.');
        }}
      >
        Show error toast
      </Button>
      <Button
        variant="outline"
        onClick={() => {
          toast.clear();
        }}
      >
        Clear notifications
      </Button>
    </div>
  );
}

export function LayoutSection() {
  return (
    <Section
      id="example-layout"
      title="Navigation and layout"
      description="The main menu, profile menu and theme switch around this page are the real components; on a phone the main menu stands at the bottom, and where it does not show Open menu opens it."
      framed
    >
      <p>Providers work through the examples in the other tabs.</p>
    </Section>
  );
}

export function ButtonSection() {
  return (
    <Section
      id="example-button"
      title="Button"
      description="For an action. One primary per screen; destructive only for something that cannot be undone."
      framed
    >
      <div className="flex flex-wrap gap-3">
        <Button variant="primary" size="md">
          primary
        </Button>
        <Button variant="secondary">secondary</Button>
        <Button variant="outline">outline</Button>
        <Button variant="ghost">ghost</Button>
        <Button variant="destructive">destructive</Button>
        <Button disabled>Disabled</Button>
        <Button size="icon" variant="outline" aria-label="Notifications">
          <Bell aria-hidden="true" />
        </Button>
      </div>
    </Section>
  );
}

export function FormSection() {
  return (
    <Section
      title="Form, Field and Input"
      description="Every form goes through Form; Field gives the label, explanation and error message."
      framed
    >
      <div className="max-w-sm">
        <FormExample />
      </div>
    </Section>
  );
}

export function PageHeaderSection() {
  return (
    <Section
      id="example-header"
      title="PageHeader"
      description="The header of every page, with title and main action."
      framed
    >
      <PageHeader title="Accounts" preview actions={<Button>Invite account</Button>} />
    </Section>
  );
}

export function NoticeSection() {
  return (
    <Section id="example-notice" title="Notice" description="A notice that stays on the page, in four tones." framed>
      <Notice>Invitation sent to anna@example.test.</Notice>
      <Notice tone="error">Something went wrong. Try again later.</Notice>
      <Notice tone="success">Changes saved.</Notice>
      <Notice tone="warning">Your session expires in 5 minutes.</Notice>
    </Section>
  );
}

export function ToastSection() {
  return (
    <Section
      id="example-toast"
      title="Toast"
      description="A short confirmation after an action, which disappears by itself."
      framed
    >
      <ToastExample />
    </Section>
  );
}

export function TableSection() {
  return (
    <Section id="example-table" title="Table" description="A simple table with fixed rows." framed>
      <Table label="Example table">
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Email address</TableHead>
            <TableHead>Role</TableHead>
            <TableHead>Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>Anna Vaughan</TableCell>
            <TableCell>anna@example.test</TableCell>
            <TableCell>Administrator</TableCell>
            <TableCell>Active</TableCell>
          </TableRow>
          <TableRow>
            <TableCell>Bert Johnson</TableCell>
            <TableCell>bert@example.test</TableCell>
            <TableCell>User</TableCell>
            <TableCell>Invited</TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </Section>
  );
}

export function QrCodeSection() {
  return (
    <Section
      id="example-qr"
      title="QrCode"
      description="A QR code, for example to connect an authenticator app."
      framed
    >
      <QrCode value="otpauth://totp/example?secret=JBSWY3DPEHPK3PXP" label="Example QR code" />
    </Section>
  );
}

export function CardSection() {
  return (
    <Section id="example-card" title="Card" description="A bounded block with title, content and action." framed>
      <Card className="max-w-sm">
        <CardHeader>
          <CardTitle>Card title</CardTitle>
          <CardDescription>A short description.</CardDescription>
        </CardHeader>
        <CardContent>
          <p>Content of the card.</p>
        </CardContent>
        <CardFooter>
          <Button variant="secondary">Action</Button>
        </CardFooter>
      </Card>
    </Section>
  );
}

export function DialogSections() {
  return (
    <>
      <Section
        id="example-dialog"
        title="Dialog"
        description="A short task that interrupts the page for a moment."
        framed
      >
        <DialogExample />
      </Section>
      <Section
        id="example-confirm"
        title="ConfirmDialog"
        description="Have an irreversible action confirmed; the focus is on Cancel."
        framed
      >
        <ConfirmDialogExample />
      </Section>
    </>
  );
}

export function ListToolbarSection() {
  return (
    <Section id="example-toolbar" title="ListToolbar" description="Search, filter and sort above a list." framed>
      <ListToolbarExample />
      <ListToolbarErrorExample />
    </Section>
  );
}

export function DropdownSection() {
  return (
    <Section
      id="example-dropdown"
      title="DropdownMenu"
      description="A few actions behind one button, such as a profile menu."
      framed
    >
      <DropdownMenu
        align="start"
        trigger={<Button variant="outline">Open menu</Button>}
        items={[
          { label: 'Profile', onSelect: () => undefined },
          { label: 'Sign out', onSelect: () => undefined },
        ]}
      />
    </Section>
  );
}
