# Parsec Bank: the fact sheet

Every public document in this folder is drafted from this sheet. Part 1 states how the service
really works (from the code and its design decisions); part 2 fixes the made-up facts of a
fictional bank once, so all documents agree. A document may leave a fact out, but never states one
differently, and never adds numbers, dates, names, addresses or laws that aren't here.

## Part 1: how the service works

**The bank and the service**
- Parsec Bank is a fictional, online-only bank in a demonstration web app. Its money is not real:
  nothing can be deposited, withdrawn or paid out.
- The web app is at `https://parsec-bank.nimni.uk`. There are no branches, cards, cheques, cash,
  loans, overdrafts, savings products or investment products.
- Each customer has one current account in Israeli new shekels (ILS, ₪); ₪1 is 100 agorot. There
  are no other currencies.
- When an account is opened it receives a random demo balance between ₪1,000 and ₪10,000, set once.

**Opening an account (sign-up)**
- Sign-up asks for an email address, a password and an Israeli mobile phone number.
- The password must be 8 to 72 characters long.
- One email address can hold only one account.
- The email address is verified with a 6-digit passcode sent by email. The phone number is
  recorded but not verified, and nothing is sent to it.
- A passcode is valid for 10 minutes. After 5 wrong tries it stops working and a new one is needed.
- A new passcode can be requested 60 seconds after the last one, at most 5 times an hour. A new
  passcode replaces the old one.
- A sign-up that is not verified within 24 hours lapses, and the email address can be used again.

**Signing in and sessions**
- Sign-in uses the email address and password. A failed sign-in never reveals whether the email
  address has an account.
- A session lasts 1 hour and then ends; the customer signs in again. There is no "remember me".
- The session is kept in the browser tab only: closing the tab or signing out ends it.
- After 10 failed sign-in or passcode attempts in 15 minutes from one network (IP) address,
  further attempts from it are refused for a while.

**Forgotten password**
- A customer who forgot their password asks for a 6-digit passcode by email and sets a new
  password with it. The answer to the request is the same whether or not the email address has an
  account. The passcode rules above apply. After the reset the old password no longer works.
- Requests that send email (sign-up, new passcode, password reset) are limited to 20 an hour from
  one network (IP) address.

**Transfers**
- A customer sends money to another Parsec Bank customer by entering the recipient's email address
  and an amount.
- The amount must be positive, with at most 2 decimal places; the smallest transfer is ₪0.01 and
  the largest is ₪1,000,000 per transfer. There is no daily limit beyond the balance.
- A transfer can't exceed the sender's balance, can't go to the sender's own account, and can't go
  to an email address without an account.
- A transfer is instant, at any hour, and all-or-nothing: both balances and the record change
  together, or nothing changes.
- A completed transfer can't be cancelled or reversed in the app.
- Each transfer request carries a one-time key, so a request sent twice (for example after a lost
  connection) moves the money once.
- Both sides see the transfer in their list: the other party's email, the amount (minus for the
  sender, plus for the recipient) and the date. The dashboard shows the newest 20 transactions.
- A recipient with the dashboard open sees incoming money arrive without refreshing, and a bell
  lists the transfers received during the visit.
- Transfers can only be made between Parsec Bank accounts: there are no international transfers,
  no transfers to other banks and no scheduled or recurring transfers.

**Security**
- Passwords are stored only as a slow, salted hash (Argon2). Passcodes are stored only as a keyed
  hash. Staff can't see either.
- The connection to the service is encrypted (HTTPS).
- Parsec Bank never asks for a password or a passcode by phone, email, chat or Telegram. Passcodes
  are only ever sent by email, to the customer's own address.

**The banking assistant (signed-in chat)**
- Signed-in customers have a chat assistant powered by an AI language model.
- It can read the customer's own balance and recent transactions, answer banking questions, and
  prepare a transfer draft that fills the Send money form. It can also search these public
  documents and answer from them, naming the document and linking to its page. It can't send money: the customer
  checks the form and presses Send.
- It can't see other customers' accounts. It can make mistakes.
- A customer may send it 30 messages an hour.
- The conversation is stored with the account and continues on the next visit until the customer
  presses Start over, which deletes it.

