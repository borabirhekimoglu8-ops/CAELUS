import { describe, expect, it } from 'vitest';
import { memberInitials } from '../../src/views/FleetStudio/CompanyWorkspace';

// Prompt 22.7: the team list shows a letter avatar built only from the member's own name.
describe('memberInitials', () => {
  it('takes the first and last word', () => {
    expect(memberInitials('Bora Ali Yılmaz', 'x@y.dev')).toBe('BY');
  });
  it('uses Turkish upper case', () => {
    expect(memberInitials('ilkay ışık', 'x@y.dev')).toBe('İI');
  });
  it('falls back to the email when the name is empty', () => {
    expect(memberInitials('', 'crew@x.dev')).toBe('CR');
  });
});
