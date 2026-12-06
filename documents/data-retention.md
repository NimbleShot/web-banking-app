---
title: Data Retention and Deletion
slug: data-retention
updated: 2026-12-06
---

# Data Retention and Deletion

> Parsec Bank is a fictional bank in a demonstration app. This document is a sample: it is not an
> offer, a contract or legal advice, and the bank's money is not real.

## 1. What we keep about you

We keep the following information about each customer:

- Your email address and phone number.
- A hash of your password. We never store the password itself.
- Your balance.
- Your transfers, including both email addresses, the amount and the time.
- Hashes of passcodes sent to you. Like passwords, these are stored only as hashes.
- Your conversation with the banking assistant, if you have used it.

Parsec Bank is a fictional, online-only bank in a demonstration app. Its money is not real, so no balance can be paid out.

## 2. While your account is open

We keep your account data for as long as your account is open. This includes your details, your balance and your transfer history. Your dashboard shows the newest 20 transactions, but the full record is kept.

## 3. Assistant conversations and "Start over"

The banking assistant keeps your conversation with your account, and it continues on your next visit. Your conversation is deleted in two cases:

- When you press **Start over**. This deletes the conversation at once.
- When your account is closed.

## 4. Records in the tracing service

Some assistant activity is recorded in Langfuse, a tracing service that we use to monitor quality and cost. The following are recorded there:

- Banking assistant conversations.
- Questions sent to the document assistant, the Telegram bot and AI tools that search these documents.

Records in Langfuse are kept for 90 days.

Messages you send through Telegram are also covered by Telegram's own terms and privacy policy.

## 5. After your account is closed

There is no in-app account closure. To close your account, email support from the account's email address at `support@parsec-bank.example`. We close the account within 5 business days.

After closure:

- **Transfer records** are kept for 7 years.
- **Everything else** is deleted within 90 days.
- **Assistant conversations** are deleted at closure.

The remaining demo balance is not paid out, because it is not real money.

## 6. Inactive accounts

If an account has not been signed in to for 24 months, it may be closed. We will send you an email warning 30 days before any closure.

## 7. Asking for a copy, a correction or deletion

You can ask support for:

- A copy of your data.
- A correction to your data.
- Deletion of your data.

Email your request to `support@parsec-bank.example`. Support is open Sunday to Thursday, 09:00 to 17:00 Israel time, excluding Israeli public holidays. We will answer within 30 days.

Deletion is subject to the retention periods above. Transfer records are kept for 7 years after closure, even when you ask for deletion.

This document is dated 2026-12-06.
