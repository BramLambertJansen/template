---
kind: changed
---

- The file field (`Input type="file"`) is one straight field as high as a text field: the names of the chosen files or
  "No file chosen yet" on the left, an upload icon on the right that becomes a cross that takes the files away (spec
  `docs/template/specs/bestandsopslag.md`). New core texts `noFileChosen` and `removeFile`. The export `inputFileButton`
  of `src/core/web/ui/input.tsx` is gone.

### When updating

- Every `Input type="file"` gets the new look by itself. The cross fires `change` with no files, so an `onChange` must
  accept that.
- `className` still goes on the input, which now sits in a wrapper: move a width or margin to an element around the
  field.
- Code that empties the input itself (`ref.current.value = ''`) fires no event: the field follows on its next render. If
  nothing renders then, the old name stays; give the field a new `key` instead.
- An input that you hide behind a button of your own (`hidden`, `className="hidden"` or `"sr-only"`) hides its text and
  icon too and takes no space; another way of hiding goes on an element around the field.
- Code of the app that imports `inputFileButton` no longer compiles.
- A language set of the app that replaces the core texts as a whole needs `noFileChosen` and `removeFile`.
