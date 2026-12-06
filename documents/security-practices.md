---
title: Security Practices
slug: security-practices
updated: 2026-12-06
---

# Security Practices

> Parsec Bank is a fictional bank in a demonstration app. This document is a sample: it is not an
> offer, a contract or legal advice, and the bank's money is not real.

## 1. How your password and passcodes are protected

- Your password is never stored as typed. It is stored only as a slow, salted hash (Argon2). Passwords must be 8 to 72 characters long.
- Passcodes sent to your email are stored only as a keyed hash.
- Parsec Bank staff cannot see your password or your passcodes.
- The service runs on Render and its database runs on MongoDB Atlas, both in Frankfurt, Germany (EU).

## 2. Encryption in transit

- The connection between your browser and Parsec Bank is encrypted using HTTPS.
- Look for the padlock in your browser's address bar before you sign in. The web app is at `https://parsec-bank.nimni.uk`.

## 3. Sessions and how long they last

- A session lasts 1 hour. When it ends, you sign in again.
- There is no "remember me" option, so the service does not keep you signed in between visits.
- Your session is kept only in the browser tab. Closing the tab or signing out ends it immediately.
- The app sets no cookies and uses no analytics or advertising trackers.

## 4. Limits on sign-in and passcode attempts

These limits protect your account from guessing attacks:

- **Failed sign-ins:** after 10 failed sign-in or passcode attempts within 15 minutes from one network (IP) address, further attempts from that address are refused for a while.
- **Failed email passcodes:** a passcode stops working after 5 wrong tries. You then need a new one.
- **Passcode lifetime:** each passcode is valid for 10 minutes.
- **Requesting a new passcode:** you can request a new one 60 seconds after the last, and no more than 5 times an hour. A new passcode replaces the old one.
- **Email requests:** sign-up, new passcodes and password resets are limited to 20 an hour from one network address.
- **Sign-in messages:** a failed sign-in never reveals whether an email address has an account.

## 5. What Parsec Bank will never ask you for

Parsec Bank will never ask for your password or your passcode by phone, email, chat or Telegram.

- Passcodes are sent only by email, and only to your own email address.
- If anyone asks you for your password or a passcode, do not share it, even if they say they work for Parsec Bank.
- Passwords and passcodes should be entered only on the Parsec Bank web app.

## 6. How you can keep your account safe

- **Choose a strong password** of 8 to 72 characters that you do not use anywhere else.
- **Keep your passcodes private.** Use a passcode only on the sign-up or password reset screen where you requested it.
- **Sign out when you finish,** especially on a shared or public computer. Closing the browser tab also ends your session.
- **Check your transactions.** Your dashboard shows your most recent 20 transactions, including the other party's email address, amount and date. Check them regularly.
- **Double-check transfers.** A completed transfer cannot be cancelled or reversed in the app. The AI banking assistant can prepare a transfer draft for you, but it cannot send money. You check the Send money form and press Send yourself. The assistant can also make mistakes.
- **Clear your assistant conversation** by pressing Start over if you no longer need it. This deletes the conversation.
- **Reset your password at once** if you lose access to your account or suspect that someone else has it. Then contact support.

## 7. If something goes wrong

- If you lose access or suspect your account has been compromised, reset your password immediately, then tell support.
- Contact support by email at `support@parsec-bank.example`. Support is open Sunday to Thursday, 09:00 to 17:00 Israel time, excluding Israeli public holidays. We aim to reply within 2 business days.
- Report unauthorised transfers as soon as possible, and within 30 days of the transfer. Parsec Bank investigates within 10 business days. Because transfers are instant and final, money can be returned only with the recipient's agreement or after the investigation.
- Report any accessibility problem to support too.

*This document is dated 2026-12-06.*
