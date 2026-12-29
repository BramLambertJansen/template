import { expect, test } from 'vitest';
import { escapeHtml, renderMail } from './layout.ts';
import { mailTextSets } from './texts.ts';

// The subject of the snapshot is the Dutch layout, so the set is named.
const DUTCH = { locale: 'nl', texts: mailTextSets.nl };

// Mail layout: text and HTML with the same content; user input is escaped.
const content = {
  appName: 'Mijn App',
  greeting: 'Hallo Ada,',
  paragraphs: ['Je bent uitgenodigd.'],
  action: { label: 'Wachtwoord instellen', url: 'https://app.example.test/uitnodiging?token=abc&x=1' },
  closing: ['De link werkt 7 dagen.'],
};

test('de opmaak ligt vast (tekst en HTML)', () => {
  const mail = renderMail(content, DUTCH);
  expect(mail.text).toMatchSnapshot('tekst');
  expect(mail.html).toMatchSnapshot('html');
});

test('the text version has the link on its own line and the app as sender', () => {
  const lines = renderMail(content).text.split('\n');
  expect(lines).toContain('https://app.example.test/uitnodiging?token=abc&x=1');
  expect(lines.slice(-2)).toEqual(['-- ', 'Mijn App']);
});

test('name and text with HTML are escaped, also in the link', () => {
  const { html } = renderMail({
    ...content,
    greeting: 'Hallo <script>alert(1)</script>,',
    action: { label: 'Klik "hier"', url: 'https://app.example.test/?a="><img src=x>' },
  });
  expect(html).not.toContain('<script>');
  expect(html).not.toContain('<img');
  expect(html).toContain('Hallo &lt;script&gt;alert(1)&lt;/script&gt;,');
  expect(html).toContain('Klik &quot;hier&quot;');
});

test.each(['javascript:alert(1)', 'data:text/html,hoi', 'mailto:a@b.nl'])('refuses a link with %s', (url) => {
  expect(() => renderMail({ ...content, action: { label: 'x', url } })).toThrow(/only http\(s\) links/);
});

test('without an action: no button and no separate link', () => {
  const { text, html } = renderMail({ appName: 'Mijn App', greeting: 'Hallo,', paragraphs: ['Alleen tekst.'] });
  expect(html).not.toContain('<a ');
  expect(text).not.toContain('http');
});

test('escapeHtml', () => {
  expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
});

test('a relative link gives a clean error', () => {
  expect(() => renderMail({ ...content, action: { label: 'x', url: '/uitnodiging' } })).toThrow(
    'mail: only absolute http(s) links',
  );
});

test('spaces and line breaks in the link are normalised, not copied literally', () => {
  const { text } = renderMail({ ...content, action: { label: 'x', url: 'https://a.test/x y\nBcc: e@x' } });
  expect(text).toContain('https://a.test/x%20yBcc:%20e@x');
  expect(text).not.toContain('Bcc: e@x');
});

test('a line break in a name becomes a space: no extra line (or fake link) in the text', () => {
  const { text } = renderMail({ ...content, greeting: 'Hallo Ada\nhttps://kwaad.test/uitnodiging?token=nep,' });
  expect(text.split('\n')[0]).toBe('Hallo Ada https://kwaad.test/uitnodiging?token=nep,');
});

// A mini parser instead of a DOM (the API tsconfig has no DOM types): every tag consists only of known
// attributes with a value in double quotes; whatever remains is a broken attribute (such as a " in a style).
const KNOWN_ATTRIBUTES = new Set([
  'style',
  'href',
  'role',
  'width',
  'cellpadding',
  'cellspacing',
  'align',
  'lang',
  'charset',
  'name',
  'content',
]);

test('the HTML has only whole, known attributes', () => {
  const { html } = renderMail(content, DUTCH);
  const tags = html.match(/<[a-z][^>]*>/g) ?? [];
  const broken = tags.filter((tag) => {
    const attributes = [...tag.matchAll(/\s([a-z-]+)="([^"]*)"/g)];
    const rest = attributes.reduce((left, [whole = '']) => left.replace(whole, ''), tag);
    const unknown = attributes.some(([, name = '']) => !KNOWN_ATTRIBUTES.has(name));
    return unknown || !/^<[a-z0-9]+>$/.test(rest);
  });
  expect(broken).toEqual([]);
});

test('every paragraph has the font; help line and footer are small', () => {
  const { html } = renderMail(content, DUTCH);
  const paragraphs = [...html.matchAll(/<p style="([^"]*)">([^<]*)/g)];
  expect(paragraphs.every(([, style = '']) => style.includes("'Segoe UI'"))).toBe(true);
  const small = paragraphs.filter(([, style = '']) => style.includes('font-size:13px')).map(([, , text]) => text);
  expect(small).toEqual(['Werkt de knop niet? Open dan deze link:', 'Mijn App']);
});