**The document assistant (the web app, Telegram and AI clients)**
- These documents can be read in the web app at `https://parsec-bank.nimni.uk/documents`, without
  signing in. Every source link points there.
- Anyone can ask questions about these public documents through a Telegram bot, without an
  account. The bot answers only from these documents and names its sources. It can't see any
  account.
- Each Telegram chat may ask 10 questions an hour, with questions of up to 500 characters.
- The same document assistant is in the web app's chat for anyone not signed in, on the sign-in
  screen and the document pages. Each network (IP) address may ask it 10 questions an hour, of up to
  500 characters. It keeps no conversation: a reload or Start over empties it. Signed-in customers
  get the banking assistant there instead.
- The document assistant's records of a web question (its log line and its Langfuse trace) carry
  the address only in a scrambled (keyed hash) form.
- AI tools can also search these documents through the bank's public MCP endpoint.

**Where data lives, and who processes it**
- Stored about each customer: email address, phone number, password hash, balance, transfers
  (both email addresses, amount, time), passcode hashes, and the assistant conversation.
- The service runs on Render and the database on MongoDB Atlas, both in Frankfurt, Germany (EU).
- Emails are sent through Resend.
- The assistants' language model is provided by Anthropic. Questions to the document assistant, and
  the banking assistant's searches of these documents, are also turned into search vectors by
  OpenAI. A search carries the topic, not the customer's account details.
- Assistant conversations and document-assistant questions are recorded in Langfuse (EU) to
  monitor quality and cost.
- Telegram's own terms and privacy policy apply to messages sent through Telegram.
- The app sets no cookies and uses no analytics or advertising trackers. The session lives in the
  browser tab's session storage. Fonts are served by the app itself.
- The free hosting may pause when idle: the first request after a quiet period can take up to a
  minute.

**Accessibility (true of the app)**
- The app respects the device's "reduce motion" setting: animations are switched off.
- Each form takes keyboard focus when its screen opens, and every field shows its error in words.

## Part 2: the bank's fixed facts (fictional)

- **Fees:** opening and keeping an account, transfers, passcode emails and support are all free.
  There are no monthly fees, no transfer fees and no hidden charges.
- **Interest:** balances earn no interest (0%).
- **Eligibility:** customers must be at least 18 and hold an Israeli mobile phone number.
- **Customer support:** by email at `support@parsec-bank.example`, Sunday to Thursday, 09:00 to
  17:00 Israel time, excluding Israeli public holidays. Replies within 2 business days.
- **Complaints:** sent to support with the word "Complaint" in the subject. Acknowledged within 5
  business days, with a final answer within 30 days. A customer who is not satisfied may escalate
  to the Parsec Bank Ombudsman (fictional) at `ombudsman@parsec-bank.example`.
- **Unauthorised transfers and disputes:** report to support as soon as possible and within 30
  days of the transfer. Parsec Bank investigates within 10 business days. Because transfers are
  instant and final, money can be returned only with the recipient's agreement or after the
  investigation.
- **Lost access or a suspected compromise:** reset the password at once, then tell support.
- **Closing an account:** there is no in-app closure. The customer emails support from the
  account's email address; the account is closed within 5 business days, and the remaining demo
  balance is not paid out (it is not real money).
- **Inactive accounts:** an account with no sign-in for 24 months may be closed after an email
  warning 30 days ahead.
- **Data retention:** account data is kept while the account is open. After closure, transfer
  records are kept for 7 years and everything else is deleted within 90 days. Assistant
  conversations are deleted at Start over or at closure. Records in Langfuse are kept for 90 days.
- **Data rights:** customers may ask support for a copy of their data, a correction or deletion;
  answered within 30 days.
- **Selling data:** Parsec Bank never sells or rents personal data and never shares it with
  advertisers. The processors in Part 1 get only what their task needs.
- **Planned maintenance:** announced on the sign-in page at least 48 hours ahead, and scheduled
  between 01:00 and 05:00 Israel time.
- **Accessibility target:** WCAG 2.2 level AA. Accessibility problems can be reported to support.
- **Changes to documents:** customers are told by email at least 30 days before a change to the
  Terms of Service takes effect.
- **Governing law:** the laws of the State of Israel; the courts of Tel Aviv.
- **Document date:** every document is dated 2026-12-06.
