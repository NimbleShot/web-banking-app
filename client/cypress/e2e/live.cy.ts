import { newTransferKey } from '../../src/api/transfer';
import {
  balanceOf,
  registerUser,
  sendMoney,
  setReducedMotion,
  uniqueEmail,
  visitSignedIn,
} from '../support/api';

/** The expected text, worked out separately from the screen's own formatting. */
const shekels = (agorot: number) =>
  new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
    agorot / 100,
  );

/** Two new accounts; `then` gets the signed-in one's email and token and the sender's. */
function twoAccounts(
  then: (me: { email: string; token: string }, other: { email: string; token: string }) => void,
) {
  const me = uniqueEmail();
  const other = uniqueEmail();
  registerUser(me)
    .its('body.accessToken')
    .then((myToken: string) => {
      registerUser(other)
        .its('body.accessToken')
        .then((otherToken: string) =>
          then({ email: me, token: myToken }, { email: other, token: otherToken }),
        );
    });
}

/** Waits until the visit's live connection is up: anything announced before it would be lost. */
const liveIsOn = () => cy.get('.page[data-live="on"]');

function expectReceivedRow(index: number, email: string, amount: string) {
  cy.get('.tx-row')
    .eq(index)
    .within(() => {
      cy.get('.tx-who').should('have.text', `Received from ${email}`);
      cy.get('.tx-amount').should('have.text', amount);
    });
}

describe('live notifications', () => {
  afterEach(() => {
    setReducedMotion('no-preference');
  });

  it('[RT-3] money sent to a signed-in user counts into their open dashboard without a reload', () => {
    twoAccounts((me, other) => {
      balanceOf(me.token).then((start) => {
        visitSignedIn('/dashboard', me.token);
        liveIsOn();
        cy.get('.balance-value').should('have.text', `${shekels(start)}₪`);
        cy.window().then((win) => {
          (win as unknown as { stillHere: boolean }).stillHere = true;
        });

        sendMoney(other.token, me.email, 1250);

        cy.get('.balance-delta').should('contain.text', '+');
        cy.get('.balance-value').should('have.text', `${shekels(start + 1250)}₪`);
        cy.get('.balance-delta').should('have.text', '');
        cy.get('.balance [role="status"]').should(
          'have.text',
          `Received 12.50 ₪ from ${other.email}. Your balance is now ${shekels(start + 1250)} ₪.`,
        );
        expectReceivedRow(0, other.email, '+12.50 ₪');
        cy.window().its('stillHere').should('equal', true);
      });
    });
  });

  it('[RT-3] a second arrival on the same open dashboard counts its full amount again', () => {
    twoAccounts((me, other) => {
      balanceOf(me.token).then((start) => {
        visitSignedIn('/dashboard', me.token);
        liveIsOn();
        sendMoney(other.token, me.email, 1250);
        cy.get('.balance-value').should('have.text', `${shekels(start + 1250)}₪`);
        cy.get('.balance-delta').should('have.text', '');

        // Every frame of the second count: the amount left and the balance shown together.
        const frames: { balance: number; amount: number }[] = [];
        cy.window().then((win) => {
          const agorot = (text: string | null | undefined) =>
            Number((text ?? '').replace(/\D/g, ''));
          new win.MutationObserver(() => {
            const amount = win.document.querySelector('.balance-delta')?.textContent;
            if (!amount) return;
            const balance = agorot(win.document.querySelector('.balance-value')?.textContent);
            const last = frames.at(-1);
            if (last?.balance !== balance || last.amount !== agorot(amount)) {
              frames.push({ balance, amount: agorot(amount) });
            }
          }).observe(win.document, { subtree: true, childList: true, characterData: true });
        });
        sendMoney(other.token, me.email, 700);
        cy.get('.balance-value').should('have.text', `${shekels(start + 1950)}₪`);
        cy.get('.balance-delta').should('have.text', '');
        cy.wrap(frames).should((seen) => {
          expect(seen[0]).to.deep.equal({ balance: start + 1250, amount: 700 });
          for (const frame of seen) expect(frame.balance + frame.amount).to.equal(start + 1950);
        });
      });
    });
  });

  it('[RT-3] with reduced motion the new balance shows at once', () => {
    setReducedMotion('reduce');
    twoAccounts((me, other) => {
      balanceOf(me.token).then((start) => {
        visitSignedIn('/dashboard', me.token);
        liveIsOn();
        sendMoney(other.token, me.email, 700);
        cy.get('.balance-value').should('have.text', `${shekels(start + 700)}₪`);
        cy.get('.balance-delta').should('have.text', '');
        expectReceivedRow(0, other.email, '+7.00 ₪');
      });
    });
  });

  it('[RT-3] a refused live connection ends the session with the usual notice', () => {
    // The dashboard's own requests succeed, so only the live connection's handshake refuses.
    cy.intercept('GET', '/api/v1/me', {
      body: {
        id: 'stub',
        email: 'stub@example.com',
        phone: '+972501234567',
        balance: 100_000,
        createdAt: '2026-01-01T09:00:00.000Z',
      },
    });
    cy.intercept('GET', '/api/v1/transactions*', { body: { items: [] } });
    visitSignedIn('/dashboard', 'not-a-token-the-server-signed');

    cy.location('pathname').should('eq', '/login');
    cy.contains('Your session ended').should('be.visible');
    cy.window().its('sessionStorage').invoke('getItem', 'bank.accessToken').should('be.null');
  });

  it("[RT-4] the header's bell counts money received on both screens, lists each transfer once and clears the count; a reload empties it", () => {
    twoAccounts((me, other) => {
      visitSignedIn('/transfer', me.token);
      liveIsOn();
      cy.get('.bell').should('have.attr', 'aria-label', 'Money received');
      cy.get('.bell-count').should('not.exist');

      // The same request twice (one transfer, announced twice), then another transfer.
      const key = newTransferKey();
      sendMoney(other.token, me.email, 1250, key);
      sendMoney(other.token, me.email, 1250, key);
      sendMoney(other.token, me.email, 300);

      cy.get('.bell-count').should('have.text', '2');
      cy.get('.bell').should('have.attr', 'aria-label', 'Money received, 2 new').click();
      cy.get('.notifications-panel').within(() => {
        cy.get('.tx-row').should('have.length', 2);
        expectReceivedRow(0, other.email, '+3.00 ₪');
        expectReceivedRow(1, other.email, '+12.50 ₪');
      });
      cy.get('.bell-count').should('not.exist');
      cy.get('body').type('{esc}');
      cy.get('.notifications-panel').should('not.exist');
      cy.get('.bell-count').should('not.exist');

      // The other signed-in screen keeps the visit's list.
      cy.contains('a', 'Back to your account').click();
      cy.location('pathname').should('eq', '/dashboard');
      cy.get('.bell').click();
      cy.get('.notifications-panel .tx-row').should('have.length', 2);

      // A reload starts a new visit.
      cy.reload();
      liveIsOn();
      cy.get('.bell-count').should('not.exist');
      cy.get('.bell').click();
      cy.get('.notifications-panel .tx-row').should('not.exist');
      cy.get('.notifications-empty').should('be.visible');
    });
  });
});
