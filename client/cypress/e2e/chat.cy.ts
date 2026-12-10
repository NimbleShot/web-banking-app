import { registerUser, uniqueEmail, visitSignedIn } from '../support/api';

const CHAT = '/api/v1/chat';
const UNAVAILABLE = "The chat isn't available right now. Try again in a moment.";

const problem = (status: number, code: string, headers: Record<string, string> = {}) => ({
  statusCode: status,
  headers: { 'content-type': 'application/problem+json', ...headers },
  body: { type: 'about:blank', title: code, status, code },
});

const tokenOf = () => registerUser(uniqueEmail()).its('body.accessToken');

function ask(question: string) {
  cy.get('.chat-input').clear().type(`${question}{enter}`);
}

describe('help chat', () => {
  it('[CB-3] a question streams its answer; the conversation stays on send money and a reload empties it', () => {
    tokenOf().then((token: string) => {
      visitSignedIn('/dashboard', token);
      cy.get('.chat-toggle').click();
      cy.get('.chat-hint').should('be.visible');
      cy.get('.chat-input').should('be.focused');

      ask('How do I send money?');
      cy.get('.chat-user').should('have.text', 'You: How do I send money?');
      cy.get('.chat-assistant')
        .should('have.attr', 'data-state', 'done')
        .and('contain.text', 'Open "Send money" from the dashboard');
      cy.get('.chat-input').should('have.value', '');

      // An Escape meant for the bell's list closes only the list.
      cy.get('.bell').click();
      cy.get('.notifications-panel').should('be.visible');
      cy.get('.bell').trigger('keydown', { key: 'Escape', bubbles: true });
      cy.get('.notifications-panel').should('not.exist');
      cy.get('.chat-panel').should('be.visible');

      // Escape closes the panel; the conversation belongs to the visit, not the screen.
      cy.get('.chat-input').type('{esc}');
      cy.get('.chat-panel').should('not.exist');
      cy.get('.chat-toggle').should('be.focused');
      cy.contains('a', 'Send money').click();
      cy.location('pathname').should('eq', '/transfer');
      cy.get('.chat-toggle').click();
      cy.get('.chat-message').should('have.length', 2);

      cy.reload();
      cy.get('.chat-toggle').click();
      cy.get('.chat-hint').should('be.visible');
      cy.get('.chat-message').should('not.exist');
    });
  });

  it('[CB-3] the limit and an unavailable chat show a message, a cut reply keeps its words, an ended session signs out', () => {
    tokenOf().then((token: string) => {
      visitSignedIn('/dashboard', token);
      cy.get('.chat-toggle').click();

      // Refused before any answer: the message, and the question back in the box.
      cy.intercept('POST', CHAT, problem(429, 'RATE_LIMITED', { 'retry-after': '1800' }));
      ask('Is my money safe?');
      cy.get('.chat-notice').should(
        'have.text',
        "You've sent a lot of messages. Try again in 30 minutes.",
      );
      cy.get('.chat-input').should('have.value', 'Is my money safe?');
      cy.get('.chat-message').should('not.exist');

      cy.intercept('POST', CHAT, problem(503, 'CHAT_UNAVAILABLE'));
      ask('Is my money safe?');
      cy.get('.chat-notice').should('have.text', UNAVAILABLE);

      // Cut after its first words: they stay, marked, with the same message.
      cy.intercept('POST', CHAT, {
        statusCode: 200,
        headers: { 'content-type': 'text/event-stream; charset=utf-8' },
        body: 'data: {"type":"delta","text":"We never "}\n\ndata: {"type":"error","code":"CHAT_UNAVAILABLE"}\n\n',
      });
      ask('Is my money safe?');
      cy.get('.chat-assistant')
        .should('have.attr', 'data-state', 'cut')
        .and('have.text', 'Chat: We never ');
      cy.get('.chat-notice').should('have.text', UNAVAILABLE);

      cy.intercept('POST', CHAT, problem(401, 'UNAUTHORIZED'));
      ask('Hello?');
      cy.location('pathname').should('eq', '/login');
      cy.contains('.notice', 'Your session ended');
      // The private chat is gone: sign-in's chat is the visitor's (RAG-7), with nothing in it.
      cy.get('.chat-toggle').click();
      cy.get('.chat-hint').should('contain.text', "can't see any account");
      cy.get('.chat-message').should('have.length', 0);
    });
  });

  it('[AI-3] Start over empties the conversation and asks the server to forget it', () => {
    tokenOf().then((token: string) => {
      visitSignedIn('/dashboard', token);
      cy.intercept('DELETE', CHAT).as('forget');
      cy.get('.chat-toggle').click();
      cy.get('.chat-start-over').should('not.exist');

      ask('How do I send money?');
      cy.get('.chat-assistant').should('have.attr', 'data-state', 'done');
      cy.get('.chat-start-over').click();

      cy.wait('@forget').its('response.statusCode').should('eq', 204);
      cy.get('.chat-message').should('not.exist');
      cy.get('.chat-hint').should('be.visible');
      cy.get('.chat-start-over').should('not.exist');
    });
  });

  it('[AI-2] a transfer draft opens Send money with both fields filled, and nothing is sent until Send', () => {
    tokenOf().then((token: string) => {
      visitSignedIn('/dashboard', token);
      cy.intercept('POST', '/api/v1/transfers', cy.spy().as('transfer'));
      cy.intercept('POST', CHAT, {
        statusCode: 200,
        headers: { 'content-type': 'text/event-stream; charset=utf-8' },
        body:
          'data: {"type":"transfer-draft","toEmail":"dana@example.com","amount":25050}\n\n' +
          'data: {"type":"delta","text":"Check the draft on Send money and press Send."}\n\n' +
          'data: {"type":"done"}\n\n',
      });
      cy.get('.chat-toggle').click();
      ask('Send Dana 250.50');

      cy.get('.chat-draft')
        .should('contain.text', '250.50')
        .and('contain.text', 'dana@example.com')
        .click();

      cy.location('pathname').should('eq', '/transfer');
      cy.get('.chat-panel').should('not.exist');
      cy.get('#transfer-to').should('have.value', 'dana@example.com');
      cy.get('#transfer-amount').should('have.value', '250.50');
      cy.get('@transfer').should('not.have.been.called');
    });
  });

  it('[AI-2] a draft opened on Send money itself replaces what the fields held', () => {
    tokenOf().then((token: string) => {
      visitSignedIn('/transfer', token);
      cy.intercept('POST', '/api/v1/transfers', cy.spy().as('transfer'));
      cy.get('#transfer-to').type('omer@example.com');
      cy.get('#transfer-amount').type('5');
      cy.intercept('POST', CHAT, {
        statusCode: 200,
        headers: { 'content-type': 'text/event-stream; charset=utf-8' },
        body:
          'data: {"type":"transfer-draft","toEmail":"dana@example.com","amount":25050}\n\n' +
          'data: {"type":"done"}\n\n',
      });
      cy.get('.chat-toggle').click();
      ask('Send Dana 250.50');

      cy.get('.chat-draft').click();

      cy.get('.chat-panel').should('not.exist');
      cy.get('#transfer-to').should('have.value', 'dana@example.com');
      cy.get('#transfer-amount').should('have.value', '250.50');
      cy.get('@transfer').should('not.have.been.called');
    });
  });
});
