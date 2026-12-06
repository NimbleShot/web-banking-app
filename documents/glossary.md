---
title: Glossary
slug: glossary
updated: 2026-12-06
---

# Glossary

> Parsec Bank is a fictional bank in a demonstration app. This document is a sample: it is not an
> offer, a contract or legal advice, and the bank's money is not real.

## 1. Accounts and money

**Account.** Your Parsec Bank current account. Each customer has one account, and it holds Israeli new shekels (ILS, ₪) only. Parsec Bank is a demonstration service, so the account is not connected to real money.

**Balance.** The amount of shekels currently in your account. When an account is opened, it receives a random demo balance between ₪1,000 and ₪10,000. Balances earn no interest. You cannot pay money out of your balance to a bank, a card or cash.

**Agorot.** The smaller unit of the shekel: 100 agorot make ₪1. Amounts at Parsec Bank can have at most two decimal places, so the smallest possible transfer is ₪0.01 (one agora).

## 2. Sending money

**Transfer.** Money you send from your account to another Parsec Bank account. A transfer is instant and all-or-nothing: both balances and the record change together, or nothing changes. A completed transfer cannot be cancelled or reversed in the app. Transfers only go between Parsec Bank accounts.

**Recipient.** The Parsec Bank customer who receives a transfer. You identify them by their email address. A recipient must have an account, and you cannot send money to your own account.

**One-time key.** A unique key attached to each transfer request. If the same request reaches the bank twice, for example after a lost connection, the key ensures the money moves only once.

**Transfer draft.** A transfer prepared by the banking assistant. It fills in the Send money form for you, but nothing is sent until you check the form and press Send yourself.

## 3. Signing up and signing in

**Sign-up.** The process of opening an account. You enter an email address, a password (8 to 72 characters) and an Israeli mobile phone number. One email address can hold only one account. If sign-up is not verified within 24 hours, it lapses and the email address can be used again.

**Verification.** Confirming that the email address belongs to you. You do this by entering the passcode sent to that address. Your phone number is recorded but is not verified, and nothing is sent to it.

**Passcode.** A 6-digit code sent by email to your own address. It is used for verification and for resetting a forgotten password. A passcode is valid for 10 minutes. After 5 wrong attempts it stops working, and you need a new one. You can request a new passcode 60 seconds after the last one, up to 5 times an hour, and each new passcode replaces the old one.

Parsec Bank will never ask you for your password or passcode by phone, email, chat or Telegram.

**Session.** The period during which you stay signed in. A session lasts 1 hour, after which you sign in again. The session is kept only in the browser tab, so closing the tab or signing out ends it. There is no "remember me" option.

## 4. The assistants

**Banking assistant.** A chat assistant, powered by an AI language model, available to signed-in customers. It can read your own balance and recent transactions, answer banking questions and prepare a transfer draft. It cannot send money and cannot see other customers' accounts. It can make mistakes, so check anything important yourself. You may send it 30 messages an hour.

**Document assistant.** A chat assistant that answers questions about Parsec Bank's public documents. You can reach it through a Telegram bot, without an account. It answers only from those documents and names its sources. It cannot see any account. Each Telegram chat may ask 10 questions an hour, with up to 500 characters per question.

**Start over.** A button in the banking assistant's chat that deletes the stored conversation. Without it, the conversation continues on your next visit.

## 5. Tools for AI clients

**MCP.** Short for Model Context Protocol. It is a standard that lets AI tools connect to other services. Parsec Bank has a public MCP endpoint that lets AI tools search its public documents. It is separate from your account and gives no access to your balance or transfers.
