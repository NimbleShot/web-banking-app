// RAG-7: the header's way between the documents and the bank, and the site's chat on the sign-in
// screen and the document pages: the documents' for a visitor, the assistant with a session.
import { registerUser, uniqueEmail, visitSignedIn } from '../support/api';

const QUESTIONS = '/api/v1/documents/questions';
const CHAT = '/api/v1/chat';
const LINK = 'https://parsec-bank.nimni.uk/documents/fee-schedule#2-services-and-their-fees';
const ANSWER =
  'Sending money is free [1].\n\nSources:\n• [1] Fee Schedule › 2. Services and their fees\n' +
  LINK;

describe('the site chat and the header links', () => {
  it('[RAG-7] the header links the documents beside the name, and the way back is sign-in without a session, the dashboard with one', () => {
    cy.visit('/login');
    cy.get('.header-start .brand + .header-nav a')
      .should('have.length', 1)
      .and('have.text', 'Documents');
    cy.get('.header-nav').contains('a', 'Documents').click();
    cy.get('.header-nav').contains('a', 'Sign in').click();
    cy.location('pathname').should('eq', '/login');

    registerUser(uniqueEmail())
      .its('body.accessToken')
      .then((token: string) => {
        visitSignedIn('/documents/faq', token);
        cy.get('.header-nav a').should('have.length', 2);
        cy.get('.header-nav').contains('a', 'Dashboard').click();
        cy.location('pathname').should('eq', '/dashboard');
        cy.get('.header-nav a').should('have.length', 1).and('have.text', 'Documents');
      });
  });

  it("[RAG-7] a visitor's chat on the sign-in screen asks the documents without a token; the answer keeps its lines and links its source", () => {
    cy.intercept('POST', QUESTIONS, { statusCode: 200, body: { answer: ANSWER } }).as('ask');
    cy.visit('/login');
    cy.get('.chat-toggle').click();
    cy.get('.chat-hint').should('contain.text', "can't see any account");
    cy.get('.chat-input').should('have.attr', 'maxlength', '500');
    cy.get('.chat-input').type('Is sending money free?{enter}');

    cy.wait('@ask').then(({ request }) => {
      expect(request.body).to.deep.equal({ question: 'Is sending money free?' });
      expect(request.headers).not.to.have.property('authorization');
    });
    cy.get('.chat-assistant .chat-doc-link')
      .should('have.attr', 'href', '/documents/fee-schedule#2-services-and-their-fees')
      .and('have.attr', 'target', '_blank');
    // The answer's line breaks stay: the sources sit on their own lines under the answer.
    cy.get('.chat-assistant').invoke('height').should('be.greaterThan', 60);
    cy.get('.chat-assistant').should('contain.text', 'Sources:');

    // Refused: a notice, and the question back in the box. Start over empties the chat.
    cy.intercept('POST', QUESTIONS, {
      statusCode: 429,
      headers: { 'content-type': 'application/problem+json', 'retry-after': '120' },
      body: { type: 'about:blank', title: 'Too many requests', status: 429, code: 'RATE_LIMITED' },
    });
    cy.get('.chat-input').type('And closing an account?{enter}');
    cy.get('.chat-notice').should('contain.text', 'Try again in 2 minutes');
    cy.get('.chat-input').should('have.value', 'And closing an account?');
    cy.get('.chat-start-over').click();
    cy.get('.chat-message').should('have.length', 0);
    cy.location('pathname').should('eq', '/login');
  });

  it("[RAG-7] on a document page a visitor gets the documents' chat, and someone signed in gets the assistant", () => {
    cy.visit('/documents/faq');
    cy.get('.chat-toggle').click();
    cy.get('.chat-hint').should('contain.text', 'public documents');

    registerUser(uniqueEmail())
      .its('body.accessToken')
      .then((token: string) => {
        cy.intercept('POST', CHAT, {
          statusCode: 200,
          headers: { 'content-type': 'text/event-stream; charset=utf-8' },
          body: 'data: {"type":"delta","text":"Your balance is on the dashboard."}\n\ndata: {"type":"done"}\n\n',
        }).as('chat');
        visitSignedIn('/documents/faq', token);
        cy.get('.chat-toggle').click();
        cy.get('.chat-hint').should('contain.text', 'sending money');
        cy.get('.chat-input').type("What's my balance?{enter}");
        cy.wait('@chat').its('request.headers.authorization').should('eq', `Bearer ${token}`);
        cy.get('.chat-assistant').should('contain.text', 'Your balance is on the dashboard.');
      });
  });

  it("[RAG-7] a session that ends on a document page switches the chat to the visitor's, open and with a notice, and the page stays", () => {
    registerUser(uniqueEmail())
      .its('body.accessToken')
      .then((token: string) => {
        cy.intercept('POST', CHAT, {
          statusCode: 401,
          headers: { 'content-type': 'application/problem+json' },
          body: {
            type: 'about:blank',
            title: 'Sign in required',
            status: 401,
            code: 'UNAUTHORIZED',
          },
        });
        visitSignedIn('/documents/faq#4-sending-money', token);
        cy.window().its('scrollY').should('be.greaterThan', 0);
        cy.window().then((win) => cy.wrap(win.scrollY).as('scrolled'));
        cy.get('.chat-toggle').click();
        cy.get('.chat-input').type('Is sending money free?{enter}');

        cy.get('.chat-notice').should('contain.text', 'Your session ended');
        cy.get('.chat-hint').should('contain.text', "can't see any account");
        cy.location('pathname').should('eq', '/documents/faq');
        cy.window().its('sessionStorage').invoke('getItem', 'bank.accessToken').should('be.null');
        // The page was left as it was: not rebuilt, so still scrolled to the section.
        cy.get<number>('@scrolled').then((scrolled) => {
          cy.window().its('scrollY').should('eq', scrolled);
        });
      });
  });

  it('[RAG-7] with the header links, no page is wider than the window, at desktop and phone widths', () => {
    registerUser(uniqueEmail())
      .its('body.accessToken')
      .then((token: string) => {
        for (const [width, height] of [
          [1280, 800],
          [375, 740],
        ] as const) {
          cy.viewport(width, height);
          for (const path of ['/login', '/documents/faq', '/dashboard']) {
            if (path === '/login') cy.visit(path);
            else visitSignedIn(path, token);
            cy.get('.header-nav a').should('exist');
            cy.screenshot(`header-${width}${path.replaceAll('/', '-')}`, { capture: 'viewport' });
            cy.document().then((doc) => {
              const page = doc.documentElement;
              expect(page.scrollWidth, `${path} at ${width}px`).to.be.at.most(page.clientWidth);
            });
          }
        }
      });
  });
});
