---
soort: gewijzigd
---

- Mail goes out through nodemailer 11.1.0 instead of 10.6.9. It refuses a malformed address where it used to repair it. The kit's forms and
  `MAIL_FROM` already refuse such an address, so an app has nothing to do (`src/core/api/mail/smtp.ts` is unchanged).
