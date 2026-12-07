// RAG-6: the bank's documents as pages of the web app, without sign-in, and the links to them.
import { registerUser, uniqueEmail, visitSignedIn } from '../support/api';

const CHAT = '/api/v1/chat';
const SECTION = '/documents/fee-schedule#5-closing-your-account';

describe('the public documents', () => {
  it('[RAG-6] the sign-in header leads to the list and a document opens without signing in; a section link opens at its heading', () => {
    cy.visit('/login');
    cy.get('.site-header').contains('a', 'Documents').click();
    cy.location('pathname').should('eq', '/documents');
    cy.get('.doc-list a').should('have.length', 20);
    cy.contains('.doc-list a', 'Fee Schedule').click();
    cy.location('pathname').should('eq', '/documents/fee-schedule');
    cy.get('h1').should('have.text', 'Fee Schedule');
    cy.get('.doc-body').should('not.contain.text', '**');

    cy.visit(SECTION);
    cy.get('#5-closing-your-account').should('be.visible');
    // The window itself scrolls to the heading, so the reader can still scroll up to the top.
    cy.window().then((win) => {
      const heading = win.document.getElementById('5-closing-your-account')!;
      expect(win.scrollY).to.be.greaterThan(0);
      expect(win.document.querySelector('.page')!.scrollTop).to.eq(0);
      expect(heading.getBoundingClientRect().top).to.be.within(0, 100);
    });

    // A malformed escape in the fragment still shows the page.
    cy.visit('/documents/faq#100%');
    cy.get('h1').should('have.text', 'Frequently Asked Questions');

    cy.visit('/documents/no-such-document');
    cy.get('h1').should('have.text', 'Document not found');
    cy.get('.doc-list a').should('have.length', 20);
  });

  it("[RAG-6] a document path in the assistant's reply is a link to its page, opening in a new tab", () => {
    registerUser(uniqueEmail())
      .its('body.accessToken')
      .then((token: string) => {
        visitSignedIn('/dashboard', token);
        cy.intercept('POST', CHAT, {
          statusCode: 200,
          headers: { 'content-type': 'text/event-stream; charset=utf-8' },
          body:
            `data: {"type":"delta","text":"Closing is free (Fee Schedule, ${SECTION})."}\n\n` +
            'data: {"type":"done"}\n\n',
        });
        cy.get('.chat-toggle').click();
        cy.get('.chat-input').type('Does closing my account cost anything?{enter}');

        cy.get('.chat-assistant .chat-doc-link')
          .should('have.attr', 'href', SECTION)
          .and('have.attr', 'target', '_blank')
          .and('have.text', SECTION);
        cy.get('.chat-assistant').should('contain.text', 'Closing is free (Fee Schedule, ');
        cy.get('.chat-assistant').should('contain.text', ').');
      });
  });
});
