---
kind: changed
---

- The main session also sets its own check-in (`send_later`) and cancels only that one (`delete_trigger` with
  `own_check_in: true`) without a question; without the field the call is refused and names it (spec `cloud-netwerkvorm` point 10).
