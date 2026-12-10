---
title: Privacy Policy
slug: privacy-policy
updated: 2026-12-06
---

# Privacy Policy

> Parsec Bank is a fictional bank in a demonstration app. This document is a sample: it is not an
> offer, a contract or legal advice, and the bank's money is not real.

## 1. About this policy

This policy explains what personal data Parsec Bank collects, why we collect it, who processes it and where, and what rights you have over it. Parsec Bank is a fictional, online-only bank in a demonstration web app. The money in it is not real: nothing can be deposited, withdrawn or paid out.

We never sell or rent your personal data, and we never share it with advertisers.

This document is dated 2026-12-06.

## 2. What we collect and why

We collect only what the service needs to work. About each customer we store:

- **Email address:** to identify your account, verify your sign-up, send passcodes and let other customers send you money.
- **Phone number:** recorded at sign-up. It is not verified, and we never send anything to it.
- **Password hash:** your password is stored only as a slow, salted hash (Argon2). We do not keep the password itself.
- **Balance:** your current demo balance in Israeli new shekels (ILS).
- **Transfers:** for each transfer, the sender's and recipient's email addresses, the amount and the time. We keep these so both parties can see their history.
- **Passcode hashes:** the 6-digit passcodes we send for sign-up and password reset are stored only as a keyed hash.
- **Assistant conversation:** the messages you exchange with the signed-in banking assistant (see section 4).

Our staff cannot see your password or your passcodes.

## 3. Who processes your data, and where

We use the following service providers to run Parsec Bank. Each handles only the data it needs for its task. None of them buys your data, and we sell it to no one.

- **Render (hosting):** runs the web service. Hosted in Frankfurt, Germany (EU).
- **MongoDB Atlas (database):** stores the account and transfer data listed above. Hosted in Frankfurt, Germany (EU).
- **Resend (email):** sends sign-up and password-reset passcodes, and other service emails, to your email address.
- **Anthropic (language model):** provides the language model behind both assistants.
- **OpenAI (embeddings):** turns questions put to the document assistant, and the banking assistant's searches of these documents, into search vectors, so the assistants can find the relevant documents. A search carries the topic, not your account details.
- **Langfuse (tracing, EU):** records assistant conversations and document-assistant questions to monitor quality and cost.

The connection to the service is encrypted (HTTPS). Parsec Bank never asks for your password or a passcode by phone, email, chat or Telegram, and passcodes are only sent by email to your own address.

## 4. The assistants and what they record

**The banking assistant** is available only when you are signed in. It can read your own balance and recent transactions, answer banking questions, and prepare a transfer draft that fills in the Send money form. It can also search these public documents and answer from them. It cannot see other customers' accounts, and it cannot send money: you check the form and press Send yourself.

- Your conversation is stored with your account and continues on your next visit.
- Pressing **Start over** deletes the conversation.
- Conversations are also recorded in Langfuse for quality and cost monitoring.
- Your messages are processed by Anthropic's language model.

The assistant can make mistakes, so please check any transfer draft before you send it.

**The document assistant** answers questions about Parsec Bank's public documents. It needs no account and cannot see any account.

- Questions are turned into search vectors by OpenAI and processed by Anthropic's language model.
- Questions are recorded in Langfuse.
- Please do not include personal or account details in questions to the document assistant.

## 5. The document assistant and Telegram

You can ask questions about our public documents without an account, in the web app's chat or through a Telegram bot. In the web app, your network (IP) address is counted for the hourly limit, as it is for sign-in attempts. The document assistant's records of your question carry only a scrambled form of it that cannot be read back. Messages you send through Telegram are subject to Telegram's own terms and privacy policy, which apply in addition to this policy. The bot answers only from our public documents and cannot see any account. Each Telegram chat may ask 10 questions an hour, of up to 500 characters each.

## 6. Cookies and tracking

Parsec Bank sets no cookies and uses no analytics or advertising trackers. Your session is kept in your browser tab's session storage and ends when you close the tab or sign out.

## 7. How long we keep data

- **While your account is open:** we keep your account data.
- **After closure:** transfer records are kept for 7 years. All other account data is deleted within 90 days.
- **Assistant conversations:** deleted when you press Start over, or when your account is closed.
- **Langfuse records:** kept for 90 days.

## 8. Your data rights and how to use them

You may ask us for:

- **a copy** of your data;
- **a correction** of data that is wrong;
- **deletion** of your data.

To make a request, email support at `support@parsec-bank.example`. Support is open Sunday to Thursday, 09:00 to 17:00 Israel time, excluding Israeli public holidays. We answer data requests within 30 days.

To close your account, email support from the account's email address. Closure takes up to 5 business days, and the remaining demo balance is not paid out, because it is not real money.

If you are not satisfied with how we handle a request or a complaint, send a complaint to support with the word "Complaint" in the subject line. We acknowledge complaints within 5 business days and give a final answer within 30 days. If you are still not satisfied, you may escalate to the Parsec Bank Ombudsman (fictional) at `ombudsman@parsec-bank.example`.
