import { describe, expect, it } from 'vitest';
import { InputError, isValidTarget, isValidVersion, parseTarget, parseTargets } from './input';

const ID = 'eimadpbcbfnmbkopoojfekhnkhdbieeh';

describe('parseTarget', () => {
  it('reads store links from all three stores', () => {
    expect(parseTarget(`https://chromewebstore.google.com/detail/dark-reader/${ID}?hl=en`)).toEqual({ store: 'chrome', id: ID });
    expect(parseTarget(`chrome.google.com/webstore/detail/dark-reader/${ID}`)).toEqual({ store: 'chrome', id: ID });
    expect(parseTarget(`https://microsoftedge.microsoft.com/addons/detail/dark-reader/${ID}`)).toEqual({ store: 'edge', id: ID });
    expect(parseTarget('https://addons.mozilla.org/firefox/downloads/latest/darkreader/latest.xpi')).toEqual({ store: 'firefox', id: 'darkreader' });
    expect(parseTarget('https://addons.mozilla.org/en-US/firefox/addon/darkreader/')).toEqual({ store: 'firefox', id: 'darkreader' });
  });

  it('reads bare and prefixed IDs', () => {
    expect(parseTarget(` ${ID} `)).toEqual({ store: 'chrome', id: ID, assumed: true });
    expect(parseTarget(`edge:${ID}`)).toEqual({ store: 'edge', id: ID });
    expect(parseTarget('addon@darkreader.org')).toEqual({ store: 'firefox', id: 'addon@darkreader.org' });
    expect(parseTarget('firefox:@react-devtools')).toEqual({ store: 'firefox', id: '@react-devtools' });
    expect(parseTarget('firefox:ublock-origin')).toEqual({ store: 'firefox', id: 'ublock-origin' });
  });

  it('reads what a phone or a browser puts on the clipboard', () => {
    expect(parseTarget(`Dark Reader\nhttps://chromewebstore.google.com/detail/dark-reader/${ID}?utm_source=share`)).toEqual({ store: 'chrome', id: ID });
    expect(parseTarget(`chrome://extensions/?id=${ID}`)).toEqual({ store: 'chrome', id: ID, assumed: true });
    expect(parseTarget(`chrome-extension://${ID}/popup.html`)).toEqual({ store: 'chrome', id: ID, assumed: true });
    expect(parseTarget(`edge://extensions/?id=${ID}`)).toEqual({ store: 'edge', id: ID });
    expect(parseTarget('https://addons.mozilla.org/ru/firefox/addon/%D1%82%D0%B5%D1%81%D1%82/')).toEqual({ store: 'firefox', id: 'тест' });
  });

  it.each(['dark reader', 'grammarly', 'chrome://extensions', 'https://addons.mozilla.org/addon/%zz/'])('explains what to paste instead of %s', (typed) => {
    expect(() => parseTarget(typed)).toThrow(InputError);
    expect(() => parseTarget(typed)).toThrow(/copy the link/);
  });

  it('rejects other sites and malformed IDs', () => {
    expect(() => parseTarget(`https://evil.example/detail/${ID}`)).toThrow(InputError);
    expect(() => parseTarget('chrome:xyz')).toThrow(InputError);
    expect(() => parseTarget('')).toThrow(InputError);
  });
});

describe('route validation', () => {
  it('accepts only well-formed stores, IDs and versions', () => {
    expect(isValidTarget('chrome', ID)).toBe(true);
    expect(isValidTarget('chrome', '../etc')).toBe(false);
    expect(isValidTarget('opera', ID)).toBe(false);
    expect(isValidTarget('firefox', '@react-devtools')).toBe(true);
    expect(isValidTarget('firefox', '@')).toBe(false);
    expect(isValidVersion('4.9.135')).toBe(true);
    expect(isValidVersion('1.0/../x')).toBe(false);
  });
});

describe('parseTargets', () => {
  const OTHER = 'nngceckbapebfimnlniiiahkandclblb';

  it('reads a column of IDs once each, and counts the lines with none', () => {
    expect(parseTargets(`Extension ID\r\n${ID}\r\n\r\n${OTHER}\r\n${ID}\r\n`)).toEqual({
      targets: [
        { store: 'chrome', id: ID, assumed: true },
        { store: 'chrome', id: OTHER, assumed: true },
      ],
      skipped: 1,
    });
  });

  it('reads a spreadsheet export and store links', () => {
    const csv = `"Dark Reader","${ID}","5.2","14"\n"Bitwarden",https://chromewebstore.google.com/detail/bitwarden/${OTHER}?hl=en,3\nhttps://addons.mozilla.org/firefox/addon/ublock-origin/`;
    expect(parseTargets(csv).targets).toEqual([
      { store: 'chrome', id: ID, assumed: true },
      { store: 'chrome', id: OTHER },
      { store: 'firefox', id: 'ublock-origin' },
    ]);
  });

  it('takes the store from the update address in a browser policy', () => {
    const list = `${ID};https://edge.microsoft.com/extensionwebstorebase/v1/crx\n${OTHER};https://clients2.google.com/service/update2/crx`;
    const want = [
      { store: 'edge', id: ID },
      { store: 'chrome', id: OTHER },
    ];
    expect(parseTargets(list)).toEqual({ targets: want, skipped: 0 });
    const json = `{"${ID}":{"installation_mode":"force_installed","update_url":"https://edge.microsoft.com/extensionwebstorebase/v1/crx"},"${OTHER}":{"update_url":"https://clients2.google.com/service/update2/crx"}}`;
    expect(parseTargets(json).targets).toEqual(want);
  });

  it('keeps one of an ID given both bare and with its store', () => {
    expect(parseTargets(`${ID}\nedge:${ID}`).targets).toEqual([{ store: 'edge', id: ID }]);
  });

  it('never takes an email address or a device ID for a Firefox add-on', () => {
    expect(parseTargets('sam@example.com\n{d10d0bf8-f5b5-c8b4-a8b2-2b9879e08c5d}\nLAPTOP-7')).toEqual({ targets: [], skipped: 3 });
    expect(parseTargets('firefox:uBlock0@raymondhill.net').targets).toEqual([{ store: 'firefox', id: 'uBlock0@raymondhill.net' }]);
  });

  it('leaves long hashes alone', () => {
    expect(parseTargets('a'.repeat(64)).targets).toEqual([]);
  });
});
