import { describe, expect, it } from 'vitest';
import { KINDS, kindOf } from './kinds';

const id = (name: string, description = '') => kindOf(name, description)?.id ?? null;

describe('kinds', () => {
  it('reads the kind from the name', () => {
    expect(id('Bitwarden Password Manager')).toBe('password');
    expect(id('AdBlock — block ads across the web')).toBe('adblock');
    expect(id('uBlock Origin')).toBe('adblock');
    expect(id('SmartProxy')).toBe('vpn');
    expect(id('Google Translate')).toBe('translate');
  });

  it('goes by what the name says first when it names several things', () => {
    expect(id('Adblock for Youtube™')).toBe('adblock');
    expect(id('Windscribe - Free Proxy and Ad Blocker')).toBe('vpn');
    expect(id('Grammarly: AI Writing Assistant and Grammar Checker App')).toBe('writing');
    expect(id('Fathom AI Note Taker for Google Meet')).toBe('meeting');
    expect(id('AnyDoc Translator - Translate Web and PDF')).toBe('translate');
  });

  it('uses the description only when the name does not say', () => {
    expect(id('MetaMask', 'An Ethereum Wallet in your Browser')).toBe('wallet');
    expect(id('Dashlane', 'The all-in-one password manager for the web')).toBe('password');
    expect(id('Google Translate', 'Works with your password manager')).toBe('translate');
  });

  it('says nothing when neither does', () => {
    expect(id('Momentum', 'Find focus')).toBeNull();
    expect(id('uBlacklist', 'Blocks sites from appearing in search results')).toBeNull();
    expect(id('Hover Zoom+', 'Zoom images on hover')).toBeNull();
    expect(id('Grain Syntax Highlighter')).toBeNull();
    expect(id('Pocket Universe', 'Protects your crypto wallet by checking Web3 transactions')).toBeNull();
    expect(id('', '')).toBeNull();
  });

  it('gives every kind its own ID and label', () => {
    expect(new Set(KINDS.map((k) => k.id)).size).toBe(KINDS.length);
    expect(new Set(KINDS.map((k) => k.label)).size).toBe(KINDS.length);
  });
});
