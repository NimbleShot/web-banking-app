---
title: AI Assistant Notice
slug: ai-assistant-notice
updated: 2026-12-06
---

# AI Assistant Notice

> Parsec Bank is a fictional bank in a demonstration app. This document is a sample: it is not an
> offer, a contract or legal advice, and the bank's money is not real.

## 1. About this notice

This notice explains how the AI assistants at Parsec Bank work, what they can and cannot do, which companies process the text you type, and how conversations are recorded. Parsec Bank is a fictional, online-only bank in a demonstration app. Nothing you do with it moves real money.

There are two assistants. The banking assistant is for signed-in customers. The document assistant answers questions about Parsec Bank's public documents and does not need an account.

## 2. The signed-in banking assistant

The banking assistant is a chat tool powered by an AI language model. Signed-in customers can use it to:

- read their own current balance and recent transactions;
- answer banking questions;
- search these public documents and answer from them, naming the document and linking to its page;
- prepare a transfer draft for the Send money form.

It cannot see other customers' accounts, and it cannot send money. Only you can send a transfer, by checking the form and pressing Send.

You may send the banking assistant up to 30 messages an hour.

## 3. Transfer drafts

When you ask the assistant to make a transfer, it prepares a draft and fills in the Send money form. Before you do anything else, check:

- the recipient's email address;
- the amount;
- that the details match what you intended.

A completed transfer cannot be cancelled or reversed in the app. The draft has no effect until you press Send yourself.

## 4. Your conversation and Start over

The banking assistant's conversation is stored with your account. When you come back, it continues from where you left off, until you press **Start over**. Start over deletes the conversation.

Assistant conversations are also deleted if your account is closed. Closure is requested by emailing support from the account's email address, as described in the Terms of Service.

## 5. The public document assistant (web, Telegram and MCP)

Anyone can ask questions about Parsec Bank's public documents in three ways:

- **Web:** in the chat on the sign-in screen and the document pages, when you are not signed in. It keeps no conversation: a reload or Start over empties it.
- **Telegram:** through the Parsec Bank bot, without an account.
- **MCP:** AI tools can search the documents through the bank's public MCP endpoint.

The document assistant:

- answers only from Parsec Bank's public documents, and names its sources;
- cannot see any account, including yours;
- accepts up to 10 questions an hour from each network (IP) address in the web app and from each Telegram chat, with each question up to 500 characters long.

If you need help with your own account, use the signed-in banking assistant or contact support.

## 6. Mistakes and what to do

Both assistants can make mistakes. Do not rely on an answer alone when money, your account or your personal data is at stake.

- Check every transfer draft before pressing Send.
- Check the sources the document assistant names.
- For problems with your account, contact support at support@parsec-bank.example. Support is open Sunday to Thursday, 09:00 to 17:00 Israel time, excluding Israeli public holidays.
- To report an unauthorised transfer, contact support as soon as possible, and within 30 days of the transfer.

Parsec Bank will never ask for your password or passcode by phone, email, chat or Telegram, and that includes these assistants. Passcodes are sent only by email, to your own address.

## 7. Who processes the text

Your messages are processed by the following providers:

- **Anthropic** provides the language model that powers both assistants.
- **OpenAI** turns questions to the document assistant, and the banking assistant's searches of these documents, into search vectors. A search carries the topic, not your account details.
- **Langfuse (EU)** records assistant conversations and document-assistant questions, to monitor quality and cost.
- **Telegram** handles messages sent through the Telegram bot. Telegram's own terms and privacy policy apply to those messages.

The service runs on Render and its database on MongoDB Atlas, both in Frankfurt, Germany (EU).

## 8. Recording for quality and retention

Assistant conversations and document-assistant questions are recorded in Langfuse so that Parsec Bank can monitor the quality and cost of the assistants. Records in Langfuse are kept for 90 days.

You can ask support for a copy of your data, a correction or deletion. Support will answer within 30 days. Parsec Bank's documents are dated 2026-12-06.
