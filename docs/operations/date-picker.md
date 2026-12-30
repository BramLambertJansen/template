# Date picker across browsers

`src/core/web/ui/date-input.tsx` uses a native date field with a `YYYY-MM-DD` value.
If the browser supports `showPicker`, the extra calendar button can open it and the duplicate native indicator stays hidden.
Without that capability, the native control stays visible and no extra button is shown. If the browser
still refuses the call, the component restores the native control. There is no browser or device detection.

`date-input-fallback.test.tsx` proves missing and refused capabilities; the existing component and form tests
guard value, bounds, ref, focus, readonly/disabled and the button when it is available. DOM tests do not prove how
each browser draws its own calendar; for that the real UI runner still applies.
